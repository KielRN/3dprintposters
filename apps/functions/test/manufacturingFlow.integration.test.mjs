import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import express from "express";
import { getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";

const enabled =
  !!process.env.FIRESTORE_EMULATOR_HOST && !!process.env.STORAGE_EMULATOR_HOST;
test(
  "manufacturing review, supplier release, live download revocation and production gates",
  { skip: !enabled },
  async () => {
    process.env.APP_STORAGE_BUCKET = "demo-manufacturing-release.appspot.com";
    process.env.GCLOUD_PROJECT = "demo-manufacturing-release";
    process.env.FUNCTIONS_EMULATOR = "true";
    const api = await import("../lib/index.js");
    const { recordManufacturingArtifacts } =
      await import("../lib/manufacturingArtifacts.js");
    const { currentBodyInput } = await import("../lib/figurineRelease.js");
    const db = getFirestore(),
      bucket = getStorage().bucket(process.env.APP_STORAGE_BUCKET);
    const id = `job-integration-${Date.now()}`,
      uid = "customer-test";
    const jobRef = db.collection("jobs").doc(id),
      orderRef = db.collection("orders").doc(id);
    const auth = {
      uid: "operator-test",
      token: {
        role: "operator",
        email: "operator@example.com",
        firebase: { sign_in_provider: "password" },
      },
    };
    const call = (name, data) =>
      api[name].run({ auth, data: { jobId: id, ...data } });
    await jobRef.set({
      uid,
      productType: "figurine",
      approvedImagePath: `generated/${uid}/${id}/concept.png`,
      figurinePreview: {
        status: "preview_ready",
        previewGlb: `print-files/${uid}/${id}/body/model.glb`,
      },
      figurineNamedBase: {
        status: "generated",
        outputPrefix: "base-v1",
        artifacts: { stl: "base.stl" },
      },
    });
    await orderRef.set({
      uid,
      jobId: id,
      status: "paid",
      paymentStatus: "paid",
      fulfillment: { stage: "paid", history: [] },
    });
    const original = `print-files/${uid}/${id}/body/model.glb`;
    await bucket
      .file(`generated/${uid}/${id}/concept.png`)
      .save(Buffer.from("concept"), { resumable: false });
    await bucket
      .file(original)
      .save(Buffer.from("original-body"), { resumable: false });
    const preview = await call("getAdminJobPreview", {});
    assert.equal(
      preview.job.uid,
      uid,
      "operators can load the sanitized print-readiness preview",
    );
    assert.equal(
      new URL(preview.assetUrls[original]).hostname,
      "127.0.0.1",
      "local previews must read emulator storage, never production",
    );
    const input = {
      jobRef,
      uid,
      group: "body",
      taskId: "build-1",
      parentRevision: "concept-1",
      files: [{ role: "provider-glb", sourcePath: original }],
    };
    let [body] = await recordManufacturingArtifacts(input);
    await assert.rejects(
      call("reviewManufacturingFile", {
        id: body.id,
        sha256: "b".repeat(64),
        decision: "approved",
      }),
      /replaced/,
    );
    await call("reviewManufacturingFile", {
      id: body.id,
      sha256: body.sha256,
      decision: "approved",
      notes: "face checked",
    });
    [body] = await recordManufacturingArtifacts(input);
    assert.equal(
      body.decision,
      "approved",
      "byte-identical retry retains review",
    );
    await bucket
      .file(original)
      .save(Buffer.from("changed-body"), { resumable: false });
    const [replacement] = await recordManufacturingArtifacts(input);
    assert.notEqual(replacement.id, body.id);
    assert.equal(replacement.decision, "pending");
    assert.equal(
      (await bucket.file(body.storagePath).download())[0].toString(),
      "original-body",
      "old immutable bytes survive original overwrite",
    );
    await assert.rejects(
      call("reviewManufacturingFile", {
        id: body.id,
        sha256: body.sha256,
        decision: "approved",
      }),
      /replaced/,
    );
    body = replacement;
    await assert.rejects(
      call("releaseFigurinePackage", { route: "resin" }),
      /Review/,
    );
    await call("reviewManufacturingFile", {
      id: body.id,
      sha256: body.sha256,
      decision: "approved",
    });
    body = { ...body, decision: "approved" };
    const job = (await jobRef.get()).data(),
      source = currentBodyInput(job, [body]);
    assert.ok(source);
    const path = `print-files/${uid}/${id}/assembly/supplier.glb`,
      model = Buffer.from("measured-supplier-file");
    const sha = createHash("sha256").update(model).digest("hex");
    await bucket.file(path).save(model, { resumable: false });
    await jobRef.update({
      figurineAssembly: {
        status: "assembled",
        assemblyId: "assembly-1",
        sourceRevision: source.revision,
        namedBaseRevision: source.baseRevision,
        artifacts: { supplierGlb: path },
        metrics: {
          supplierDelivery: {
            units: "mm",
            sha256: sha,
            bodyHeightMm: 100,
            dimensionsMm: { x: 90, y: 70, z: 124 },
          },
        },
      },
    });
    const [supplier] = await recordManufacturingArtifacts({
      jobRef,
      uid,
      group: "assembly",
      taskId: "assembly-1",
      parentRevision: source.revision,
      files: [{ role: "supplier-glb", sourcePath: path }],
    });
    await call("reviewManufacturingFile", {
      id: supplier.id,
      sha256: supplier.sha256,
      decision: "approved",
    });
    await assert.rejects(
      call("releaseFigurinePackage", { route: "resin" }),
      /Review/,
      "historical 100mm blocks release even after approval",
    );
    await jobRef.update({
      "figurineAssembly.metrics.supplierDelivery.bodyHeightMm": 152,
      "figurineAssembly.metrics.supplierDelivery.dimensionsMm.z": 176,
    });
    await call("operatorAcceptJob", {});
    assert.equal(
      (await orderRef.get()).get("printBundle"),
      undefined,
      "acceptance does not build mixed original/supplier ZIP",
    );
    await assert.rejects(
      call("operatorUpdateFulfillment", { action: "start_production" }),
      /release/,
    );
    const originalFetch = globalThis.fetch;
    try {
      globalThis.fetch = async () => {
        throw new Error("Unexpected legacy external request");
      };
      await assert.rejects(
        call("runFigurinePrintTooling", {}),
        /retired/,
        "legacy paid repair/remesh cannot bypass production review",
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
    await call("releaseFigurinePackage", { route: "resin" });
    const bundle = (await orderRef.get()).get("printBundle");
    assert.ok(bundle.storagePath.startsWith(`supplier-packages/${uid}/${id}/`));
    const zip = (await bucket.file(bundle.storagePath).download())[0];
    // ZIP central directory names verify no original/model alternatives leaked.
    const names = [];
    for (let at = 0; at < zip.length - 46; at++)
      if (zip.readUInt32LE(at) === 0x02014b50) {
        const n = zip.readUInt16LE(at + 28);
        names.push(zip.subarray(at + 46, at + 46 + n).toString());
      }
    assert.deepEqual(names.sort(), ["figurine.glb", "job-sheet.txt"]);
    const detail = (await call("getOperatorJob", {})).job;
    assert.equal(
      detail.bundleUrl,
      null,
      "supplier ZIP must not acquire a durable token",
    );
    assert.equal(detail.manufacturing.releaseReady, true);
    await call("operatorUpdateFulfillment", { action: "start_production" });
    assert.equal(
      (await orderRef.get()).get("fulfillment.stage"),
      "in_production",
    );
    const app = express();
    app.use(api.readFigurinePackage);
    const server = createServer(app);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const host = `127.0.0.1:${server.address().port}`;
      const issue = () =>
        api.downloadFigurinePackage.run({
          auth,
          data: { jobId: id },
          rawRequest: { get: () => host },
        });
      const fresh = await issue();
      const downloaded = await fetch(fresh.url);
      assert.equal(downloaded.status, 200);
      assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()), zip);
      assert.equal((await fetch(fresh.url)).status, 403, "ticket is one-use");
      const revoked = await issue();
      await call("reviewManufacturingFile", {
        id: supplier.id,
        sha256: supplier.sha256,
        decision: "rejected",
        notes: "eye correction required",
      });
      assert.equal(
        (await fetch(revoked.url)).status,
        403,
        "rejection revokes an already-issued download ticket",
      );
      await assert.rejects(issue(), /release/);
      await orderRef.update({ "fulfillment.stage": "accepted" });
      await assert.rejects(
        call("operatorUpdateFulfillment", { action: "start_production" }),
        /release/,
      );
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }

    // A corrected painted file must survive later progress checks. The geometry
    // service boundary is deterministic here; actual geometry proof is covered
    // by Python tests with real GLB/3MF files.
    await call("reviewManufacturingFile", {
      id: supplier.id,
      sha256: supplier.sha256,
      decision: "approved",
    });
    const paintPath = `print-files/${uid}/${id}/color/original.3mf`,
      paint = Buffer.from("PK-original-painted-model");
    const paintSha = createHash("sha256").update(paint).digest("hex");
    await bucket.file(paintPath).save(paint, { resumable: false });
    const asset = {
      storagePath: paintPath,
      sha256: paintSha,
      contentType: "model/3mf",
      sourceStoragePath: path,
      sourceSha256: sha,
    };
    const colorState = {
      status: "converting",
      submissionState: "accepted",
      assemblyId: "assembly-1",
      taskId: "color-1",
      sourceSha256: sha,
      sourceStoragePath: path,
      approvedSha256: sha,
      inputFingerprint: createHash("sha256")
        .update(
          JSON.stringify([
            "assembly-1",
            path,
            sha,
            90,
            70,
            176,
            152,
            "cartoon",
            4,
            "snapmaker",
          ]),
        )
        .digest("hex"),
      assets: { "3mf": asset },
    };
    await jobRef.update({ figurineColorPrint: colorState });
    const fetchBeforeFailedPoll = globalThis.fetch;
    try {
      globalThis.fetch = async () => {
        throw new Error(
          "Provider polling unavailable in this integration test",
        );
      };
      await assert.rejects(call("runFigurineColorPrint", {}));
    } finally {
      globalThis.fetch = fetchBeforeFailedPoll;
    }
    const failedReview = await call("getManufacturingReview", {});
    const paintRecord = failedReview.files.find(
      (file) => file.role === "color-painted-3mf",
    );
    assert.ok(
      paintRecord,
      "provider paint stays reviewable and correctable when subsequent processing fails",
    );
    const staging = `operator-uploads/${auth.uid}/${id}/correction.3mf`,
      corrected = Buffer.from("PK-corrected-painted-model");
    const correctedSha = createHash("sha256").update(corrected).digest("hex");
    await bucket.file(staging).save(corrected, { resumable: false });
    process.env.PRINT_FILE_GENERATOR_URL = "http://local-geometry.invalid";
    const fetchBeforeCorrection = globalThis.fetch;
    let changeOrderDuringNormalization = true;
    try {
      globalThis.fetch = async (url, options) => {
        assert.equal(
          url,
          "http://local-geometry.invalid/v1/figurine/normalize-color-print",
        );
        const request = JSON.parse(options.body);
        assert.equal(request.reference_glb_path, `gs://${bucket.name}/${path}`);
        const output = `${request.output_prefix}/corrected.3mf`;
        await bucket
          .file(output.slice(`gs://${bucket.name}/`.length))
          .save(corrected, { resumable: false });
        if (changeOrderDuringNormalization)
          await orderRef.update({ "fulfillment.stage": "in_production" });
        return new Response(
          JSON.stringify({
            artifact_path: output,
            delivery: {
              units: "mm",
              sha256: correctedSha,
              bodyHeightMm: 152,
              dimensionsMm: { x: 90, y: 70, z: 176 },
              referenceSha256: sha,
            },
          }),
        );
      };
      await assert.rejects(
        call("replaceManufacturingFile", {
          id: paintRecord.id,
          storagePath: staging,
        }),
        /order changed/,
      );
      assert.equal(
        (
          await jobRef
            .collection("manufacturingArtifacts")
            .doc(paintRecord.id)
            .get()
        ).get("active"),
        true,
      );
      changeOrderDuringNormalization = false;
      await orderRef.update({ "fulfillment.stage": "accepted" });
      await call("replaceManufacturingFile", {
        id: paintRecord.id,
        storagePath: staging,
      });
    } finally {
      globalThis.fetch = fetchBeforeCorrection;
    }
    const current = (
      await jobRef
        .collection("manufacturingArtifacts")
        .where("active", "==", true)
        .get()
    ).docs.find((doc) => doc.get("role") === "supplier-painted-3mf");
    assert.equal(current.get("sha256"), correctedSha);
    assert.equal(current.get("decision"), "pending");
    await call("reviewManufacturingFile", {
      id: current.id,
      sha256: correctedSha,
      decision: "approved",
      notes: "eyes and assignments checked",
    });
    await call("runFigurineColorPrint", {});
    assert.equal(
      (await current.ref.get()).get("active"),
      true,
      "ready progress cannot undo correction",
    );
    assert.equal((await current.ref.get()).get("decision"), "approved");
    await call("releaseFigurinePackage", { route: "u1" });
    assert.equal((await orderRef.get()).get("printBundle.route"), "u1");
  },
);

