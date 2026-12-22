import { createHash, randomUUID } from "node:crypto";
import { getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import {
  extensionForMimeType,
  extractGeneratedImage,
  generateVertexImage,
  nearestSupportedAspectRatio,
  readImageDimensions,
} from "./aiProvider.js";
import { buildMeshyOpenApiUrl } from "./meshyFigurineProvider.js";
import { deliveryCandidate, type ReviewFile } from "./figurineRelease.js";
import { printFileGeneratorHeaders } from "./printFileGeneratorClient.js";

type JobScope = { uid: string; jobId: string };

export type FigurineColorPrintInput = JobScope & {
  assemblyId: string;
  assembledGlbPath: string;
  /** SHA-256 from the operator's approved assembly file revision. */
  approvedSha256: string;
  dimensionsMm: { x: number; y: number; z: number };
  bodyHeightMm: 152;
};

export type FigurineManufacturingAsset = {
  storagePath: string;
  sha256: string;
  contentType: string;
  sourceStoragePath: string;
  sourceSha256: string;
};

export type FigurineColorPrintResult =
  | { status: "pending"; taskId: string | null }
  | {
      status: "ready";
      taskId: string;
      asset: FigurineManufacturingAsset;
      delivery: FigurineColorPrintDelivery;
      assets: Record<string, FigurineManufacturingAsset>;
    };

export type FigurineColorPrintDelivery = {
  units: "mm";
  sha256: string;
  dimensionsMm: { x: number; y: number; z: number };
  bodyHeightMm: number;
  referenceSha256: string;
  geometryVerification?: string;
};

type ColorPrintState = {
  status: "pending" | "converting" | "ready" | "failed";
  inputFingerprint: string;
  assemblyId: string;
  sourceStoragePath: string;
  sourceSha256: string;
  approvedSha256: string;
  taskId: string | null;
  submissionState: "submitting" | "accepted" | "unknown";
  leaseId: string;
  leaseExpiresAt: number;
  processing?: boolean;
  createdAt: number;
  updatedAt: number;
  assets: Record<string, FigurineManufacturingAsset>;
  asset?: FigurineManufacturingAsset;
  delivery?: FigurineColorPrintDelivery;
  errorCode?: string;
};

type NormalizationRequest = {
  job_id: string;
  uid: string;
  source_3mf_path: string;
  output_prefix: string;
  reference_glb_path: string;
  reference_dimensions_mm: FigurineColorPrintInput["dimensionsMm"];
  body_height_mm: 152;
};

/** Injectable boundaries keep paid requests out of tests and make races reproducible. */
export type FigurineColorPrintDependencies = {
  now(): number;
  transaction<T>(
    scope: JobScope,
    update: (job: Record<string, unknown>) => {
      nextState?: ColorPrintState;
      result: T;
    },
  ): Promise<T>;
  read(path: string): Promise<{ bytes: Buffer; contentType: string }>;
  save(path: string, bytes: Buffer, contentType: string): Promise<void>;
  generateFlat(
    bytes: Buffer,
    contentType: string,
  ): Promise<{ bytes: Buffer; contentType: string }>;
  submit(request: {
    model_url: string;
    max_colors: 4;
    style: "cartoon";
    printer_brand: "snapmaker";
  }): Promise<string>;
  poll(
    taskId: string,
  ): Promise<{ status: string; model_urls?: Record<string, string> }>;
  download(url: string): Promise<Buffer>;
  normalize(
    request: NormalizationRequest,
  ): Promise<{ artifact_path: string; delivery: FigurineColorPrintDelivery }>;
};

const sha256 = (bytes: Buffer | string) =>
  createHash("sha256").update(bytes).digest("hex");
const submissionLeaseMs = 5 * 60 * 1000;
const maxModelBytes = 100 * 1024 * 1024;
const shaPattern = /^[a-f0-9]{64}$/;

export function buildFigurineFlatLightingPrompt(): string {
  // Keep aligned with the reviewed experiment's buildVertexDelightPrompt.
  return [
    "Edit this image. Remove all lighting effects: cast shadows, form shading, ambient occlusion, highlights, specular reflections, glare, sheen, rim light, and anything else that looks like lighting or a reflection.",
    "Render every surface in its flat, unlit base color, as if lit by perfectly even, shadowless light from every direction. Each material keeps one uniform color: skin is one even skin tone, each fabric or leather is one even color, metal is one even flat color, and hair or eyebrows are one even color.",
    "Keep everything else exactly the same: the same character, face, identity, expression, eyes, pose, proportions, outfit design, colors, props, and composition. Do not add or remove details.",
    "Keep the full figure visible from the top of the head to the soles of the feet. Do not crop or zoom.",
    "Plain white background. No text, no watermark.",
    "Output only the edited image.",
  ].join("\n");
}

function assertScope(scope: JobScope): void {
  for (const value of [scope.uid, scope.jobId]) {
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(value))
      throw new Error("Invalid job scope.");
  }
}

