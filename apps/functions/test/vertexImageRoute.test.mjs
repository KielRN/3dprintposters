import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  extractGeneratedImage,
  generateVertexImage,
  nearestSupportedAspectRatio,
} from "../lib/aiProvider.js";

const functionsRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const repoRoot = path.resolve(functionsRoot, "..", "..");

const okResponse = () =>
  new Response(
    JSON.stringify({
      candidates: [
        {
          content: {
            parts: [{ inlineData: { mimeType: "image/jpeg", data: "AAAA" } }],
          },
        },
      ],
      modelVersion: "gemini-3-pro-image",
    }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );

async function captureVertexRequest(imageConfig) {
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    return okResponse();
  };
  try {
    const response = await generateVertexImage({
      apiKey: "test-key",
      model: "gemini-3-pro-image",
      promptText: "Swap the face.",
      sourceImageBuffer: Buffer.from("template"),
      sourceMimeType: "image/png",
      referenceImages: [
        {
          id: "customer-photo",
          mimeType: "image/jpeg",
          imageBuffer: Buffer.from("customer"),
        },
      ],
      ...(imageConfig ? { imageConfig } : {}),
    });
    assert.equal(calls.length, 1);
    return { call: calls[0], response };
  } finally {
    globalThis.fetch = originalFetch;
  }
}

test("face-swap imageConfig goes to Vertex generateContent with 2K at the template aspect", async () => {
  const aspectRatio = nearestSupportedAspectRatio(1122, 1402);
  const { call, response } = await captureVertexRequest({
    imageSize: "2K",
    aspectRatio,
  });
  const url = new URL(call.url);

  assert.equal(url.host, "aiplatform.googleapis.com");
  assert.equal(
    url.pathname,
    "/v1/publishers/google/models/gemini-3-pro-image:generateContent",
  );
  assert.equal(url.searchParams.get("key"), "test-key");
  assert.equal(response.requestRoute, "direct-gcp-vertex-gemini-express");

  const body = JSON.parse(call.init.body);
  assert.deepEqual(body.generationConfig, {
    candidateCount: 1,
    responseModalities: ["TEXT", "IMAGE"],
    imageConfig: {
      imageSize: "2K",
      aspectRatio: "4:5",
      imageOutputOptions: { mimeType: "image/jpeg" },
    },
  });
  assert.equal(body.contents[0].parts.length, 3);
});

test("flat-lighting aspect-only imageConfig also stays on Vertex", async () => {
  const { call, response } = await captureVertexRequest({ aspectRatio: "3:4" });

  assert.equal(new URL(call.url).host, "aiplatform.googleapis.com");
  assert.equal(response.requestRoute, "direct-gcp-vertex-gemini-express");
  assert.deepEqual(JSON.parse(call.init.body).generationConfig.imageConfig, {
    aspectRatio: "3:4",
    imageOutputOptions: { mimeType: "image/jpeg" },
  });
});

test("calls without imageConfig keep the original request body", async () => {
  const { call } = await captureVertexRequest(undefined);
  const expectedBody = {
    contents: [
      {
        role: "USER",
        parts: [
          { text: "Swap the face." },
          {
            inlineData: {
              mimeType: "image/png",
              data: Buffer.from("template").toString("base64"),
            },
          },
          {
            inlineData: {
              mimeType: "image/jpeg",
              data: Buffer.from("customer").toString("base64"),
            },
          },
        ],
      },
    ],
    generationConfig: {
      candidateCount: 1,
      responseModalities: ["TEXT", "IMAGE"],
    },
    safetySettings: [
      "HARM_CATEGORY_HATE_SPEECH",
      "HARM_CATEGORY_HARASSMENT",
      "HARM_CATEGORY_SEXUALLY_EXPLICIT",
      "HARM_CATEGORY_DANGEROUS_CONTENT",
    ].map((category) => ({
      method: "PROBABILITY",
      category,
      threshold: "BLOCK_MEDIUM_AND_ABOVE",
    })),
  };

  assert.equal(call.init.body, JSON.stringify(expectedBody));
  assert.equal(new URL(call.url).host, "aiplatform.googleapis.com");
});

test("extractGeneratedImage returns the final render, not the interim thought draft", () => {
  const image = extractGeneratedImage({
    candidates: [
      {
        content: {
          parts: [
            { text: "**Planning**", thought: true },
            {
              thought: true,
              inlineData: { mimeType: "image/jpeg", data: "ZHJhZnQ=" },
            },
            { text: "**Checking**", thought: true },
            { inlineData: { mimeType: "image/jpeg", data: "ZmluYWw=" } },
          ],
        },
      },
    ],
  });

  assert.equal(image.data, "ZmluYWw=");
  assert.equal(image.mimeType, "image/jpeg");
});

test("extractGeneratedImage falls back to a draft only when no final image exists", () => {
  const image = extractGeneratedImage({
    candidates: [
      {
        content: {
          parts: [
            {
              thought: true,
              inlineData: { mimeType: "image/png", data: "ZHJhZnQ=" },
            },
          ],
        },
      },
    ],
  });
  assert.equal(image.data, "ZHJhZnQ=");

  assert.throws(
    () =>
      extractGeneratedImage({
        candidates: [
          { content: { parts: [{ text: "no image" }] }, finishReason: "STOP" },
        ],
      }),
    /returned no generated image/,
  );
});

async function listFiles(dir, extensions) {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries
    .filter(
      (entry) =>
        entry.isFile() &&
        extensions.some((extension) => entry.name.endsWith(extension)),
    )
    .map((entry) => path.join(entry.parentPath ?? entry.path, entry.name));
}

// No Gemini prepaid: the app and its image scripts call Vertex AI only.
test("no Functions source or storefront script can reach the Gemini Developer API", async () => {
  const files = [
    ...(await listFiles(path.join(functionsRoot, "src"), [".ts"])),
    ...(await listFiles(path.join(repoRoot, "scripts", "storyfront"), [
      ".mjs",
      ".js",
    ])),
  ];
  assert.ok(files.length > 10, "expected to scan the Functions sources");

  const forbidden = [
    /generativelanguage\.googleapis\.com/i,
    /generativelanguage/i,
    /interactions/i,
    /\bGEMINI_API_KEY\b/,
    /\bGOOGLE_API_KEY\b/,
    /@google\/genai|@google\/generative-ai/,
  ];
  const hits = [];
  for (const file of files) {
    const lines = (await readFile(file, "utf8")).split(/\r?\n/);
    lines.forEach((line, index) => {
      if (forbidden.some((pattern) => pattern.test(line))) {
        hits.push(`${path.relative(repoRoot, file)}:${index + 1}: ${line.trim()}`);
      }
    });
  }

  assert.deepEqual(hits, []);
});
