import { createHash, randomUUID } from "node:crypto";
import { pipeline } from "node:stream/promises";
import archiver from "archiver";
import {
  FieldValue,
  Timestamp,
  getFirestore,
  type DocumentReference,
  type Transaction,
} from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { HttpsError, onCall, onRequest } from "firebase-functions/v2/https";
import { z } from "zod";
import { requireOperatorRole } from "./authRoles.js";
import {
  currentBodyInput,
  deliveryCandidate,
  routeSchema,
  releasedPackage,
  fingerprint,
  deliverySchema,
  type ReviewFile,
} from "./figurineRelease.js";
import { jobDataIsFigurine } from "./figurineBuild.js";
import {
  recordManufacturingArtifacts,
  registerProviderFiles,
} from "./manufacturingArtifacts.js";
import { advanceFigurineColorPrint } from "./figurineColorPrint.js";
import { printFileGeneratorHeaders } from "./printFileGeneratorClient.js";

const jobId = z.string().regex(/^[a-zA-Z0-9_-]{8,80}$/);
const options = {
  secrets: ["APP_STORAGE_BUCKET"],
  timeoutSeconds: 540,
  memory: "1GiB" as const,
};
const bucket = () => getStorage().bucket(process.env.APP_STORAGE_BUCKET);
const invalid = (message: string) =>
  new HttpsError("failed-precondition", message);

export async function activeFiles(
  jobRef: DocumentReference,
  tx?: Transaction,
): Promise<ReviewFile[]> {
  const query = jobRef
    .collection("manufacturingArtifacts")
    .where("active", "==", true);
  const snapshot = tx ? await tx.get(query) : await query.get();
  return snapshot.docs.map(
    (doc) => ({ ...doc.data(), id: doc.id }) as ReviewFile,
  );
}

async function readState(id: string, tx: Transaction) {
  const db = getFirestore();
  const jobRef = db.collection("jobs").doc(id);
  const orderRef = db.collection("orders").doc(id);
  const [jobSnap, orderSnap, files] = await Promise.all([
    tx.get(jobRef),
    tx.get(orderRef),
    activeFiles(jobRef, tx),
  ]);
  const job = jobSnap.data();
  if (!job || !jobDataIsFigurine(job)) throw invalid("Select a figurine job.");
  return { job, jobRef, order: orderSnap.data(), orderRef, files };
}

function requireCurrentRelease(state: Awaited<ReturnType<typeof readState>>) {
  const selected = releasedPackage(
    state.jobRef.id,
    state.job,
    state.files,
    state.order ?? {},
  );
  if (!selected)
    throw invalid(
      "Review the current files and release their supplier package first.",
    );
  return selected;
}

export async function checkProductionRelease(tx: Transaction, id: string) {
  requireCurrentRelease(await readState(id, tx));
}

export const reviewManufacturingFile = onCall(options, async (request) => {
  const operator = requireOperatorRole(request);
  const parsed = z
    .object({
      jobId,
      id: z.string().regex(/^[\w-]{1,180}$/),
      sha256: z.string().regex(/^[a-f0-9]{64}$/),
      decision: z.enum(["approved", "rejected"]),
      notes: z.string().trim().max(2000).default(""),
    })
    .safeParse(request.data);
  if (!parsed.success)
    throw new HttpsError("invalid-argument", "Invalid file review.");
  const data = parsed.data;
  const db = getFirestore();
  const job = db.collection("jobs").doc(data.jobId);
  await db.runTransaction(async (tx) => {
    const ref = job.collection("manufacturingArtifacts").doc(data.id);
    const snap = await tx.get(ref);
    if (snap.get("active") !== true || snap.get("sha256") !== data.sha256)
      throw invalid("This file has been replaced. Refresh before reviewing.");
    if (
      snap.get("decision") === data.decision &&
      snap.get("notes") === data.notes
    )
      return;
    const review = {
      decision: data.decision,
      notes: data.notes,
      reviewedBy: operator.uid,
      reviewedAt: FieldValue.serverTimestamp(),
    };
    tx.update(ref, review);
    tx.create(ref.collection("reviews").doc(), {
      ...review,
      sha256: data.sha256,
    });
  });
  return { ok: true };
});