function assertScopedPath(
  scope: JobScope,
  path: string,
  prefixes = ["print-files"],
): void {
  assertScope(scope);
  if (
    path.includes("\\") ||
    path.split("/").some((part) => part === "." || part === "..") ||
    !prefixes.some((prefix) =>
      path.startsWith(`${prefix}/${scope.uid}/${scope.jobId}/`),
    )
  ) {
    throw new Error("Storage path is outside the job scope.");
  }
}

function assertInput(input: FigurineColorPrintInput): void {
  assertScopedPath(input, input.assembledGlbPath);
  if (
    !input.assembledGlbPath.endsWith(".glb") ||
    !shaPattern.test(input.approvedSha256) ||
    !/^[a-zA-Z0-9_-]{1,160}$/.test(input.assemblyId) ||
    input.bodyHeightMm !== 152 ||
    !Object.values(input.dimensionsMm).every(
      (value) => Number.isFinite(value) && value > 0,
    )
  ) {
    throw new Error("Invalid approved assembly revision or dimensions.");
  }
}

function assertCurrentAssembly(
  job: Record<string, unknown>,
  input: FigurineColorPrintInput,
): void {
  const assembly = job.figurineAssembly as
    | {
        status?: string;
        assemblyId?: string;
        sourceRevision?: string;
        artifacts?: { supplierGlb?: string };
        metrics?: { supplierDelivery?: FigurineColorPrintDelivery };
      }
    | undefined;
  const delivery = assembly?.metrics?.supplierDelivery;
  if (
    job.uid !== input.uid ||
    assembly?.status !== "assembled" ||
    assembly.assemblyId !== input.assemblyId ||
    assembly.artifacts?.supplierGlb !== input.assembledGlbPath ||
    delivery?.sha256 !== input.approvedSha256 ||
    delivery.units !== "mm" ||
    !Number.isFinite(delivery.bodyHeightMm) ||
    Math.abs(delivery.bodyHeightMm - 152) > 0.05 ||
    (["x", "y", "z"] as const).some(
      (axis) => delivery.dimensionsMm?.[axis] !== input.dimensionsMm[axis],
    )
  ) {
    throw new Error("Stale or unapproved figurine assembly revision.");
  }
  const files = job.manufacturingFiles as
    | Array<Record<string, unknown>>
    | undefined;
  if (
    !files?.some(
      (file) =>
        file.active === true &&
        file.role === "supplier-glb" &&
        file.taskId === input.assemblyId &&
        (file.storagePath === input.assembledGlbPath ||
          file.sourcePath === input.assembledGlbPath) &&
        file.sha256 === input.approvedSha256 &&
        file.parentRevision === assembly.sourceRevision &&
        file.decision === "approved",
    )
  ) {
    throw new Error(
      "The current supplier GLB revision requires active operator approval.",
    );
  }
  const order = job.manufacturingOrder as
    | { fulfillment?: { stage?: string } }
    | undefined;
  if (!["paid", "accepted"].includes(order?.fulfillment?.stage ?? "")) {
    throw new Error("Color conversion requires a paid or accepted order.");
  }
  const current = deliveryCandidate(
    job,
    files.filter((file) => file.active === true) as ReviewFile[],
    "resin",
  );
  if (
    !current ||
    current.file.sha256 !== input.approvedSha256 ||
    (current.file.storagePath !== input.assembledGlbPath &&
      current.file.sourcePath !== input.assembledGlbPath)
  ) {
    throw new Error(
      "Upstream body, image or texture approval lineage changed; review the current assembly before color conversion.",
    );
  }
}

