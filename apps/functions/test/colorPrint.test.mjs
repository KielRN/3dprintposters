import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { readFile } from "node:fs/promises";
import {
  createFigurineColorPrintAdapter,
  buildFigurineFlatLightingPrompt,
} from "../lib/figurineColorPrint.js";
import { currentBodyInput } from "../lib/figurineRelease.js";

const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const glb = Buffer.from("assembled colored GLB");
const input = {
  uid: "u",
  jobId: "j",
  assemblyId: "assembly-1",
  assembledGlbPath:
    "print-files/u/j/figurine/assembled/assembly-1/supplier.glb",
  approvedSha256: hash(glb),
  dimensionsMm: { x: 80, y: 70, z: 166 },
  bodyHeightMm: 152,
};

function harness() {
  const state = {
    job: {
      uid: "u",
      manufacturingOrder: { fulfillment: { stage: "paid" } },
      approvedImagePath: "generated/u/j/preview.png",
      figurinePreview: {
        status: "preview_ready",
        previewGlb: "print-files/u/j/provider.glb",
      },
      figurineNamedBase: {
        status: "generated",
        outputPrefix: "base-revision",
        artifacts: { stl: "print-files/u/j/base.stl" },
      },
      figurineAssembly: {
        status: "assembled",
        namedBaseRevision: "base-revision",
        assemblyId: input.assemblyId,
        sourceRevision: "source-revision",
        artifacts: { supplierGlb: input.assembledGlbPath },
        metrics: {
          supplierDelivery: {
            units: "mm",
            sha256: input.approvedSha256,
            dimensionsMm: input.dimensionsMm,
            bodyHeightMm: 152,
          },
        },
      },
      manufacturingFiles: [
        {
          active: true,
          id: "supplier",
          role: "supplier-glb",
          taskId: input.assemblyId,
          storagePath: input.assembledGlbPath,
          sha256: input.approvedSha256,
          parentRevision: "source-revision",
          decision: "approved",
        },
      ],
    },
    now: 100,
    submits: 0,
    downloads: 0,
    generated: 0,
    calls: [],
    files: new Map([
      [input.assembledGlbPath, glb],
      ["generated/u/j/preview.png", Buffer.from("source")],
    ]),
  };
  state.job.manufacturingFiles.push(
    {
      id: "body",
      active: true,
      role: "provider-glb",
      taskId: "body-task",
      storagePath: "print-files/u/j/provider.glb",
      sourcePath: "print-files/u/j/provider.glb",
      sha256: hash(Buffer.from("body")),
      parentRevision: "approved-image",
      decision: "approved",
      dependencyIds: ["texture", "flat"],
    },
    {
      id: "texture",
      active: true,
      role: "provider-texture",
      taskId: "body-task",
      storagePath: "print-files/u/j/texture.png",
      sourcePath: "print-files/u/j/texture.png",
      sha256: hash(Buffer.from("texture")),
      parentRevision: "approved-image",
      decision: "approved",
    },
    {
      id: "flat",
      active: true,
      role: "flat-lighting-image",
      taskId: "flat-task",
      storagePath: "print-files/u/j/flat.png",
      sourcePath: "print-files/u/j/flat.png",
      sha256: hash(Buffer.from("flat")),
      parentRevision: "approved-image",
      decision: "approved",
    },
  );
  const sourceRevision = currentBodyInput(
    state.job,
    state.job.manufacturingFiles,
  ).revision;
  state.job.figurineAssembly.sourceRevision = sourceRevision;
  state.job.manufacturingFiles[0].parentRevision = sourceRevision;
  let queue = Promise.resolve();
  const deps = {
    now: () => state.now,
    transaction: async (_scope, update) => {
      const result = queue.then(() => {
        const { nextState, result } = update(structuredClone(state.job));
        if (nextState)
          state.job.figurineColorPrint = structuredClone(nextState);
        return result;
      });
      queue = result.catch(() => {});
      return result;
    },
    read: async (path) => ({
      bytes: state.files.get(path),
      contentType: "image/png",
    }),
    save: async (path, bytes) => {
      if (state.files.has(path)) assert.deepEqual(state.files.get(path), bytes);
      state.files.set(path, bytes);
    },
    generateFlat: async () => {
      state.generated++;
      return { bytes: Buffer.from("flat"), contentType: "image/png" };
    },
    submit: async (request) => {
      state.submits++;
      state.calls.push(request);
      return "task-1";
    },
    poll: async () => ({
      status: "SUCCEEDED",
      model_urls: { "3mf": "https://assets.meshy.ai/output.3mf" },
    }),
    download: async () => {
      state.downloads++;
      return Buffer.from("painted");
    },
    normalize: async (request) => {
      state.calls.push(request);
      const path = `${request.output_prefix}/supplier.3mf`;
      const bytes = Buffer.from("normalized");
      state.files.set(path, bytes);
      return {
        artifact_path: path,
        delivery: {
          units: "mm",
          sha256: hash(bytes),
          dimensionsMm: input.dimensionsMm,
          bodyHeightMm: 152,
          referenceSha256: input.approvedSha256,
          geometryVerification:
            "bijective_triangles_max_vertex_distance_0.25mm",
        },
      };
    },
  };
  return { state, deps, adapter: createFigurineColorPrintAdapter(deps) };
}

