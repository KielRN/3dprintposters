import assert from "node:assert/strict";
import { test } from "node:test";
import release from "../lib/figurineRelease.js";
const { currentBodyInput, deliveryCandidate, fingerprint, releasedPackage } =
  release;

const sha = "a".repeat(64);
function fixture() {
  const files = [
    {
      id: "body",
      storagePath: "body.glb",
      sourcePath: "original.glb",
      role: "provider-glb",
      sha256: sha,
      parentRevision: "concept-1",
      taskId: "build-1",
      decision: "approved",
    },
  ];
  const job = {
    uid: "user-1",
    approvedImagePath: "concept.png",
    figurinePreview: { status: "preview_ready", previewGlb: "body.glb" },
    figurineNamedBase: {
      status: "generated",
      outputPrefix: "base-1",
      artifacts: { stl: "base.stl" },
    },
  };
  const source = currentBodyInput(job, files);
  job.figurineAssembly = {
    status: "assembled",
    assemblyId: "assembly-1",
    sourceRevision: source.revision,
    namedBaseRevision: source.baseRevision,
    artifacts: { supplierGlb: "supplier.glb" },
    metrics: {
      supplierDelivery: {
        units: "mm",
        sha256: sha,
        bodyHeightMm: 152,
        dimensionsMm: { x: 90, y: 70, z: 162 },
      },
    },
  };
  files.push({
    id: "supplier",
    storagePath: "supplier.glb",
    role: "supplier-glb",
    sha256: sha,
    parentRevision: source.revision,
    taskId: "assembly-1",
    decision: "approved",
  });
  return { job, files };
}

test("approved current resin revision is releasable; a 100 mm or 150 mm export is blocked", () => {
  const { job, files } = fixture();
  assert.equal(deliveryCandidate(job, files, "resin").file.id, "supplier");
  for (const height of [100, 150]) {
    job.figurineAssembly.metrics.supplierDelivery.bodyHeightMm = height;
    assert.equal(deliveryCandidate(job, files, "resin"), null);
  }
});
test("replaced body, base or concept invalidates an assembled revision", () => {
  for (const change of [
    (j, f) => (f[0].sha256 = "b".repeat(64)),
    (j) => (j.figurineNamedBase.outputPrefix = "base-2"),
    (j) => (j.approvedImagePath = "new-concept.png"),
  ]) {
    const { job, files } = fixture();
    change(job, files);
    assert.equal(deliveryCandidate(job, files, "resin"), null);
  }
});
test("rejected required texture or flat-lighting revision blocks its dependent body", () => {
  const { job, files } = fixture();
  files[0].dependencyIds = ["texture"];
  files.push({
    ...files[0],
    id: "texture",
    role: "provider-texture",
    storagePath: "texture.png",
    decision: "rejected",
  });
  assert.equal(currentBodyInput(job, files), null);
  files[2].decision = "approved";
  assert.ok(currentBodyInput(job, files));
  files[0].dependencyIds = [];
  files[2].decision = "rejected";
  assert.ok(
    currentBodyInput(job, files),
    "standalone corrected GLB has no dependency on rejected original texture",
  );
});
test("pending and rejected selected files block release, reviewed rejected alternatives do not", () => {
  const { job, files } = fixture();
  for (const decision of ["pending", "rejected"]) {
    files[1].decision = decision;
    assert.equal(deliveryCandidate(job, files, "resin"), null);
  }
  files[1].decision = "approved";
  files.push({
    ...files[0],
    id: "alternative",
    storagePath: "alternative.glb",
    decision: "pending",
  });
  assert.equal(deliveryCandidate(job, files, "resin"), null);
  files[2].decision = "rejected";
  assert.ok(deliveryCandidate(job, files, "resin"));
});
test("supplier file must match current path and upstream revision, even when bytes match", () => {
  const { job, files } = fixture();
  files[1].storagePath = "old.glb";
  assert.equal(deliveryCandidate(job, files, "resin"), null);
  files[1].storagePath = "supplier.glb";
  files[1].parentRevision = "old-revision";
  assert.equal(deliveryCandidate(job, files, "resin"), null);
});
test("U1 route requires approved normalized paint from the current assembly", () => {
  const { job, files } = fixture();
  assert.equal(deliveryCandidate(job, files, "u1"), null);
  job.figurineColorPrint = {
    status: "ready",
    taskId: "color-1",
    assemblyId: "assembly-1",
    sourceSha256: sha,
    asset: { storagePath: "paint.3mf" },
    delivery: job.figurineAssembly.metrics.supplierDelivery,
  };
  files.push({
    id: "paint",
    storagePath: "paint.3mf",
    role: "supplier-painted-3mf",
    sha256: sha,
    parentRevision: fingerprint(["assembly-1", sha]),
    taskId: "color-1",
    decision: "approved",
  });
  assert.ok(deliveryCandidate(job, files, "u1"));
  job.figurineColorPrint.sourceSha256 = "b".repeat(64);
  assert.equal(deliveryCandidate(job, files, "u1"), null);
});
test("released package rechecks live reviews, order stage and job-scoped storage path", () => {
  const { job, files } = fixture();
  const selected = deliveryCandidate(job, files, "resin");
  const order = {
    fulfillment: { stage: "accepted" },
    printBundle: {
      status: "ready",
      route: "resin",
      revision: selected.revision,
      storagePath: "supplier-packages/user-1/job-123456/a.zip",
    },
  };
  assert.ok(releasedPackage("job-123456", job, files, order));
  files[1].decision = "rejected";
  assert.equal(releasedPackage("job-123456", job, files, order), null);
  files[1].decision = "approved";
  order.fulfillment.stage = "refunded";
  assert.equal(releasedPackage("job-123456", job, files, order), null);
  order.fulfillment.stage = "accepted";
  order.printBundle.storagePath = "supplier-packages/other/job/a.zip";
  assert.equal(releasedPackage("job-123456", job, files, order), null);
});