function readyResult(state: ColorPrintState): FigurineColorPrintResult {
  if (!state.taskId || !state.asset || !state.delivery)
    throw new Error("Incomplete ready color-print state.");
  return {
    status: "ready",
    taskId: state.taskId,
    asset: state.asset,
    delivery: state.delivery,
    assets: state.assets,
  };
}

export function createFigurineColorPrintAdapter(
  deps: FigurineColorPrintDependencies,
) {
  async function prepareFigurineFlatLighting(
    input: JobScope & { sourceImagePath: string },
  ): Promise<FigurineManufacturingAsset> {
    assertScopedPath(input, input.sourceImagePath, [
      "generated",
      "uploads",
      "print-files",
    ]);
    const source = await deps.read(input.sourceImagePath);
    if (
      !["image/png", "image/jpeg", "image/webp"].includes(source.contentType) ||
      !source.bytes?.length ||
      source.bytes.length > 8 * 1024 * 1024
    ) {
      throw new Error("Invalid flat-lighting source image.");
    }
    const sourceSha256 = sha256(source.bytes);
    const output = await deps.generateFlat(source.bytes, source.contentType);
    if (
      !["image/png", "image/jpeg", "image/webp"].includes(output.contentType) ||
      !output.bytes.length
    ) {
      throw new Error("Vertex returned an invalid flat-lighting image.");
    }
    const digest = sha256(output.bytes);
    const storagePath = `print-files/${input.uid}/${input.jobId}/figurine/flat-lighting/${sourceSha256}/${digest}.${extensionForMimeType(output.contentType)}`;
    await deps.save(storagePath, output.bytes, output.contentType);
    return {
      storagePath,
      sha256: digest,
      contentType: output.contentType,
      sourceStoragePath: input.sourceImagePath,
      sourceSha256,
    };
  }

  async function advanceFigurineColorPrint(
    input: FigurineColorPrintInput,
  ): Promise<FigurineColorPrintResult> {
    assertInput(input);
    const source = await deps.read(input.assembledGlbPath);
    if (
      !source.bytes?.length ||
      source.bytes.length > maxModelBytes ||
      sha256(source.bytes) !== input.approvedSha256
    ) {
      throw new Error(
        "Approved GLB SHA-256 no longer matches the stored file revision.",
      );
    }
    const fingerprint = sha256(
      JSON.stringify([
        input.assemblyId,
        input.assembledGlbPath,
        input.approvedSha256,
        input.dimensionsMm.x,
        input.dimensionsMm.y,
        input.dimensionsMm.z,
        152,
        "cartoon",
        4,
        "snapmaker",
      ]),
    );
    const leaseId = randomUUID();
    const claimed = await deps.transaction(input, (job) => {
      assertCurrentAssembly(job, input);
      const existing = job.figurineColorPrint as ColorPrintState | undefined;
      if (existing) {
        if (existing.inputFingerprint !== fingerprint)
          throw new Error(
            "Color-print task belongs to another assembly revision; reconcile it before starting another task.",
          );
        if (existing.status === "failed")
          throw new Error(
            "Color-print submission/task failed; operator reconciliation is required before any new paid submission.",
          );
        if (
          existing.status === "pending" &&
          !existing.taskId &&
          existing.leaseExpiresAt <= deps.now()
        ) {
          const nextState: ColorPrintState = {
            ...existing,
            status: "failed",
            submissionState: "unknown",
            errorCode: "submission_acceptance_unknown",
            updatedAt: deps.now(),
          };
          return {
            nextState,
            result: { state: nextState, submit: false, process: false },
          };
        }
        if (
          existing.status === "converting" &&
          existing.taskId &&
          (!existing.processing || existing.leaseExpiresAt <= deps.now())
        ) {
          const nextState = {
            ...existing,
            processing: true,
            leaseId,
            leaseExpiresAt: deps.now() + 10 * 60 * 1000,
            updatedAt: deps.now(),
          };
          return {
            nextState,
            result: { state: nextState, submit: false, process: true },
          };
        }
        return { result: { state: existing, submit: false, process: false } };
      }
      const nextState: ColorPrintState = {
        status: "pending",
        inputFingerprint: fingerprint,
        assemblyId: input.assemblyId,
        sourceStoragePath: input.assembledGlbPath,
        sourceSha256: input.approvedSha256,
        approvedSha256: input.approvedSha256,
        taskId: null,
        submissionState: "submitting",
        leaseId,
        leaseExpiresAt: deps.now() + submissionLeaseMs,
        createdAt: deps.now(),
        updatedAt: deps.now(),
        assets: {},
      };
      return {
        nextState,
        result: { state: nextState, submit: true, process: false },
      };
    });
    let state = claimed.state;
    async function persist(
      update: (current: ColorPrintState) => ColorPrintState,
    ): Promise<ColorPrintState> {
      return deps.transaction(input, (job) => {
        assertCurrentAssembly(job, input);
        const current = job.figurineColorPrint as ColorPrintState | undefined;
        if (
          !current ||
          current.inputFingerprint !== fingerprint ||
          current.leaseId !== state.leaseId
        ) {
          throw new Error("Stale color-print task state.");
        }
        const nextState = update(current);
        return { nextState, result: nextState };
      });
    }
    if (state.status === "failed")
      throw new Error(
        "Provider submission acceptance is unknown; operator reconciliation is required.",
      );
    if (state.status === "ready") return readyResult(state);
    if (claimed.submit) {
      let taskId: string;
      try {
        // Official contract: https://docs.meshy.ai/en/api/multi-color-print
        // A data URI avoids expiring URLs and guarantees the approved bytes are submitted.
        taskId = await deps.submit({
          model_url: `data:model/gltf-binary;base64,${source.bytes.toString("base64")}`,
          max_colors: 4,
          style: "cartoon",
          printer_brand: "snapmaker",
        });
        if (!taskId || taskId.length > 512)
          throw new Error("Missing provider task ID.");
      } catch {
        await persist((current) => ({
          ...current,
          status: "failed",
          submissionState: "unknown",
          errorCode: "submission_acceptance_unknown",
          updatedAt: deps.now(),
        }));
        throw new Error(
          "Meshy submission acceptance is unknown; do not resubmit before operator reconciliation.",
        );
      }
      // Retain the lease and input provenance; never repeat the POST if this write is interrupted.
      state = await persist((current) => ({
        ...current,
        status: "converting",
        taskId,
        submissionState: "accepted",
        updatedAt: deps.now(),
      }));
      return { status: "pending", taskId: state.taskId };
    }
    if (!state.taskId || !claimed.process)
      return { status: "pending", taskId: state.taskId };
    const taskId = state.taskId;
    try {
      const task = await deps.poll(taskId);
      if (["FAILED", "CANCELED", "EXPIRED"].includes(task.status)) {
        await persist((current) => ({
          ...current,
          status: "failed",
          errorCode: "provider_task_failed",
          updatedAt: deps.now(),
        }));
        throw new Error(
          "Meshy color-print task failed; operator review is required.",
        );
      }
      if (task.status !== "SUCCEEDED") return { status: "pending", taskId };
      if (!task.model_urls?.["3mf"] && !task.model_urls?.painted3mf)
        throw new Error("Meshy returned no painted 3MF asset.");
      const outputPrefix = `print-files/${input.uid}/${input.jobId}/figurine/color-print/${fingerprint}/${sha256(taskId)}`;
      for (const [format, url] of Object.entries(task.model_urls)) {
        if (!/^[a-zA-Z0-9_-]{1,50}$/.test(format))
          throw new Error("Invalid provider asset format.");
        if (state.assets[format]) continue;
        const bytes = await deps.download(url);
        if (!bytes.length) throw new Error("Empty Meshy color-print asset.");
        const digest = sha256(bytes);
        const contentType =
          format === "3mf" || format === "painted3mf"
            ? "model/3mf"
            : format === "glb"
              ? "model/gltf-binary"
              : "application/octet-stream";
        const storagePath = `${outputPrefix}/provider/${digest}.${format === "painted3mf" ? "3mf" : format}`;
        await deps.save(storagePath, bytes, contentType);
        const asset = {
          storagePath,
          sha256: digest,
          contentType,
          sourceStoragePath: input.assembledGlbPath,
          sourceSha256: input.approvedSha256,
        };
        state = await persist((current) => ({
          ...current,
          assets: { ...current.assets, [format]: asset },
          updatedAt: deps.now(),
        }));
      }
      const painted = state.assets["3mf"] ?? state.assets.painted3mf;
      const normalized = await deps.normalize({
        job_id: input.jobId,
        uid: input.uid,
        source_3mf_path: painted.storagePath,
        output_prefix: `${outputPrefix}/normalized`,
        reference_glb_path: input.assembledGlbPath,
        reference_dimensions_mm: input.dimensionsMm,
        body_height_mm: 152,
      });
      assertScopedPath(input, normalized.artifact_path);
      if (
        !normalized.artifact_path.startsWith(`${outputPrefix}/normalized/`) ||
        normalized.delivery.units !== "mm" ||
        !Number.isFinite(normalized.delivery.bodyHeightMm) ||
        Math.abs(normalized.delivery.bodyHeightMm - 152) > 0.05 ||
        normalized.delivery.referenceSha256 !== input.approvedSha256 ||
        !shaPattern.test(normalized.delivery.sha256) ||
        (["x", "y", "z"] as const).some(
          (axis) =>
            !Number.isFinite(normalized.delivery.dimensionsMm?.[axis]) ||
            Math.abs(
              normalized.delivery.dimensionsMm[axis] - input.dimensionsMm[axis],
            ) > 0.1,
        )
      ) {
        throw new Error(
          "Invalid normalized color-print delivery dimensions or lineage.",
        );
      }
      const normalizedBytes = await deps.read(normalized.artifact_path);
      if (sha256(normalizedBytes.bytes) !== normalized.delivery.sha256)
        throw new Error("Normalized color-print artifact hash mismatch.");
      const asset: FigurineManufacturingAsset = {
        storagePath: normalized.artifact_path,
        sha256: normalized.delivery.sha256,
        contentType: "model/3mf",
        sourceStoragePath: input.assembledGlbPath,
        sourceSha256: input.approvedSha256,
      };
      state = await persist((current) => ({
        ...current,
        status: "ready",
        asset,
        delivery: normalized.delivery,
        assets: { ...current.assets, normalized3mf: asset },
        updatedAt: deps.now(),
      }));
      return readyResult(state);
    } finally {
      // Poll/download/normalization errors can retry the same task immediately. A
      // crashed worker instead expires its processing lease without a new POST.
      await persist((current) => ({
        ...current,
        processing: false,
        updatedAt: deps.now(),
      })).catch(() => {});
    }
  }
  return { prepareFigurineFlatLighting, advanceFigurineColorPrint };
}

function requiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required configuration: ${name}.`);
  return value;
}

function bucket() {
  return getStorage().bucket(requiredEnv("APP_STORAGE_BUCKET"));
}

async function meshyRequest(
  endpoint: string,
  body?: unknown,
): Promise<Record<string, unknown>> {
  const response = await fetch(
    buildMeshyOpenApiUrl(endpoint, { apiVersion: "v1" }),
    {
      method: body ? "POST" : "GET",
      headers: {
        Authorization: `Bearer ${requiredEnv("MESHY_API_KEY")}`,
        "Content-Type": "application/json",
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(60_000),
    },
  );
  // Never retry the paid POST: a timed-out request may already have been accepted.
  if (!response.ok)
    throw new Error(
      `Meshy color-print request failed with HTTP ${response.status}.`,
    );
  return (await response.json()) as Record<string, unknown>;
}

const productionAdapter = createFigurineColorPrintAdapter({
  now: Date.now,
  transaction: async (scope, update) =>
    getFirestore().runTransaction(async (transaction) => {
      const ref = getFirestore().collection("jobs").doc(scope.jobId);
      const [snapshot, order, files] = await Promise.all([
        transaction.get(ref),
        transaction.get(getFirestore().collection("orders").doc(scope.jobId)),
        transaction.get(
          ref.collection("manufacturingArtifacts").where("active", "==", true),
        ),
      ]);
      if (!snapshot.exists) throw new Error("Figurine job does not exist.");
      const { nextState, result } = update({
        ...snapshot.data()!,
        manufacturingOrder: order.data(),
        manufacturingFiles: files.docs.map((doc) => ({
          ...doc.data(),
          id: doc.id,
        })),
      });
      if (nextState) transaction.update(ref, { figurineColorPrint: nextState });
      return result;
    }),
  read: async (path) => {
    const file = bucket().file(path);
    const [[bytes], [metadata]] = await Promise.all([
      file.download(),
      file.getMetadata(),
    ]);
    return {
      bytes,
      contentType:
        typeof metadata.contentType === "string"
          ? metadata.contentType
          : "application/octet-stream",
    };
  },
  save: async (path, bytes, contentType) => {
    try {
      await bucket()
        .file(path)
        .save(bytes, {
          resumable: false,
          contentType,
          preconditionOpts: { ifGenerationMatch: 0 },
        });
    } catch (error) {
      if ((error as { code?: number }).code !== 412) throw error;
      const [existing] = await bucket().file(path).download();
      if (sha256(existing) !== sha256(bytes))
        throw new Error("Immutable manufacturing artifact collision.");
    }
  },
  generateFlat: async (bytes, contentType) => {
    const dimensions = readImageDimensions(bytes, contentType);
    const result = extractGeneratedImage(
      await generateVertexImage({
        apiKey: requiredEnv("VERTEX_API_KEY"),
        model: process.env.VERTEX_IMAGE_MODEL?.trim() || "gemini-3-pro-image",
        imageConfig: {
          aspectRatio: dimensions
            ? nearestSupportedAspectRatio(dimensions.width, dimensions.height)
            : "3:4",
        },
        promptText: buildFigurineFlatLightingPrompt(),
        sourceImageBuffer: bytes,
        sourceMimeType: contentType,
      }),
    );
    return {
      bytes: Buffer.from(result.data, "base64"),
      contentType: result.mimeType ?? "image/png",
    };
  },
  submit: async (request) => {
    const result = await meshyRequest("/print/multi-color", request);
    if (typeof result.result !== "string")
      throw new Error("Meshy returned no task ID.");
    return result.result;
  },
  poll: async (taskId) => {
    const result = await meshyRequest(
      `/print/multi-color/${encodeURIComponent(taskId)}`,
    );
    if (typeof result.status !== "string")
      throw new Error("Invalid Meshy task response.");
    const urls = result.model_urls;
    if (
      urls !== undefined &&
      (!urls ||
        typeof urls !== "object" ||
        Array.isArray(urls) ||
        Object.values(urls).some((value) => typeof value !== "string"))
    )
      throw new Error("Invalid Meshy asset response.");
    return {
      status: result.status,
      ...(urls ? { model_urls: urls as Record<string, string> } : {}),
    };
  },
  download: async (url) => {
    const parsed = new URL(url);
    if (
      parsed.protocol !== "https:" ||
      parsed.hostname !== "assets.meshy.ai" ||
      parsed.username ||
      parsed.password
    ) {
      throw new Error("Unexpected Meshy asset URL.");
    }
    const response = await fetch(url, {
      redirect: "error",
      signal: AbortSignal.timeout(120_000),
    });
    if (!response.ok)
      throw new Error(
        `Meshy asset download failed with HTTP ${response.status}.`,
      );
    return Buffer.from(await response.arrayBuffer());
  },
  normalize: async (request) => {
    const bucketName = requiredEnv("APP_STORAGE_BUCKET");
    const serviceUrl = requiredEnv("PRINT_FILE_GENERATOR_URL").replace(
      /\/$/,
      "",
    );
    const response = await fetch(
      `${serviceUrl}/v1/figurine/normalize-color-print`,
      {
        method: "POST",
        headers: await printFileGeneratorHeaders(serviceUrl),
        signal: AbortSignal.timeout(480_000),
        body: JSON.stringify({
          ...request,
          source_3mf_path: `gs://${bucketName}/${request.source_3mf_path}`,
          reference_glb_path: `gs://${bucketName}/${request.reference_glb_path}`,
          output_prefix: `gs://${bucketName}/${request.output_prefix}`,
        }),
      },
    );
    if (!response.ok)
      throw new Error(
        `Color-print normalization failed with HTTP ${response.status}.`,
      );
    const result = (await response.json()) as {
      artifact_path: string;
      delivery: FigurineColorPrintDelivery;
    };
    if (
      typeof result.artifact_path !== "string" ||
      !result.artifact_path.startsWith(`gs://${bucketName}/`) ||
      !result.delivery
    ) {
      throw new Error("Invalid color-print normalization response.");
    }
    return {
      artifact_path: result.artifact_path.slice(`gs://${bucketName}/`.length),
      delivery: result.delivery,
    };
  },
});

export const prepareFigurineFlatLighting =
  productionAdapter.prepareFigurineFlatLighting;
export const advanceFigurineColorPrint =
  productionAdapter.advanceFigurineColorPrint;