export async function manufacturingReviewList(
  id: string,
  assetUrls: (paths: string[]) => Promise<Record<string, string>>,
) {
  const state = await getFirestore().runTransaction((tx) => readState(id, tx));
  const urls = await assetUrls(state.files.map((file) => file.storagePath));
  const routes = routeSchema.options.filter((route) =>
    deliveryCandidate(state.job, state.files, route),
  );
  let releaseReady = false;
  if (state.order?.printBundle?.status === "ready") {
    const bundle = state.order.printBundle;
    releaseReady = routes.some(
      (route) =>
        route === bundle.route &&
        deliveryCandidate(state.job, state.files, route)?.revision ===
          bundle.revision,
    );
  }
  return {
    files: state.files.map((f) => ({
      id: f.id,
      role: f.role,
      sha256: f.sha256,
      decision: f.decision,
      notes: (f as ReviewFile & { notes?: string }).notes ?? "",
      storagePath: f.storagePath,
      taskId: f.taskId,
      url: urls[f.storagePath] ?? null,
    })),
    assemblyReady: !!currentBodyInput(state.job, state.files),
    routes,
    releaseReady,
    dimensionsMm:
      state.job.figurineAssembly?.metrics?.supplierDelivery?.dimensionsMm ??
      null,
    bodyHeightMm:
      state.job.figurineAssembly?.metrics?.supplierDelivery?.bodyHeightMm ??
      null,
    colorStatus: state.job.figurineColorPrint?.status ?? null,
    colorError: state.job.figurineColorPrint?.errorCode ?? null,
  };
}

// Import already-built jobs into the review ledger once. Never overwrite a
// corrected/selected revision by re-importing provider originals on refresh.
export async function ensureManufacturingReview(id: string) {
  const ref = getFirestore().collection("jobs").doc(id);
  const snap = await ref.get();
  const job = snap.data();
  if (!job || !jobDataIsFigurine(job)) throw invalid("Select a figurine job.");
  const existing = await ref
    .collection("manufacturingArtifacts")
    .where("group", "==", "body")
    .limit(1)
    .get();
  const preview = job.figurinePreview?.previewGlb;
  if (existing.empty && typeof preview === "string") {
    const outputPrefix = preview.slice(0, preview.lastIndexOf("/"));
    await registerProviderFiles({
      jobRef: ref,
      uid: job.uid,
      outputPrefix,
      taskId:
        job.figurineGeneration?.buildTaskId ??
        job.figurineGeneration?.modelTaskId ??
        "legacy-body",
      parentRevision: fingerprint([job.approvedImagePath, null]),
    });
  }
  const toolingPrefix = job.figurinePrintTooling?.outputPrefix;
  if (typeof toolingPrefix === "string") {
    const legacy = await ref
      .collection("manufacturingArtifacts")
      .where("group", "==", "legacy-tooling")
      .limit(1)
      .get();
    if (legacy.empty) {
      const [files] = await bucket().getFiles({ prefix: `${toolingPrefix}/` });
      await recordManufacturingArtifacts({
        jobRef: ref,
        uid: job.uid,
        group: "legacy-tooling",
        taskId: job.figurinePrintTooling.toolingId ?? "legacy-tooling",
        parentRevision:
          job.figurineAssembly?.sourceRevision ?? "legacy-assembly",
        files: files
          .filter((f) =>
            /\.(glb|stl|3mf|obj|mtl|png|jpe?g|webp)$/i.test(f.name),
          )
          .map((f) => ({ sourcePath: f.name, role: "legacy-tooling-return" })),
      });
    }
  }
}

