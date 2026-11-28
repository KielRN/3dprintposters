import assert from "node:assert/strict";
import { test } from "node:test";
import artifacts from "../lib/manufacturingArtifacts.js";
test("artifact identity includes bytes and upstream revision, with immutable job-scoped storage", () => {
  const input = {
    uid: "u1",
    jobId: "job-123456",
    group: "body",
    taskId: "t1",
    parentRevision: "concept-1",
    role: "provider-glb",
    sourcePath: "print-files/u1/job-123456/model.glb",
    bytes: Buffer.from("first"),
  };
  const first = artifacts.manufacturingIdentity(input);
  assert.deepEqual(artifacts.manufacturingIdentity({ ...input }), first);
  assert.notEqual(
    artifacts.manufacturingIdentity({ ...input, bytes: Buffer.from("second") })
      .id,
    first.id,
  );
  assert.notEqual(
    artifacts.manufacturingIdentity({ ...input, parentRevision: "concept-2" })
      .id,
    first.id,
  );
  assert.match(
    first.storagePath,
    /^print-files\/u1\/job-123456\/manufacturing\/[a-f0-9]{64}\/model.glb$/,
  );
});