test("submits cartoon four-color once, polls and persists all immutable artifacts with approval lineage", async () => {
  const { state, adapter } = harness();
  const [one, two] = await Promise.all([
    adapter.advanceFigurineColorPrint(input),
    adapter.advanceFigurineColorPrint(input),
  ]);
  assert.equal(state.submits, 1);
  assert.equal(one.status, "pending");
  assert.ok(["pending", "ready"].includes(two.status));
  const ready = await adapter.advanceFigurineColorPrint(input);
  assert.equal(ready.status, "ready");
  assert.equal(ready.taskId, "task-1");
  assert.equal(ready.asset.sourceSha256, input.approvedSha256);
  assert.equal(ready.asset.sha256, ready.delivery.sha256);
  assert.equal(ready.delivery.bodyHeightMm, 152);
  assert.equal(state.calls[1].reference_glb_path, input.assembledGlbPath);
  assert.equal(state.calls[0].style, "cartoon");
  assert.equal(state.calls[0].max_colors, 4);
  assert.equal(state.calls[0].printer_brand, "snapmaker");
  assert.match(state.calls[0].model_url, /^data:model\/gltf-binary;base64,/);
  assert.equal(state.job.figurineColorPrint.status, "ready");
  assert.equal(state.job.figurineColorPrint.sourceSha256, input.approvedSha256);
  assert.equal(Object.keys(ready.assets).length, 2);
  assert.deepEqual(await adapter.advanceFigurineColorPrint(input), ready);
  assert.equal(state.submits, 1);
});

test("never resubmits after ambiguous provider acceptance or expired submission lease", async () => {
  const { state, deps } = harness();
  deps.submit = async () => {
    state.submits++;
    throw new Error("network dropped after acceptance");
  };
  const adapter = createFigurineColorPrintAdapter(deps);
  await assert.rejects(
    adapter.advanceFigurineColorPrint(input),
    /acceptance|submission/i,
  );
  await assert.rejects(
    adapter.advanceFigurineColorPrint(input),
    /submission|failed/i,
  );
  assert.equal(state.submits, 1);
  assert.equal(state.job.figurineColorPrint.submissionState, "unknown");
});

test("expired lease without task ID requires reconciliation and never issues another paid POST", async () => {
  const { state, adapter } = harness();
  await adapter.advanceFigurineColorPrint(input);
  state.job.figurineColorPrint.taskId = null;
  state.job.figurineColorPrint.status = "pending";
  state.now += 6 * 60 * 1000;
  await assert.rejects(
    adapter.advanceFigurineColorPrint(input),
    /acceptance|reconciliation/i,
  );
  assert.equal(state.submits, 1);
  assert.equal(state.job.figurineColorPrint.status, "failed");
});

test("revoked supplier approval blocks submission transactionally", async () => {
  const { state, adapter } = harness();
  state.job.manufacturingFiles[0].decision = "rejected";
  await assert.rejects(adapter.advanceFigurineColorPrint(input), /approv/i);
  assert.equal(state.submits, 0);
});