export const runFigurineColorPrint = onCall(
  {
    ...options,
    secrets: [
      "APP_STORAGE_BUCKET",
      "MESHY_API_KEY",
      "PRINT_FILE_GENERATOR_URL",
    ],
  },
  async (request) => {
    requireOperatorRole(request);
    const id = jobId.safeParse(request.data?.jobId);
    if (!id.success) throw new HttpsError("invalid-argument", "Invalid job.");
    const state = await getFirestore().runTransaction((tx) =>
      readState(id.data, tx),
    );
    if (!["paid", "accepted"].includes(state.order?.fulfillment?.stage))
      throw invalid("Color conversion requires a paid or accepted order.");
    const resin = deliveryCandidate(state.job, state.files, "resin");
    if (!resin)
      throw invalid(
        "Approve the current supplier GLB and all provider returns before color conversion.",
      );
    try {
      const result = await advanceFigurineColorPrint({
        uid: state.job.uid,
        jobId: id.data,
        assemblyId: state.job.figurineAssembly.assemblyId,
        assembledGlbPath: state.job.figurineAssembly.artifacts.supplierGlb,
        approvedSha256: resin.file.sha256,
        dimensionsMm: resin.dimensions.dimensionsMm,
        bodyHeightMm: 152,
      });
      return { status: result.status, taskId: result.taskId };
    } catch (error) {
      throw invalid(
        error instanceof Error
          ? error.message
          : "Color conversion needs operator review.",
      );
    } finally {
      // Keep provider returns reviewable even if normalization fails. A bad paint
      // package can then be corrected instead of disappearing behind a task error.
      const latest = (await state.jobRef.get()).data()?.figurineColorPrint;
      if (
        latest?.assemblyId === state.job.figurineAssembly.assemblyId &&
        latest?.assets &&
        Object.keys(latest.assets).length
      ) {
        const currentFiles = await activeFiles(state.jobRef);
        // A ready-state progress request must preserve a reviewed correction.
        if (
          !currentFiles.some(
            (f) =>
              f.role === "supplier-painted-3mf" &&
              f.taskId === latest.taskId &&
              f.sha256 === latest.asset?.sha256 &&
              (f.storagePath === latest.asset?.storagePath ||
                f.sourcePath === latest.asset?.storagePath),
          )
        ) {
          await recordManufacturingArtifacts({
            jobRef: state.jobRef,
            uid: state.job.uid,
            group: "color",
            taskId: latest.taskId,
            guard: {
              assemblyId: state.job.figurineAssembly.assemblyId,
              stages: ["paid", "accepted"],
              ...(latest.asset ? { colorSha256: latest.asset.sha256 } : {}),
            },
            parentRevision: fingerprint([
              state.job.figurineAssembly.assemblyId,
              resin.file.sha256,
            ]),
            files: (
              Object.values(latest.assets) as Array<{ storagePath: string }>
            ).map((asset) => ({
              sourcePath: asset.storagePath,
              role:
                asset.storagePath === latest.asset?.storagePath
                  ? "supplier-painted-3mf"
                  : asset.storagePath.endsWith(".3mf")
                    ? "color-painted-3mf"
                    : "color-return",
            })),
          });
        }
      }
    }
  },
);

