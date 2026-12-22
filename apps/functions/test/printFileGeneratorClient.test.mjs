import assert from "node:assert/strict";
import test from "node:test";

import { printFileGeneratorHeaders } from "../lib/printFileGeneratorClient.js";

test("printFileGeneratorHeaders skips metadata lookup outside Cloud Run", async () => {
  let called = false;
  const headers = await printFileGeneratorHeaders(
    "https://print-file-generator-xyz.a.run.app",
    {
      isCloudRuntime: false,
      fetchImpl: async () => {
        called = true;
        throw new Error("should not call metadata");
      },
    },
  );

  assert.equal(called, false);
  assert.deepEqual(headers, { "Content-Type": "application/json" });
});

test("printFileGeneratorHeaders skips metadata lookup for local HTTP URLs", async () => {
  let called = false;
  const headers = await printFileGeneratorHeaders("http://127.0.0.1:8089", {
    isCloudRuntime: true,
    fetchImpl: async () => {
      called = true;
      throw new Error("should not call metadata");
    },
  });

  assert.equal(called, false);
  assert.deepEqual(headers, { "Content-Type": "application/json" });
});

test("printFileGeneratorHeaders attaches Cloud Run OIDC token for HTTPS service URLs", async () => {
  let requestedUrl = "";
  let metadataHeader = "";
  const headers = await printFileGeneratorHeaders(
    "https://print-file-generator-xyz-uc.a.run.app/v1/figurine/assemble",
    {
      isCloudRuntime: true,
      fetchImpl: async (input, init) => {
        requestedUrl = String(input);
        metadataHeader =
          (init?.headers &&
            typeof init.headers === "object" &&
            "Metadata-Flavor" in init.headers &&
            String(init.headers["Metadata-Flavor"])) ||
          "";
        return new Response("mock-oidc-token\n", { status: 200 });
      },
    },
  );

  assert.match(
    requestedUrl,
    /audience=https%3A%2F%2Fprint-file-generator-xyz-uc\.a\.run\.app$/,
  );
  assert.equal(metadataHeader, "Google");
  assert.deepEqual(headers, {
    "Content-Type": "application/json",
    Authorization: "Bearer mock-oidc-token",
  });
});