test("accepts an approved immutable manifest copy identified by its sourcePath alias", async () => {
  const { state, adapter } = harness();
  state.job.manufacturingFiles[0].sourcePath = input.assembledGlbPath;
  state.job.manufacturingFiles[0].storagePath = `print-files/u/j/manufacturing/${input.approvedSha256}/supplier.glb`;
  assert.equal(
    (await adapter.advanceFigurineColorPrint(input)).status,
    "pending",
  );
  assert.equal(state.submits, 1);
});

test("upstream rejected body, texture or flat image and replacement block paid submission", async () => {
  for (const rejected of ["body", "texture", "flat", "replaced"]) {
    const { state, adapter } = harness();
    if (rejected === "replaced")
      state.job.figurinePreview.previewGlb = "print-files/u/j/new-provider.glb";
    else
      state.job.manufacturingFiles.find(
        (file) => file.id === rejected,
      ).decision = "rejected";
    await assert.rejects(
      adapter.advanceFigurineColorPrint(input),
      /upstream|lineage|approv/i,
    );
    assert.equal(state.submits, 0);
    assert.equal(state.job.figurineColorPrint, undefined);
  }
});

test("refund between preflight file read and transactional paid claim prevents spend", async () => {
  const { state, deps } = harness();
  const read = deps.read;
  deps.read = async (path) => {
    const result = await read(path);
    state.job.manufacturingOrder.fulfillment.stage = "refunded";
    return result;
  };
  await assert.rejects(
    createFigurineColorPrintAdapter(deps).advanceFigurineColorPrint(input),
    /paid|accepted|order/i,
  );
  assert.equal(state.submits, 0);
  assert.equal(state.job.figurineColorPrint, undefined);
});

test("normalizer accepts a measured body height within 0.05 mm of the target", async () => {
  const { deps } = harness();
  const normalize = deps.normalize;
  deps.normalize = async (request) => {
    const result = await normalize(request);
    result.delivery.bodyHeightMm = 151.98;
    return result;
  };
  const adapter = createFigurineColorPrintAdapter(deps);
  await adapter.advanceFigurineColorPrint(input);
  assert.equal(
    (await adapter.advanceFigurineColorPrint(input)).delivery.bodyHeightMm,
    151.98,
  );
});

test("flat lighting uses the reviewed experiment prompt verbatim", async () => {
  const runner = await readFile(
    new URL(
      "../../../scripts/meshy/run-standard-figurine-experiment.mjs",
      import.meta.url,
    ),
    "utf8",
  );
  const body = runner.match(
    /function buildVertexDelightPrompt\(\) \{([\s\S]*?)\n\}/,
  )[1];
  const lines = [...body.matchAll(/^\s*(".*"),?\s*$/gm)].map((match) =>
    JSON.parse(match[1]),
  );
  assert.equal(buildFigurineFlatLightingPrompt(), lines.join("\n"));
});

test("rejects stale assembly and mismatched bytes before paid submission or state writes", async () => {
  const { state, adapter } = harness();
  state.job.figurineAssembly.assemblyId = "newer";
  await assert.rejects(
    adapter.advanceFigurineColorPrint(input),
    /stale|assembly/i,
  );
  assert.equal(state.submits, 0);
  assert.equal(state.job.figurineColorPrint, undefined);
  state.job.figurineAssembly.assemblyId = input.assemblyId;
  state.files.set(input.assembledGlbPath, Buffer.from("edited"));
  await assert.rejects(
    adapter.advanceFigurineColorPrint(input),
    /hash|revision|SHA/i,
  );
  assert.equal(state.submits, 0);
});

test("transient polling failures keep task id and retries never resubmit", async () => {
  const { state, deps } = harness();
  let polls = 0;
  const poll = deps.poll;
  deps.poll = async () => {
    if (polls++ === 0) throw new Error("temporary outage");
    return poll();
  };
  const adapter = createFigurineColorPrintAdapter(deps);
  await adapter.advanceFigurineColorPrint(input);
  await assert.rejects(
    adapter.advanceFigurineColorPrint(input),
    /temporary outage/,
  );
  assert.equal(state.job.figurineColorPrint.taskId, "task-1");
  assert.equal(
    (await adapter.advanceFigurineColorPrint(input)).status,
    "ready",
  );
  assert.equal(state.submits, 1);
});