test(
  "correction staging storage rules enforce operator role, ownership and private supplier packages",
  { skip: !enabled },
  async () => {
    const { initializeApp: initializeClient, deleteApp } =
      await import("firebase/app");
    const {
      connectStorageEmulator,
      getStorage: clientStorage,
      uploadBytes,
      ref,
      getBytes,
    } = await import("firebase/storage");
    const [host, port] = process.env.STORAGE_EMULATOR_HOST.replace(
      /^https?:\/\//,
      "",
    ).split(":");
    const clients = [];
    function storageFor(uid, role) {
      const app = initializeClient(
        {
          apiKey: "demo-api-key",
          appId: `demo-${uid}`,
          projectId: "demo-manufacturing-release",
          storageBucket: "demo-manufacturing-release.appspot.com",
        },
        `manufacturing-rule-${uid}-${Date.now()}`,
      );
      clients.push(app);
      const storage = clientStorage(app);
      connectStorageEmulator(storage, host, Number(port), {
        mockUserToken: {
          sub: uid,
          role,
          firebase: { sign_in_provider: "password", identities: {} },
        },
      });
      return storage;
    }
    try {
      const operator = storageFor("operator-rules", "operator"),
        customer = storageFor("customer-rules", "user");
      const payload = new Uint8Array([1, 2, 3]);
      await uploadBytes(
        ref(operator, "operator-uploads/operator-rules/job-rules/valid.glb"),
        payload,
      );
      await assert.rejects(
        uploadBytes(
          ref(
            operator,
            "operator-uploads/other-operator/job-rules/invalid.glb",
          ),
          payload,
        ),
        /unauthorized/,
      );
      await assert.rejects(
        uploadBytes(
          ref(
            customer,
            "operator-uploads/customer-rules/job-rules/invalid.glb",
          ),
          payload,
        ),
        /unauthorized/,
      );
      await assert.rejects(
        uploadBytes(
          ref(
            operator,
            "operator-uploads/operator-rules/job-rules/invalid.png",
          ),
          payload,
        ),
        /unauthorized/,
      );
      await assert.rejects(
        uploadBytes(
          ref(
            operator,
            "supplier-packages/customer-rules/job-rules/invalid.zip",
          ),
          payload,
        ),
        /unauthorized/,
      );
      const path = "supplier-packages/customer-rules/job-rules/private.zip";
      await getStorage()
        .bucket("demo-manufacturing-release.appspot.com")
        .file(path)
        .save(Buffer.from("private"), { resumable: false });
      await assert.rejects(getBytes(ref(operator, path)), /unauthorized/);
    } finally {
      await Promise.all(clients.map(deleteApp));
    }
  },
);