export const replaceManufacturingFile = onCall(
  { ...options, secrets: ["APP_STORAGE_BUCKET", "PRINT_FILE_GENERATOR_URL"] },
  async (request) => {
    const operator = requireOperatorRole(request);
    const parsed = z
      .object({
        jobId,
        id: z.string().regex(/^[a-f0-9]{64}$/),
        storagePath: z.string().max(500),
      })
      .safeParse(request.data);
    if (!parsed.success)
      throw new HttpsError("invalid-argument", "Invalid corrected file.");
    const data = parsed.data;
    if (
      !data.storagePath.startsWith(
        `operator-uploads/${operator.uid}/${data.jobId}/`,
      )
    )
      throw invalid(
        "Upload this correction into your operator staging folder.",
      );
    const state = await getFirestore().runTransaction((tx) =>
      readState(data.jobId, tx),
    );
    const old = state.files.find((f) => f.id === data.id);
    if (
      !old ||
      !["provider-glb", "supplier-painted-3mf", "color-painted-3mf"].includes(
        old.role,
      )
    )
      throw invalid(
        "Correct the body GLB or painted 3MF, then review the new revision.",
      );
    if (!["paid", "accepted"].includes(state.order?.fulfillment?.stage))
      throw invalid("Corrections require a paid or accepted order.");
    const extension = old.role === "provider-glb" ? "glb" : "3mf";
    if (!data.storagePath.endsWith(`.${extension}`))
      throw invalid(`Upload a .${extension} file.`);
    const [bytes] = await bucket().file(data.storagePath).download();
    if (bytes.length > 100 * 1024 * 1024 || bytes.length < 12)
      throw invalid("Invalid correction size.");
    if (extension === "glb" && bytes.toString("ascii", 0, 4) !== "glTF")
      throw invalid("The file is not a binary GLB.");
    if (extension === "3mf" && bytes.toString("ascii", 0, 2) !== "PK")
      throw invalid("The file is not a 3MF package.");
    const prefix = `print-files/${state.job.uid}/${data.jobId}/corrections/${randomUUID()}`;
    let path = `${prefix}/corrected.${extension}`;
    await bucket()
      .file(path)
      .save(bytes, {
        resumable: false,
        metadata: {
          contentType: extension === "glb" ? "model/gltf-binary" : "model/3mf",
        },
      });
    let delivery: ReturnType<typeof deliverySchema.parse> | undefined;
    if (extension === "3mf") {
      const reference = state.job.figurineAssembly?.metrics?.supplierDelivery;
      if (!reference)
        throw invalid("Rebuild and approve the current 152 mm assembly first.");
      const service = process.env.PRINT_FILE_GENERATOR_URL?.replace(/\/$/, "");
      if (!service) throw invalid("The print service is not configured.");
      const response = await fetch(
        `${service}/v1/figurine/normalize-color-print`,
        {
          method: "POST",
          headers: await printFileGeneratorHeaders(service),
          signal: AbortSignal.timeout(480_000),
          body: JSON.stringify({
            job_id: data.jobId,
            uid: state.job.uid,
            source_3mf_path: `gs://${bucket().name}/${path}`,
            output_prefix: `gs://${bucket().name}/${prefix}/normalized`,
            reference_glb_path: `gs://${bucket().name}/${state.job.figurineAssembly.artifacts.supplierGlb}`,
            reference_dimensions_mm: reference.dimensionsMm,
            body_height_mm: 152,
          }),
        },
      );
      if (!response.ok)
        throw invalid("The corrected 3MF did not pass its dimension check.");
      const normalized = (await response.json()) as {
        artifact_path: string;
        delivery: unknown;
      };
      const expected = `gs://${bucket().name}/${prefix}/normalized/`;
      if (!normalized.artifact_path.startsWith(expected))
        throw invalid("Unexpected normalized output path.");
      path = normalized.artifact_path.slice(`gs://${bucket().name}/`.length);
      delivery = deliverySchema.parse(normalized.delivery);
      if (
        (normalized.delivery as { referenceSha256?: string })
          .referenceSha256 !== reference.sha256 ||
        Math.abs(delivery.bodyHeightMm - 152) > 0.05
      )
        throw invalid(
          "The corrected 3MF does not match the approved supplier geometry.",
        );
    }
    // Recheck the selected upstream immediately before admitting a correction.
    const fresh = await getFirestore().runTransaction((tx) =>
      readState(data.jobId, tx),
    );
    if (
      !fresh.files.some((f) => f.id === old.id) ||
      fresh.job.figurineAssembly?.assemblyId !==
        state.job.figurineAssembly?.assemblyId
    )
      throw invalid("The job changed. Refresh before correcting it.");
    await recordManufacturingArtifacts({
      jobRef: state.jobRef,
      uid: state.job.uid,
      group: extension === "glb" ? "body" : "color",
      taskId: old.taskId,
      parentRevision: old.parentRevision,
      files: [
        {
          sourcePath: path,
          role: extension === "glb" ? old.role : "supplier-painted-3mf",
        },
      ],
      replaceId: old.id,
      retireIds:
        extension === "3mf"
          ? state.files
              .filter((f) => f.role === "supplier-painted-3mf")
              .map((f) => f.id)
          : [],
      guard: {
        assemblyId: state.job.figurineAssembly?.assemblyId ?? null,
        stages: ["paid", "accepted"],
        ...(extension === "3mf"
          ? { colorSha256: state.job.figurineColorPrint?.asset?.sha256 }
          : {}),
      },
      jobUpdate: ([record]) =>
        extension === "glb"
          ? { "figurinePreview.previewGlb": record.storagePath }
          : {
              "figurineColorPrint.asset": {
                ...(state.job.figurineColorPrint.asset ??
                  state.job.figurineColorPrint.assets["3mf"]),
                storagePath: record.storagePath,
                sha256: record.sha256,
              },
              "figurineColorPrint.assets.normalized3mf": {
                ...(state.job.figurineColorPrint.asset ??
                  state.job.figurineColorPrint.assets["3mf"]),
                storagePath: record.storagePath,
                sha256: record.sha256,
              },
              "figurineColorPrint.status": "ready",
              "figurineColorPrint.delivery": delivery,
            },
    });
    await bucket().file(data.storagePath).delete({ ignoreNotFound: true });
    return { status: "needs_review" };
  },
);