test("concurrent success polling normalizes only once", async () => {
  const { state, deps } = harness();
  let normalizations = 0;
  const normalize = deps.normalize;
  deps.normalize = async (request) => {
    normalizations++;
    await new Promise((resolve) => setTimeout(resolve, 5));
    return normalize(request);
  };
  const adapter = createFigurineColorPrintAdapter(deps);
  await adapter.advanceFigurineColorPrint(input);
  await Promise.all([
    adapter.advanceFigurineColorPrint(input),
    adapter.advanceFigurineColorPrint(input),
  ]);
  assert.equal(normalizations, 1);
  assert.equal(state.submits, 1);
});

test("does not publish normalized artifacts if assembly changes while conversion runs", async () => {
  const { state, deps } = harness();
  const normalize = deps.normalize;
  deps.normalize = async (request) => {
    const result = await normalize(request);
    state.job.figurineAssembly.assemblyId = "newer";
    return result;
  };
  const adapter = createFigurineColorPrintAdapter(deps);
  await adapter.advanceFigurineColorPrint(input);
  await assert.rejects(
    adapter.advanceFigurineColorPrint(input),
    /stale|assembly/i,
  );
  assert.notEqual(state.job.figurineColorPrint.status, "ready");
});

test("rejects normalized hash and body-height corruption without marking delivery ready", async () => {
  for (const corrupt of ["sha256", "bodyHeightMm", "referenceSha256"]) {
    const { state, deps } = harness();
    const normalize = deps.normalize;
    deps.normalize = async (request) => {
      const result = await normalize(request);
      result.delivery[corrupt] =
        corrupt === "bodyHeightMm" ? 150 : "0".repeat(64);
      return result;
    };
    const adapter = createFigurineColorPrintAdapter(deps);
    await adapter.advanceFigurineColorPrint(input);
    await assert.rejects(
      adapter.advanceFigurineColorPrint(input),
      /hash|dimensions|lineage/i,
    );
    assert.equal(state.job.figurineColorPrint.status, "converting");
    assert.equal(state.submits, 1);
  }
});

test("persists each provider-returned format and normalizes only the painted 3MF", async () => {
  const { state, deps } = harness();
  deps.poll = async () => ({
    status: "SUCCEEDED",
    model_urls: {
      "3mf": "https://assets.meshy.ai/paint.3mf",
      glb: "https://assets.meshy.ai/color.glb",
    },
  });
  const adapter = createFigurineColorPrintAdapter(deps);
  await adapter.advanceFigurineColorPrint(input);
  const ready = await adapter.advanceFigurineColorPrint(input);
  assert.deepEqual(Object.keys(ready.assets).sort(), [
    "3mf",
    "glb",
    "normalized3mf",
  ]);
  assert.equal(state.downloads, 2);
  assert.equal(state.calls[1].source_3mf_path, ready.assets["3mf"].storagePath);
});

test("flat lighting preserves source lineage and writes content addressed job-scoped image", async () => {
  const { state, adapter } = harness();
  const asset = await adapter.prepareFigurineFlatLighting({
    uid: "u",
    jobId: "j",
    sourceImagePath: "generated/u/j/preview.png",
  });
  assert.match(
    asset.storagePath,
    /^print-files\/u\/j\/figurine\/flat-lighting\//,
  );
  assert.equal(asset.sha256, hash(Buffer.from("flat")));
  assert.equal(asset.sourceSha256, hash(Buffer.from("source")));
  assert.equal(asset.sourceStoragePath, "generated/u/j/preview.png");
  await assert.rejects(
    adapter.prepareFigurineFlatLighting({
      uid: "u",
      jobId: "j",
      sourceImagePath: "generated/other/j/preview.png",
    }),
    /scope|path/i,
  );
});

test("expired provider task is terminal and does not leave the operator polling forever", async () => {
  const { state, deps } = harness();
  deps.poll = async () => ({ status: "EXPIRED" });
  const adapter = createFigurineColorPrintAdapter(deps);
  await adapter.advanceFigurineColorPrint(input);
  await assert.rejects(
    adapter.advanceFigurineColorPrint(input),
    /failed|expired/i,
  );
  assert.equal(state.job.figurineColorPrint.status, "failed");
  assert.equal(state.submits, 1);
});