export const releaseFigurinePackage = onCall(options, async (request) => {
  const operator = requireOperatorRole(request);
  const parsed = z
    .object({ jobId, route: routeSchema })
    .safeParse(request.data);
  if (!parsed.success)
    throw new HttpsError(
      "invalid-argument",
      "Choose a figurine and a manufacturing route.",
    );
  const { jobId: id, route } = parsed.data;
  const db = getFirestore();
  const select = async (tx: Transaction) => {
    const state = await readState(id, tx);
    if (!["paid", "accepted"].includes(state.order?.fulfillment?.stage))
      throw invalid("Release requires a paid or accepted figurine order.");
    const selected = deliveryCandidate(state.job, state.files, route);
    if (!selected)
      throw invalid(
        "Review the current files and verify the production dimensions before release.",
      );
    return { ...state, selected };
  };
  const { selected, job, order } = await db.runTransaction(select);
  if (
    order?.printBundle?.status === "ready" &&
    order.printBundle.revision === selected.revision &&
    order.printBundle.route === route &&
    order.printBundle.storagePath?.startsWith(
      `supplier-packages/${job.uid}/${id}/`,
    )
  ) {
    return { status: "ready", revision: selected.revision };
  }
  const filename = route === "resin" ? "figurine.glb" : "figurine.3mf";
  const [model] = await bucket().file(selected.file.storagePath).download();
  if (
    createHash("sha256").update(model).digest("hex") !==
    selected.dimensions.sha256
  )
    throw invalid("The delivery file failed its checksum check.");
  const dim = selected.dimensions.dimensionsMm;
  const sheet = [
    `Order ${id}`,
    `File ${filename}`,
    `Process ${route === "resin" ? "full-color resin" : "four-filament U1"}`,
    "Import at 100% scale.",
    `Upright body height: ${selected.dimensions.bodyHeightMm} mm. Base adds height.`,
    `Finished dimensions in mm (width x depth x height): ${dim.x} x ${dim.y} x ${dim.z}`,
    `SHA-256: ${selected.dimensions.sha256}`,
  ].join("\n");
  const storagePath = `supplier-packages/${job.uid}/${id}/${randomUUID()}.zip`;
  const object = bucket().file(storagePath);
  const archive = archiver("zip");
  const written = pipeline(
    archive,
    object.createWriteStream({
      resumable: false,
      metadata: {
        contentType: "application/zip",
        cacheControl: "private,no-store",
      },
    }),
  );
  archive.append(sheet, { name: "job-sheet.txt" });
  archive.append(model, { name: filename });
  try {
    await Promise.all([written, archive.finalize()]);
    await db.runTransaction(async (tx) => {
      const current = await select(tx);
      if (current.selected.revision !== selected.revision)
        throw invalid("The selected files changed during packaging.");
      tx.update(current.orderRef, {
        printBundle: {
          status: "ready",
          route,
          revision: selected.revision,
          storagePath,
          sha256: selected.file.sha256,
          releasedBy: operator.uid,
          builtAt: FieldValue.serverTimestamp(),
        },
      });
    });
  } catch (error) {
    await object.delete({ ignoreNotFound: true }).catch(() => undefined);
    throw error;
  }
  return { status: "ready", revision: selected.revision };
});

// Short-lived tickets are checked against live review and order state when the
// browser uses them. Raw Storage download tokens would outlive a rejection.
export const downloadFigurinePackage = onCall(options, async (request) => {
  requireOperatorRole(request);
  const parsed = jobId.safeParse(request.data?.jobId);
  if (!parsed.success) throw new HttpsError("invalid-argument", "Invalid job.");
  const id = parsed.data;
  const token = randomUUID();
  const db = getFirestore();
  await db.runTransaction(async (tx) => {
    const state = await readState(id, tx);
    const { revision } = requireCurrentRelease(state);
    tx.create(state.jobRef.collection("supplierDownloads").doc(token), {
      revision,
      expiresAt: Timestamp.fromMillis(Date.now() + 60_000),
    });
  });
  const project = process.env.GCLOUD_PROJECT;
  const base =
    process.env.FUNCTIONS_EMULATOR === "true"
      ? `http://${request.rawRequest.get("host")}/${project}/us-central1`
      : `https://us-central1-${project}.cloudfunctions.net`;
  return { url: `${base}/readFigurinePackage?job=${id}&ticket=${token}` };
});

export const readFigurinePackage = onRequest(options, async (req, res) => {
  res.set("Cache-Control", "private, no-store");
  const parsed = z
    .object({ job: jobId, ticket: z.uuid() })
    .safeParse(req.query);
  if (req.method !== "GET" || !parsed.success) {
    res.sendStatus(400);
    return;
  }
  try {
    const storagePath = await getFirestore().runTransaction(async (tx) => {
      const state = await readState(parsed.data.job, tx);
      const ticket = await tx.get(
        state.jobRef.collection("supplierDownloads").doc(parsed.data.ticket),
      );
      const release = requireCurrentRelease(state);
      if (
        ticket.get("revision") !== release.revision ||
        !(ticket.get("expiresAt")?.toMillis() > Date.now())
      )
        throw invalid("Download expired.");
      tx.delete(ticket.ref);
      return release.path;
    });
    res.attachment(`figurine-${parsed.data.job}.zip`);
    await pipeline(bucket().file(storagePath).createReadStream(), res);
  } catch {
    if (!res.headersSent)
      res.status(403).send("Request a new download for the current release.");
  }
});
