import { initializeApp } from "firebase-admin/app";
import {
  FieldPath,
  FieldValue,
  getFirestore,
  Timestamp,
  type DocumentReference,
  type Query,
  type QuerySnapshot,
} from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { defineSecret } from "firebase-functions/params";
import { HttpsError, onCall, onRequest } from "firebase-functions/v2/https";
import { onSchedule } from "firebase-functions/v2/scheduler";
import archiver from "archiver";
import { randomUUID } from "node:crypto";
import { PassThrough } from "node:stream";
import Stripe from "stripe";
import { z } from "zod";

import { createPosterAiProvider } from "./aiProvider.js";
import { printFileGeneratorHeaders } from "./printFileGeneratorClient.js";
import {
  figurinePreviewWarningsForWorkflow,
  isFigurineStyle,
} from "./figurineWorkflow.js";
import { generateCreativeLabPrototypeConcept } from "./meshyFigurineProvider.js";
import {
  buildLocalMirrorError,
  firestoreSafeValue,
  figurinePreviewReadyForAssembly,
  initialPrintFileLocalMirror,
  jobDataIsFigurine,
  mirrorStoragePathsToLocalTmp,
  refreshJobCostFromFirestore,
  requeueFigurineBuildUpdate,
  resolveMeshyApiKeyForFigurine,
  resolveRequiredEnv,
  shouldQueueFigurineBuildOnPayment,
  type PrintFileLocalMirror,
} from "./figurineBuild.js";

// Post-payment figurine build trigger + page-4 scene render (storyfront §4b).
export { onFigurineBuildQueued } from "./figurineBuild.js";
export {
  generateScenePreview,
  onJobConceptReadyRenderScenes,
} from "./scenePreview.js";
// 3DPrintYou PRD R9-R11: GHL contact sync, order-milestone emails, and
// in-app order support requests.
export {
  onJobStageQueueGhlSync,
  processGhlSyncTask,
  requestOrderSupport,
  syncCustomerContact,
} from "./ghlSyncFunctions.js";
import { ghlContactLinkForUid } from "./ghlSyncFunctions.js";
import { activeFiles, checkProductionRelease, ensureManufacturingReview, manufacturingReviewList } from "./figurineSupplier.js";
import { currentBodyInput, deliverySchema } from "./figurineRelease.js";
import { recordManufacturingArtifacts } from "./manufacturingArtifacts.js";
export { reviewManufacturingFile, releaseFigurinePackage, downloadFigurinePackage, readFigurinePackage,
  runFigurineColorPrint, replaceManufacturingFile } from "./figurineSupplier.js";
import {
  customerJobDeletionBlock,
  isCustomerDeletedJob,
} from "./customerJobs.js";
import {
  FIGURINE_SALE,
  figurineCheckoutPricing,
} from "./figurinePromo.js";
import {
  evaluateCustomerConceptQuota,
  FREE_CONCEPT_QUOTA_EXCEEDED_MESSAGE,
  isPaidCustomerJob,
} from "./customerConceptQuota.js";
import {
  buildJobSheet,
  customerFieldsFromSession,
  operatorTabStages,
  operatorTabs,
  sanitizeOperatorJobDetail,
  sanitizeOperatorJobSummary,
  selectBundleFiles,
} from "./operatorConsole.js";
import { canTransition, displayJobId, pipelineStages } from "./pipeline.js";
import {
  adminSupportIssueTypes,
  adminSupportStatuses,
  collectAdminJobAssets,
  jobMatchesAdminSupportFilters,
  matchesAdminSupportSearch,
  normalizeAdminSupportNoteBody,
  normalizeAdminSupportStatus,
  sanitizeAdminSupportJobDetail,
  sanitizeAdminSupportJobSummary,
  type AdminSupportFilters,
  type AdminSupportJobSummary,
} from "./adminSupport.js";
import {
  requireAdminRole,
  requireOperatorRole,
  requireSignedInAccount,
  rolesFromAuth,
  type CallableAuth,
} from "./authRoles.js";
import {
  enabledWorkflowStyleReferenceImages,
  publicFigurineWorkflowConfig,
  readFigurineWorkflowConfig,
  resolveVisibleWorkflowStyle,
  saveFigurineWorkflowConfig as persistFigurineWorkflowConfig,
  validateFigurineWorkflowConfigInput,
  visibleWorkflowStyles,
  normalizeDirectMultiImageProviderSelection,
} from "./figurineWorkflowConfig.js";
import {
  defaultGenerationStaleAfterMs,
  fallbackFigurineCheckoutEligibility,
  hasManualProofFulfillmentMode,
  manualProofFulfillmentMode,
  publicGenerationProgressMessage,
  publicGenerationRecoveryMessage,
  shouldMarkGenerationStale,
} from "./generationRecovery.js";

initializeApp();

const db = getFirestore();
const publicAppUrl = defineSecret("PUBLIC_APP_URL");
const appStorageBucket = defineSecret("APP_STORAGE_BUCKET");
const printFileGeneratorUrl = defineSecret("PRINT_FILE_GENERATOR_URL");
const aiProviderRoute = defineSecret("AI_PROVIDER_ROUTE");
const vertexProject = defineSecret("VERTEX_PROJECT");
const vertexLocation = defineSecret("VERTEX_LOCATION");
const vertexGcsBucket = defineSecret("VERTEX_GCS_BUCKET");
const vertexImageModel = defineSecret("VERTEX_IMAGE_MODEL");
const vertexMaxSourceImageBytes = defineSecret("VERTEX_MAX_SOURCE_IMAGE_BYTES");
const vertexApiKey = defineSecret("VERTEX_API_KEY");
const meshyApiKey = defineSecret("MESHY_API_KEY");
const stripeSecretKey = defineSecret("STRIPE_SECRET_KEY");
const stripeWebhookSecret = defineSecret("STRIPE_WEBHOOK_SECRET");
const isDevProject = process.env.GCLOUD_PROJECT === "app-3dprintyou-dev";

function stripeClient() {
  const local = process.env.FUNCTIONS_EMULATOR === "true";
  const key = (local && process.env.DEV_STRIPE_TEST_KEY) || stripeSecretKey.value();
  if ((local || isDevProject) && !key?.startsWith("sk_test_")) {
    throw new HttpsError("failed-precondition", "Development requires Stripe test mode.");
  }
  return new Stripe(key);
}

const stripePosterPriceId = defineSecret("STRIPE_POSTER_PRICE_ID");
const stripeFigurinePaintedPriceId = defineSecret(
  "STRIPE_FIGURINE_PAINTED_PRICE_ID",
);
const stripeFigurineUnpaintedPriceId = defineSecret(
  "STRIPE_FIGURINE_UNPAINTED_PRICE_ID",
);
// Regular prices. Sale pricing is a server-applied Stripe coupon
// (figurinePromo.ts), so checkout returns to these on its own after the sale.
const figurineUnpaintedFallbackCents = FIGURINE_SALE.finishes.unpainted.regularCents;
const figurinePaintedFallbackCents = FIGURINE_SALE.finishes.painted.regularCents;

function optionalRuntimeValue(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

const vertexRuntimeSecrets = [
  aiProviderRoute,
  appStorageBucket,
  vertexProject,
  vertexLocation,
  vertexGcsBucket,
  vertexImageModel,
  vertexMaxSourceImageBytes,
  vertexApiKey,
];
const printFileRuntimeSecrets = [appStorageBucket, printFileGeneratorUrl];
const jobIdSchema = z.string().regex(/^[a-zA-Z0-9_-]{8,80}$/);

const createJobSchema = z.object({
  jobId: jobIdSchema,
  sourceImagePath: z.string().min(1),
  selectedStyle: z.string().min(1),
  productType: z.enum(["poster", "figurine"]).optional(),
  signText: z.string().max(64).optional(),
});

const checkoutSchema = z.object({
  jobId: jobIdSchema,
  paintOption: z.enum(["painted", "unpainted"]).optional(),
});

const reconcileGenerationSchema = z.object({
  jobId: jobIdSchema,
});

const deleteOwnJobSchema = z.object({
  jobId: jobIdSchema,
});

const adminSupportStatusSchema = z.enum(adminSupportStatuses);
const adminSupportIssueTypeSchema = z.enum(adminSupportIssueTypes);

const listAdminSupportJobsSchema = z.object({
  productType: z.enum(["poster", "figurine"]).optional(),
  jobStatus: z.string().trim().min(1).max(80).optional(),
  supportStatus: adminSupportStatusSchema.optional(),
  issueType: adminSupportIssueTypeSchema.optional(),
  pipelineStage: z.enum(pipelineStages).optional(),
  selectedStyle: z.string().trim().min(1).max(80).optional(),
  search: z.string().trim().max(120).optional(),
  pageSize: z.coerce.number().int().min(1).max(50).default(25),
  cursor: jobIdSchema.optional(),
});

const getAdminSupportJobSchema = z.object({
  jobId: jobIdSchema,
});

const getAdminJobPreviewSchema = z.object({
  jobId: jobIdSchema,
});

const listOperatorJobsSchema = z.object({
  tab: z.enum(operatorTabs),
  cursor: z.string().trim().min(1).max(128).optional(),
  limit: z.number().int().min(1).max(100).default(50),
});
const operatorJobsCursorPayloadSchema = z.object({
  updatedAtMs: z.number().int().nonnegative(),
  jobId: jobIdSchema,
});
const operatorJobIdSchema = z.object({
  jobId: jobIdSchema,
});

const operatorUpdateFulfillmentSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start_production"), jobId: jobIdSchema }),
  z.object({
    action: z.literal("set_production_substate"),
    jobId: jobIdSchema,
    subState: z.enum(["printing", "painting"]),
  }),
  z.object({
    action: z.literal("release_manual_proof"),
    jobId: jobIdSchema,
    reviewedConceptPath: z.string().min(1).max(500),
  }),
  z.object({
    action: z.literal("reject"),
    jobId: jobIdSchema,
    reason: z.string().min(5).max(2000),
  }),
  z.object({
    action: z.literal("ship"),
    jobId: jobIdSchema,
    carrier: z.string().min(2).max(60),
    trackingNumber: z.string().min(4).max(120),
  }),
]);

const addAdminSupportNoteSchema = z.object({
  jobId: jobIdSchema,
  body: z.string().trim().min(1).max(2000),
  status: adminSupportStatusSchema.optional(),
});

const approveGeneratedImageSchema = z.object({
  jobId: jobIdSchema,
  imagePath: z.string().min(1),
});

const requeueFigurineBuildSchema = z.object({
  jobId: jobIdSchema,
});

const defaultReliefSettings = {
  height_provider: "masked_depth_detail_blend",
  detail_source: "lithophane_baseline",
  detail_weight: 0.38,
  target_width_px: 400,
  geometry_analysis_width_px: 768,
  max_triangle_count: 1_000_000,
  max_binary_stl_bytes: 50_000_000,
} as const;

const defaultPhysicalDimensions = {
  target_width_mm: 139.7,
  target_height_mm: 190.5,
  image_window_width_mm: 127.0,
  image_window_height_mm: 177.8,
  border_mm: 6.35,
} as const;

const printFileGenerationTimeoutSeconds = 540;
const printFileGeneratorFetchTimeoutMs = 480_000;
const meshyModelDataUriByteLimit = 100 * 1024 * 1024;

type CheckoutSessionWebhookObject = {
  metadata?: {
    firebaseProject?: string;
    orderId?: string;
    jobId?: string;
    uid?: string;
    fulfillmentMode?: string;
  } | null;
  payment_intent?: string | { id?: string } | null;
  customer_details?: { name?: string | null; email?: string | null } | null;
  shipping_details?: {
    name?: string | null;
    address?: Record<string, string | null> | null;
  } | null;
  collected_information?: {
    shipping_details?: {
      name?: string | null;
      address?: Record<string, string | null> | null;
    } | null;
  } | null;
};

type GeneratedImage = {
  storagePath?: string;
};

const printFileArtifactPathsSchema = z.object({
  model_stl: z.string().min(1),
  heightmap_png: z.string().min(1),
  preview_glb: z.string().min(1),
  metadata_json: z.string().min(1),
  full_color_3mf: z.string().min(1),
  full_color_obj: z.string().min(1),
  full_color_obj_mtl: z.string().min(1),
  full_color_texture_png: z.string().min(1),
  full_color_vrml: z.string().min(1),
  full_color_ply: z.string().min(1),
  filament_palette_json: z.string().min(1),
  filament_layer_swaps_txt: z.string().min(1),
  filament_print_settings_json: z.string().min(1),
  filament_preview_png: z.string().min(1),
  debug_artifacts: z.record(z.string(), z.string().min(1)).default({}),
});

const printFileGenerationResponseSchema = z.object({
  job_id: z.string().min(1),
  status: z.string().min(1),
  artifact_paths: printFileArtifactPathsSchema,
  printability: z.object({
    status: z.string().min(1),
    checks: z.array(z.string()),
    warnings: z.array(z.string()).default([]),
  }),
});

const providerAuditEntrySchema = z
  .object({
    succeeded: z.string().min(1),
    attempted: z.array(z.string()).default([]),
    fallback_reason: z.string().min(1).optional(),
    model_version: z.string().min(1).optional(),
  })
  .passthrough();

const segmentationStatusSchema = z
  .object({
    status: z.string().min(1),
    mask_coverage: z.number().optional(),
    foreground_labels: z.array(z.string()).optional(),
    raw_segment_count: z.number().optional(),
  })
  .passthrough();

const printFileMetadataAuditSchema = z
  .object({
    normalized_width_px: z.number().optional(),
    normalized_height_px: z.number().optional(),
    geometry_analysis_width_px: z.number().optional(),
    geometry_analysis_height_px: z.number().optional(),
    height_provider: z.string().min(1).optional(),
    height_provider_policy: z.string().min(1).optional(),
    height_provider_fallback_only: z.boolean().optional(),
    height_provider_target_quality_path: z.boolean().optional(),
    height_provider_checkout_default_allowed: z.boolean().optional(),
    provider_audit: z.record(z.string(), providerAuditEntrySchema).optional(),
    segmentation_status: segmentationStatusSchema.optional(),
    face_analysis_status: z.record(z.string(), z.unknown()).optional(),
    surface_intent_status: z.record(z.string(), z.unknown()).optional(),
  })
  .passthrough();

type PrintFileArtifacts = {
  modelStl: string;
  heightmapPng: string;
  previewGlb: string;
  metadataJson: string;
  fullColor3mf: string;
  fullColorObj: string;
  fullColorObjMtl: string;
  fullColorTexturePng: string;
  fullColorVrml: string;
  fullColorPly: string;
  filamentPaletteJson: string;
  filamentLayerSwapsTxt: string;
  filamentPrintSettingsJson: string;
  filamentPreviewPng: string;
  debugArtifacts: Record<string, string>;
};

type PrintFileAudit =
  | {
      status: "captured";
      metadataJson: string;
      heightProvider: string | null;
      heightProviderPolicy: string | null;
      heightProviderFallbackOnly: boolean | null;
      heightProviderTargetQualityPath: boolean | null;
      heightProviderCheckoutDefaultAllowed: boolean | null;
      normalizedWidthPx: number | null;
      normalizedHeightPx: number | null;
      geometryAnalysisWidthPx: number | null;
      geometryAnalysisHeightPx: number | null;
      providerAudit: Record<
        string,
        z.infer<typeof providerAuditEntrySchema>
      > | null;
      segmentationStatus: z.infer<typeof segmentationStatusSchema> | null;
      faceAnalysisStatus: Record<string, unknown> | null;
      surfaceIntentStatus: Record<string, unknown> | null;
      capturedAt: FieldValue;
    }
  | {
      status: "unavailable";
      metadataJson: string;
      reason: string;
      capturedAt: FieldValue;
    };

function buildGenerationError(error: unknown) {
  return {
    message:
      error instanceof Error
        ? error.message
        : "Poster generation did not complete.",
    stage: "ai_generation",
  };
}

function classifyGenerationFailure(error: unknown): string {
  const message =
    error instanceof Error ? error.message.toLowerCase() : String(error);
  if (message.includes("memory") || message.includes("oom")) {
    return "worker_memory_exhausted_during_image_preflight";
  }
  if (message.includes("timeout") || message.includes("deadline")) {
    return "generation_runtime_exceeded";
  }
  if (message.includes("meshy")) {
    return "provider_generation_incomplete";
  }
  return "generation_incomplete";
}

function generationProgressUpdate(stage: string) {
  return {
    generationState: {
      state: "running",
      stage,
      lastProgressAt: FieldValue.serverTimestamp(),
      publicMessage: publicGenerationProgressMessage(stage),
    },
    updatedAt: FieldValue.serverTimestamp(),
  };
}

function generationReadyUpdate(stage = "finalized") {
  return {
    generationState: {
      state: "ready",
      stage,
      lastProgressAt: FieldValue.serverTimestamp(),
      completedAt: FieldValue.serverTimestamp(),
      publicMessage: publicGenerationProgressMessage(stage),
    },
  };
}

function generationFailureUpdate(input: {
  error: unknown;
  productType: "poster" | "figurine";
}) {
  const failureCode = classifyGenerationFailure(input.error);
  return {
    status: "failed",
    error: buildGenerationError(input.error),
    aiGeneration: {
      status: "failed",
      failedAt: FieldValue.serverTimestamp(),
      failureCode,
    },
    generationState: {
      state: "failed",
      stage: "terminal",
      lastProgressAt: FieldValue.serverTimestamp(),
      completedAt: FieldValue.serverTimestamp(),
      failureCode,
      publicMessage:
        input.productType === "figurine"
          ? publicGenerationRecoveryMessage()
          : "Your proof is ready for support review.",
    },
    ...(input.productType === "figurine"
      ? {
          readinessStatus: "personal_studio_review",
          manualCheckoutEligibility: {
            eligible: true,
            reason: "personal_studio_review",
          },
        }
      : {}),
    updatedAt: FieldValue.serverTimestamp(),
  };
}

async function markGenerationProgress(input: {
  jobRef: DocumentReference;
  jobId: string;
  styleId: string;
  stage: string;
  startedAtMs: number;
}): Promise<void> {
  await input.jobRef.set(generationProgressUpdate(input.stage), { merge: true });
  console.info("generation stage updated", {
    jobId: input.jobId,
    style: input.styleId,
    stage: input.stage,
    elapsedMs: Date.now() - input.startedAtMs,
    outcome: "progress",
  });
}

function buildPrintFileError(error: unknown) {
  return {
    message:
      error instanceof Error
        ? error.message
        : "3D print file generation did not complete.",
    stage: "print_file_generation",
  };
}

function storagePathToGcsUri(bucketName: string, storagePath: string): string {
  if (storagePath.startsWith("gs://")) {
    return storagePath;
  }

  return `gs://${bucketName}/${storagePath.replace(/^\/+/, "")}`;
}

function gcsUriToStoragePath(bucketName: string, gcsUri: string): string {
  const prefix = `gs://${bucketName}/`;
  return gcsUri.startsWith(prefix) ? gcsUri.slice(prefix.length) : gcsUri;
}

function normalizePrintFileArtifacts(
  bucketName: string,
  artifactPaths: z.infer<typeof printFileArtifactPathsSchema>,
): PrintFileArtifacts {
  return {
    modelStl: gcsUriToStoragePath(bucketName, artifactPaths.model_stl),
    heightmapPng: gcsUriToStoragePath(bucketName, artifactPaths.heightmap_png),
    previewGlb: gcsUriToStoragePath(bucketName, artifactPaths.preview_glb),
    metadataJson: gcsUriToStoragePath(bucketName, artifactPaths.metadata_json),
    fullColor3mf: gcsUriToStoragePath(bucketName, artifactPaths.full_color_3mf),
    fullColorObj: gcsUriToStoragePath(bucketName, artifactPaths.full_color_obj),
    fullColorObjMtl: gcsUriToStoragePath(
      bucketName,
      artifactPaths.full_color_obj_mtl,
    ),
    fullColorTexturePng: gcsUriToStoragePath(
      bucketName,
      artifactPaths.full_color_texture_png,
    ),
    fullColorVrml: gcsUriToStoragePath(
      bucketName,
      artifactPaths.full_color_vrml,
    ),
    fullColorPly: gcsUriToStoragePath(bucketName, artifactPaths.full_color_ply),
    filamentPaletteJson: gcsUriToStoragePath(
      bucketName,
      artifactPaths.filament_palette_json,
    ),
    filamentLayerSwapsTxt: gcsUriToStoragePath(
      bucketName,
      artifactPaths.filament_layer_swaps_txt,
    ),
    filamentPrintSettingsJson: gcsUriToStoragePath(
      bucketName,
      artifactPaths.filament_print_settings_json,
    ),
    filamentPreviewPng: gcsUriToStoragePath(
      bucketName,
      artifactPaths.filament_preview_png,
    ),
    debugArtifacts: Object.fromEntries(
      Object.entries(artifactPaths.debug_artifacts).map(
        ([name, artifactPath]) => [
          name,
          gcsUriToStoragePath(bucketName, artifactPath),
        ],
      ),
    ),
  };
}

function listPrintFileArtifactPaths(artifacts: PrintFileArtifacts): string[] {
  return [
    artifacts.modelStl,
    artifacts.previewGlb,
    artifacts.heightmapPng,
    artifacts.metadataJson,
    artifacts.fullColor3mf,
    artifacts.fullColorObj,
    artifacts.fullColorObjMtl,
    artifacts.fullColorTexturePng,
    artifacts.fullColorVrml,
    artifacts.fullColorPly,
    artifacts.filamentPaletteJson,
    artifacts.filamentLayerSwapsTxt,
    artifacts.filamentPrintSettingsJson,
    artifacts.filamentPreviewPng,
    ...Object.values(artifacts.debugArtifacts),
  ];
}

async function mirrorPrintFileArtifactsToLocalTmp(input: {
  bucketName: string;
  artifacts: PrintFileArtifacts;
}): Promise<PrintFileLocalMirror> {
  return mirrorStoragePathsToLocalTmp({
    bucketName: input.bucketName,
    storagePaths: listPrintFileArtifactPaths(input.artifacts),
  });
}

async function readPrintFileAudit(input: {
  bucketName: string;
  metadataJsonPath: string;
}): Promise<PrintFileAudit> {
  try {
    const [metadataBytes] = await getStorage()
      .bucket(input.bucketName)
      .file(input.metadataJsonPath)
      .download();
    const metadata = JSON.parse(metadataBytes.toString("utf8")) as unknown;
    const parsed = printFileMetadataAuditSchema.safeParse(metadata);
    if (!parsed.success) {
      return {
        status: "unavailable",
        metadataJson: input.metadataJsonPath,
        reason: "metadata_schema_mismatch",
        capturedAt: FieldValue.serverTimestamp(),
      };
    }

    return {
      status: "captured",
      metadataJson: input.metadataJsonPath,
      heightProvider: parsed.data.height_provider ?? null,
      heightProviderPolicy: parsed.data.height_provider_policy ?? null,
      heightProviderFallbackOnly:
        parsed.data.height_provider_fallback_only ?? null,
      heightProviderTargetQualityPath:
        parsed.data.height_provider_target_quality_path ?? null,
      heightProviderCheckoutDefaultAllowed:
        parsed.data.height_provider_checkout_default_allowed ?? null,
      normalizedWidthPx: parsed.data.normalized_width_px ?? null,
      normalizedHeightPx: parsed.data.normalized_height_px ?? null,
      geometryAnalysisWidthPx: parsed.data.geometry_analysis_width_px ?? null,
      geometryAnalysisHeightPx: parsed.data.geometry_analysis_height_px ?? null,
      providerAudit: parsed.data.provider_audit ?? null,
      segmentationStatus: parsed.data.segmentation_status ?? null,
      faceAnalysisStatus: parsed.data.face_analysis_status ?? null,
      surfaceIntentStatus: parsed.data.surface_intent_status ?? null,
      capturedAt: FieldValue.serverTimestamp(),
    };
  } catch (error) {
    return {
      status: "unavailable",
      metadataJson: input.metadataJsonPath,
      reason:
        error instanceof Error
          ? error.message.slice(0, 300)
          : "metadata_read_failed",
      capturedAt: FieldValue.serverTimestamp(),
    };
  }
}

async function generatePrintFilesForApprovedJob(input: {
  jobRef: DocumentReference;
  jobId: string;
  uid: string;
  selectedImagePath: string;
  selectedStyle: string;
}): Promise<PrintFileArtifacts> {
  const startedAt = Date.now();
  const serviceUrl = resolveRequiredEnv("PRINT_FILE_GENERATOR_URL").replace(
    /\/$/,
    "",
  );
  const bucketName = resolveRequiredEnv("APP_STORAGE_BUCKET");
  const outputPrefix = `print-files/${input.uid}/${input.jobId}`;

  console.info("print-file generation request started", {
    jobId: input.jobId,
    outputPrefix,
  });

  const response = await fetch(`${serviceUrl}/v1/generate`, {
    method: "POST",
    headers: await printFileGeneratorHeaders(serviceUrl),
    signal: AbortSignal.timeout(printFileGeneratorFetchTimeoutMs),
    body: JSON.stringify({
      job_id: input.jobId,
      uid: input.uid,
      selected_image_path: storagePathToGcsUri(
        bucketName,
        input.selectedImagePath,
      ),
      output_prefix: storagePathToGcsUri(bucketName, outputPrefix),
      dimensions: defaultPhysicalDimensions,
      relief: defaultReliefSettings,
      style_metadata: {
        selectedStyle: input.selectedStyle,
      },
    }),
  });

  console.info("print-file generator responded", {
    jobId: input.jobId,
    status: response.status,
    elapsedMs: Date.now() - startedAt,
  });

  if (!response.ok) {
    throw new Error(
      `Print file generator failed with HTTP ${response.status}: ${(await response.text()).slice(0, 1000)}`,
    );
  }

  const parsed = printFileGenerationResponseSchema.safeParse(
    await response.json(),
  );
  if (!parsed.success) {
    throw new Error("Print file generator returned an invalid response.");
  }

  const artifacts = normalizePrintFileArtifacts(
    bucketName,
    parsed.data.artifact_paths,
  );
  const printFileAudit = await readPrintFileAudit({
    bucketName,
    metadataJsonPath: artifacts.metadataJson,
  });

  await input.jobRef.set(
    {
      printFileStatus: "generated",
      printFileOutputPrefix: outputPrefix,
      printFileArtifacts: artifacts,
      printability: parsed.data.printability,
      printFileAudit,
      printFileGeneration: {
        provider: "print-file-generator",
        status: parsed.data.status,
        completedAt: FieldValue.serverTimestamp(),
      },
      printFileLocalMirror: initialPrintFileLocalMirror(),
      printFileError: null,
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true },
  );
  await input.jobRef
    .collection("audit")
    .doc("printFileGeneration")
    .set(printFileAudit, { merge: true });

  console.info("print-file job marked generated", {
    jobId: input.jobId,
    elapsedMs: Date.now() - startedAt,
  });

  try {
    const printFileLocalMirror = await mirrorPrintFileArtifactsToLocalTmp({
      bucketName,
      artifacts,
    });
    await input.jobRef.set(
      {
        printFileLocalMirror,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
    console.info("print-file local mirror completed", {
      jobId: input.jobId,
      status: printFileLocalMirror.status,
      elapsedMs: Date.now() - startedAt,
    });
  } catch (error) {
    await input.jobRef.set(
      {
        printFileLocalMirror: buildLocalMirrorError(error),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
    console.warn("print-file local mirror failed", {
      jobId: input.jobId,
      error: error instanceof Error ? error.message : String(error),
    });
  }

  return artifacts;
}

export const getFigurineWorkflowConfig = onCall(async () => {
  const config = await readFigurineWorkflowConfig(db);
  const publicConfig = publicFigurineWorkflowConfig(config);

  return {
    config: publicConfig,
    visibleStyles: visibleWorkflowStyles(publicConfig),
    roleGate: {
      active: false,
      ...config.roleGate,
    },
  };
});

export const getAdminFigurineWorkflowConfig = onCall(
  {},
  async (request) => {
    requireAdminSupport(request);
    const config = await readFigurineWorkflowConfig(db);

    return {
      config,
      visibleStyles: visibleWorkflowStyles(config),
      roleGate: {
        active: true,
        ...config.roleGate,
      },
    };
  },
);

export const saveFigurineWorkflowConfig = onCall(
  {},
  async (request) => {
    const admin = requireAdminSupport(request);
    const requestedConfig =
      request.data &&
      typeof request.data === "object" &&
      "config" in request.data
        ? (request.data as { config?: unknown }).config
        : request.data;

    const validationError =
      validateFigurineWorkflowConfigInput(requestedConfig);
    if (validationError) {
      throw new HttpsError(
        "invalid-argument",
        `Workflow config was not saved because the payload is invalid: ${validationError}`,
      );
    }

    const config = await persistFigurineWorkflowConfig({
      db,
      config: requestedConfig,
      uid: admin.uid,
    });

    return {
      config,
      visibleStyles: visibleWorkflowStyles(config),
      roleGate: {
        active: true,
        ...config.roleGate,
      },
    };
  },
);

export const createGenerationJob = onCall(
  {
    secrets: [...vertexRuntimeSecrets, meshyApiKey],
    // Vertex image responses plus provider handoff can exceed the 256 MiB
    // default before JavaScript gets a catchable exception. Keep enough headroom
    // for the proof bytes, Firebase SDK, and provider request at the same time.
    memory: "512MiB",
    timeoutSeconds: printFileGenerationTimeoutSeconds,
  },
  async (request) => {
    const account = requireSignedInAccount(request);

    const parsed = createJobSchema.safeParse(request.data);
    if (!parsed.success) {
      throw new HttpsError(
        "invalid-argument",
        "jobId, sourceImagePath, and selectedStyle are required.",
      );
    }

    const expectedUploadPrefix = `uploads/${account.uid}/${parsed.data.jobId}/`;
    const allowedImagePath = /\.(jpe?g|png)$/i.test(
      parsed.data.sourceImagePath,
    );
    if (
      !parsed.data.sourceImagePath.startsWith(expectedUploadPrefix) ||
      !allowedImagePath
    ) {
      throw new HttpsError(
        "permission-denied",
        "Source image must be an uploaded JPG or PNG under the signed-in user path.",
      );
    }

    const workflowConfig = await readFigurineWorkflowConfig(db);
    const workflowStyle = resolveVisibleWorkflowStyle(
      workflowConfig,
      parsed.data.selectedStyle,
    );

    if (!workflowStyle) {
      throw new HttpsError(
        "invalid-argument",
        "Selected style is not available in the current workflow configuration.",
      );
    }

    const productType =
      parsed.data.productType === "figurine" ||
      workflowStyle.productType === "figurine" ||
      isFigurineStyle(workflowStyle.id)
        ? "figurine"
        : "poster";
    // Storyfront collects the hero's first name before "Create my figurine".
    // Optional so legacy clients keep working; bad input uses the same
    // validation surface as operator-side sign updates.
    const initialSignText =
      productType === "figurine" && parsed.data.signText?.trim()
        ? normalizeFigurineSignText(parsed.data.signText)
        : null;
    const styleReferenceImages =
      enabledWorkflowStyleReferenceImages(workflowStyle);
    const jobRef = db.collection("jobs").doc(parsed.data.jobId);
    const callerRoles = request.auth ? rolesFromAuth(request.auth) : null;
    const isAdminOrOperator = Boolean(
      callerRoles?.isAdmin || callerRoles?.isOperator,
    );

    const generationStartedAtMs = Date.now();
    const initialJobDoc = {
      uid: account.uid,
      productType,
      status: "generating",
      sourceImagePath: parsed.data.sourceImagePath,
      selectedStyle: workflowStyle.id,
      selectedStyleLabel: workflowStyle.label,
      workflowConfig: {
        configPath: "adminConfig/figurineWorkflow",
        proofGenerationCount: workflowConfig.proofGenerationCount,
        visibleStyleCount: workflowConfig.visibleStyleCount,
        roleGateEnabled: workflowConfig.roleGate.enabled,
        styleReferenceImageCount: styleReferenceImages.length,
        styleReferenceImageIds: styleReferenceImages.map((image) => image.id),
        generationWorkflow: workflowStyle.generationWorkflow,
      },
      ...(productType === "figurine"
        ? {
            figurineStyle: workflowStyle.id,
            ...(initialSignText
              ? {
                  baseConfig: {
                    shape: "square",
                    baseId: "figurine-square-v1",
                    sign: { enabled: true, text: initialSignText },
                    updatedAt: FieldValue.serverTimestamp(),
                  },
                }
              : {}),
            postureMode: "natural",
            conceptSource: "generated_2d_proof",
            ...(workflowStyle.generationWorkflow === "direct_multi_image_to_3d"
              ? (() => {
                  const selection =
                    normalizeDirectMultiImageProviderSelection(workflowStyle);
                  return {
                    generated3dProvider: selection.provider,
                    generated3dProviderModel: selection.providerModel,
                  };
                })()
              : { generated3dProvider: "meshy" }),
            generated3dWorkflow: workflowStyle.generationWorkflow,
            readinessStatus: "concept_generating",
            checkoutEligibility: {
              eligible: false,
              reason: "Figurine preview is not generated yet.",
            },
            figurinePreview: {
              status: "not_started",
              previewGlb: null,
              printReadiness: "needs_review",
              warnings: figurinePreviewWarningsForWorkflow(
                workflowStyle.generationWorkflow,
              ),
            },
          }
        : {}),
      generatedImages: [],
      approvedImagePath: null,
      printFileStatus: "not_started",
      printFileArtifacts: null,
      printFileOutputPrefix: null,
      aiGeneration: {
        provider: null,
        status: "queued",
        startedAt: FieldValue.serverTimestamp(),
      },
      generationState: {
        state: "running",
        stage: "job_created",
        startedAt: FieldValue.serverTimestamp(),
        lastProgressAt: FieldValue.serverTimestamp(),
        publicMessage: publicGenerationProgressMessage("job_created"),
      },
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    };

    const creationOutcome = await db.runTransaction(async (tx) => {
      const existingJob = await tx.get(jobRef);
      if (existingJob.exists) {
        const existingJobData = existingJob.data();
        const isSameUpload =
          existingJobData?.uid === account.uid &&
          existingJobData.sourceImagePath === parsed.data.sourceImagePath &&
          existingJobData.selectedStyle === workflowStyle.id &&
          (existingJobData.productType ?? "poster") === productType;

        if (isSameUpload) {
          return {
            kind: "idempotent" as const,
            status:
              typeof existingJobData.status === "string"
                ? existingJobData.status
                : "unknown",
          };
        }

        throw new HttpsError("already-exists", "A different job uses this id.");
      }

      if (!isAdminOrOperator) {
        const userJobsSnap = await tx.get(
          db.collection("jobs").where("uid", "==", account.uid),
        );
        // Read the original payment in the same transaction as the quota
        // check. A job's pipelineUpdatedAt changes throughout fulfillment.
        const paidOrderRefs = userJobsSnap.docs
          .filter((job) => isPaidCustomerJob(job.data()))
          .map((job) => db.collection("orders").doc(job.id));
        const paidOrders = paidOrderRefs.length
          ? await tx.getAll(...paidOrderRefs, { fieldMask: ["fulfillment.history"] })
          : [];
        const histories = new Map(
          paidOrders.map((order) => [order.id, order.get("fulfillment.history")]),
        );
        const quota = evaluateCustomerConceptQuota({
          existingJobs: userJobsSnap.docs.map((job) => ({
            ...job.data(),
            orderHistory: histories.get(job.id),
          })),
          isAdminOrOperator: false,
        });
        if (!quota.allowed) {
          return {
            kind: "quota_exceeded" as const,
            message: quota.message ?? FREE_CONCEPT_QUOTA_EXCEEDED_MESSAGE,
          };
        }
      }

      tx.set(jobRef, initialJobDoc);
      return { kind: "created" as const };
    });

    if (creationOutcome.kind === "idempotent") {
      return {
        jobId: jobRef.id,
        status: creationOutcome.status,
        idempotent: true,
      };
    }

    if (creationOutcome.kind === "quota_exceeded") {
      const bucketName =
        optionalRuntimeValue(appStorageBucket.value()) ??
        optionalRuntimeValue(process.env.APP_STORAGE_BUCKET);
      if (bucketName) {
        void getStorage()
          .bucket(bucketName)
          .file(parsed.data.sourceImagePath)
          .delete({ ignoreNotFound: true })
          .catch(() => {});
      }
      throw new HttpsError("resource-exhausted", creationOutcome.message);
    }
    console.info("generation stage updated", {
      jobId: jobRef.id,
      style: workflowStyle.id,
      stage: "job_created",
      elapsedMs: Date.now() - generationStartedAtMs,
      outcome: "progress",
    });

    // realistic_person Creative Lab styles reuse the Meshy concept gate: one
    // Vertex person render feeds the prototype and the customer reviews the
    // Meshy concept image, exactly like the template_face_swap chibi path.
    const usesRealisticPersonConceptGate =
      productType === "figurine" &&
      workflowStyle.generationWorkflow === "creative_lab_figure" &&
      workflowStyle.proofMode === "generated_options" &&
      workflowStyle.proofRendering === "realistic_person";

    try {
      await markGenerationProgress({
        jobRef,
        jobId: jobRef.id,
        styleId: workflowStyle.id,
        stage: "proof_generation_started",
        startedAtMs: generationStartedAtMs,
      });
      const aiProvider = createPosterAiProvider();
      const generation = await aiProvider.generatePosterConcept({
        jobId: jobRef.id,
        uid: account.uid,
        sourceImagePath: parsed.data.sourceImagePath,
        selectedStyle: workflowStyle.id,
        selectedStyleLabel: workflowStyle.label,
        productType,
        proofGenerationCount: usesRealisticPersonConceptGate
          ? 1
          : workflowConfig.proofGenerationCount,
        baseProofPrompt: workflowConfig.baseProofPrompt,
        stylePrompt: workflowStyle.prompt,
        proofMode: workflowStyle.proofMode,
        proofRendering: workflowStyle.proofRendering,
        proofOutfit: workflowStyle.proofOutfit,
        referenceImages: styleReferenceImages,
      });
      await markGenerationProgress({
        jobRef,
        jobId: jobRef.id,
        styleId: workflowStyle.id,
        stage: "proof_generation_completed",
        startedAtMs: generationStartedAtMs,
      });
      const proofStoragePaths =
        generation.status === "stubbed"
          ? Array.from(
              {
                length:
                  generation.generatedImagePaths.length ||
                  workflowConfig.proofGenerationCount,
              },
              () => parsed.data.sourceImagePath,
            )
          : generation.generatedImagePaths;

      if (proofStoragePaths.length === 0) {
        throw new Error("AI provider returned no generated proof image path.");
      }

      // Template-face-swap and realistic_person Creative Lab styles skip the
      // multi-proof review. Creative Lab styles use Meshy's concept gate;
      // direct-3D styles review the swapped image before spending
      // Multi-Image-to-3D credits.
      if (
        productType === "figurine" &&
        (workflowStyle.proofMode === "template_face_swap" ||
          usesRealisticPersonConceptGate) &&
        generation.status !== "stubbed"
      ) {
        const faceSwapImagePath = proofStoragePaths[0];
        if (workflowStyle.generationWorkflow === "direct_multi_image_to_3d") {
          await jobRef.set(
            {
              status: "preview_ready",
              generatedImages: [
                {
                  id: "direct-3d-input-1",
                  label: `${workflowStyle.label} direct-3D input`,
                  storagePath: faceSwapImagePath,
                  status: "ready",
                  isPlaceholder: false,
                },
              ],
              conceptSource: "direct_multi_image_to_3d_input",
              aiGeneration: {
                provider: generation.provider,
                status: generation.status,
                generatedImagePaths: generation.generatedImagePaths,
                metadata: generation.metadata,
                completedAt: FieldValue.serverTimestamp(),
              },
              readinessStatus: "concept_ready",
              checkoutEligibility: {
                eligible: false,
                reason:
                  "Generate the 3D figurine from the approved direct-3D input before checkout can be considered.",
              },
              ...generationReadyUpdate(),
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true },
          );
          await refreshJobCostFromFirestore(
            jobRef,
            "proof_generation_completed",
          );

          return {
            jobId: jobRef.id,
            status: "preview_ready",
          };
        }

        await markGenerationProgress({
          jobRef,
          jobId: jobRef.id,
          styleId: workflowStyle.id,
          stage: "meshy_prototype_started",
          startedAtMs: generationStartedAtMs,
        });
        const concept = await generateCreativeLabPrototypeConcept({
          jobId: jobRef.id,
          uid: account.uid,
          sourceImagePath: faceSwapImagePath,
          conceptOutputPrefix: `generated/${account.uid}/${jobRef.id}`,
          modelId: "creative-lab-original",
          apiKey: resolveMeshyApiKeyForFigurine(),
        });
        await markGenerationProgress({
          jobRef,
          jobId: jobRef.id,
          styleId: workflowStyle.id,
          stage: "meshy_prototype_completed",
          startedAtMs: generationStartedAtMs,
        });

        await jobRef.set(
          {
            status: "preview_ready",
            generatedImages: concept.conceptImagePaths.map(
              (conceptImagePath, index) => ({
                id: `meshy-concept-${index + 1}`,
                label: `${workflowStyle.label} figure concept`,
                storagePath: conceptImagePath,
                status: "ready",
                isPlaceholder: false,
              }),
            ),
            conceptSource: "meshy_prototype_concept",
            figurineConcept: {
              provider: concept.provider,
              workflow: concept.workflow,
              prototypeTaskId: concept.prototypeTaskId,
              conceptImagePaths: concept.conceptImagePaths,
              faceSwapImagePath,
              consumedCredits: concept.consumedCredits,
              status: concept.status,
              createdAt: FieldValue.serverTimestamp(),
            },
            aiGeneration: {
              provider: generation.provider,
              status: generation.status,
              generatedImagePaths: generation.generatedImagePaths,
              metadata: generation.metadata,
              completedAt: FieldValue.serverTimestamp(),
            },
            readinessStatus: "concept_ready",
            checkoutEligibility: {
              eligible: false,
              reason:
                "Generate the 3D figurine from the approved concept before checkout can be considered.",
            },
            ...generationReadyUpdate(),
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true },
        );
        await refreshJobCostFromFirestore(jobRef, "proof_generation_completed");

        return {
          jobId: jobRef.id,
          status: "preview_ready",
        };
      }

      await jobRef.set(
        {
          status: "preview_ready",
          generatedImages: proofStoragePaths.map((proofStoragePath, index) => ({
            id: `preview-${index + 1}`,
            label:
              generation.status === "stubbed"
                ? `Source photo proof ${index + 1}`
                : productType === "figurine"
                  ? `Figurine proof ${index + 1}`
                  : `Poster proof ${index + 1}`,
            storagePath: proofStoragePath,
            status: "ready",
            isPlaceholder: generation.status === "stubbed",
          })),
          aiGeneration: {
            provider: generation.provider,
            status: generation.status,
            generatedImagePaths: generation.generatedImagePaths,
            metadata: generation.metadata,
            completedAt: FieldValue.serverTimestamp(),
          },
          ...(productType === "figurine"
            ? {
                readinessStatus: "concept_ready",
                checkoutEligibility: {
                  eligible: false,
                  reason:
                    "Approve the 2D proof before generating the figurine preview.",
                },
              }
            : {}),
          ...generationReadyUpdate(),
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true },
      );
      await refreshJobCostFromFirestore(jobRef, "proof_generation_completed");

      return {
        jobId: jobRef.id,
        status: "preview_ready",
      };
    } catch (error) {
      await jobRef.set(
        generationFailureUpdate({ error, productType }),
        { merge: true },
      );
      await refreshJobCostFromFirestore(jobRef, "proof_generation_failed");

      throw new HttpsError(
        "internal",
        productType === "figurine"
          ? publicGenerationRecoveryMessage()
          : "Your proof is ready for support review.",
      );
    }
  },
);

export const deleteOwnJob = onCall({}, async (request) => {
  const account = requireSignedInAccount(request);
  const parsed = deleteOwnJobSchema.safeParse(request.data);
  if (!parsed.success) {
    throw new HttpsError("invalid-argument", "jobId is required.");
  }

  const jobRef = db.collection("jobs").doc(parsed.data.jobId);
  const orderRef = db.collection("orders").doc(parsed.data.jobId);
  const result = await db.runTransaction(async (tx) => {
    const [jobSnap, orderSnap] = await Promise.all([
      tx.get(jobRef),
      tx.get(orderRef),
    ]);
    const jobData = jobSnap.data() as Record<string, unknown> | undefined;
    if (!jobSnap.exists || !jobData || jobData.uid !== account.uid) {
      throw new HttpsError("not-found", "Job not found.");
    }

    const orderData = orderSnap.data() as Record<string, unknown> | undefined;
    const blockMessage = customerJobDeletionBlock({ jobData, orderData });
    if (blockMessage) {
      throw new HttpsError("failed-precondition", blockMessage);
    }

    const now = FieldValue.serverTimestamp();
    tx.set(
      jobRef,
      {
        customerDeleted: true,
        customerDeletedAt: now,
        customerDeletedBy: account.uid,
        updatedAt: now,
      },
      { merge: true },
    );

    return { jobId: parsed.data.jobId, deleted: true };
  });

  return result;
});

type StaleGenerationReconciliationResult = {
  reconciled: boolean;
  status: string;
};

async function reconcileStaleGenerationJob(input: {
  jobRef: DocumentReference;
  nowMs: number;
  ownerUid?: string;
}): Promise<StaleGenerationReconciliationResult> {
  return db.runTransaction(async (tx) => {
    const freshSnap = await tx.get(input.jobRef);
    const freshData = freshSnap.data() as Record<string, unknown> | undefined;
    if (!freshSnap.exists || !freshData) {
      if (input.ownerUid) {
        throw new HttpsError("not-found", "Job not found.");
      }
      return { reconciled: false, status: "missing" };
    }
    if (input.ownerUid && freshData.uid !== input.ownerUid) {
      throw new HttpsError("not-found", "Job not found.");
    }
    if (
      !shouldMarkGenerationStale({
        jobData: freshData,
        nowMs: input.nowMs,
        staleAfterMs: defaultGenerationStaleAfterMs,
      })
    ) {
      return {
        reconciled: false,
        status:
          typeof freshData.status === "string" ? freshData.status : "unknown",
      };
    }

    tx.set(
      input.jobRef,
      {
        status: "failed",
        error: {
          message:
            "Generation watchdog moved the job to personal studio review after stale progress.",
          stage: "generation_recovery",
        },
        aiGeneration: {
          status: "failed",
          failedAt: FieldValue.serverTimestamp(),
          failureCode: "generation_stale_timeout",
        },
        generationState: {
          state: "stale",
          stage: "stale_reconciled",
          lastProgressAt: FieldValue.serverTimestamp(),
          completedAt: FieldValue.serverTimestamp(),
          failureCode: "generation_stale_timeout",
          publicMessage: publicGenerationRecoveryMessage(),
        },
        readinessStatus: "personal_studio_review",
        manualCheckoutEligibility: {
          eligible: true,
          reason: "personal_studio_review",
        },
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );

    return { reconciled: true, status: "failed" };
  });
}

export const reconcileStaleGenerationJobs = onSchedule(
  {
    schedule: "every 10 minutes",
    timeZone: "America/Chicago",
  },
  async () => {
    const nowMs = Date.now();
    const candidates = await db
      .collection("jobs")
      .where("status", "==", "generating")
      .where("productType", "==", "figurine")
      .limit(50)
      .get();

    let reconciled = 0;
    await Promise.all(
      candidates.docs.map(async (candidate) => {
        const candidateData = candidate.data() as Record<string, unknown>;
        if (
          !shouldMarkGenerationStale({
            jobData: candidateData,
            nowMs,
            staleAfterMs: defaultGenerationStaleAfterMs,
          })
        ) {
          return;
        }

        const result = await reconcileStaleGenerationJob({
          jobRef: candidate.ref,
          nowMs,
        });

        if (result.reconciled) {
          reconciled += 1;
          console.warn("stale generation reconciled", {
            jobId: candidate.id,
            status: "failed",
            failureCode: "generation_stale_timeout",
          });
        }
      }),
    );

    console.info("stale generation reconciliation completed", {
      checked: candidates.size,
      reconciled,
    });
  },
);

// The deployed scheduler is the global safety net. This owned callable gives
// the customer page the same server-validated recovery path in local emulator
// runs and when a customer revisits a stale job before the next schedule tick.
export const reconcileOwnStaleGenerationJob = onCall({}, async (request) => {
  const account = requireSignedInAccount(request);
  const parsed = reconcileGenerationSchema.safeParse(request.data);
  if (!parsed.success) {
    throw new HttpsError("invalid-argument", "jobId is required.");
  }

  const result = await reconcileStaleGenerationJob({
    jobRef: db.collection("jobs").doc(parsed.data.jobId),
    nowMs: Date.now(),
    ownerUid: account.uid,
  });
  if (result.reconciled) {
    console.warn("customer stale generation reconciled", {
      jobId: parsed.data.jobId,
      status: "failed",
      failureCode: "generation_stale_timeout",
    });
  }
  return { jobId: parsed.data.jobId, ...result };
});

export const approveGeneratedImage = onCall(
  {
    secrets: [appStorageBucket, printFileGeneratorUrl],
    // Poster approval still generates print files in-call and needs the shared
    // print-file budget. Figurine approval is approval-only — the 3D build
    // runs post-payment via onFigurineBuildQueued (plan §4b).
    timeoutSeconds: printFileGenerationTimeoutSeconds,
  },
  async (request) => {
    const account = requireSignedInAccount(request);

    const parsed = approveGeneratedImageSchema.safeParse(request.data);
    if (!parsed.success) {
      throw new HttpsError(
        "invalid-argument",
        "jobId and imagePath are required.",
      );
    }

    const jobRef = db.collection("jobs").doc(parsed.data.jobId);
    const jobSnap = await jobRef.get();
    const jobData = jobSnap.data();

    if (!jobSnap.exists || jobData?.uid !== account.uid) {
      throw new HttpsError("not-found", "Job not found.");
    }
    if (isCustomerDeletedJob(jobData)) {
      throw new HttpsError("not-found", "Job not found.");
    }

    const generatedImages = Array.isArray(jobData.generatedImages)
      ? (jobData.generatedImages as GeneratedImage[])
      : [];
    const canApproveImage = generatedImages.some(
      (image) => image.storagePath === parsed.data.imagePath,
    );

    if (!canApproveImage) {
      throw new HttpsError(
        "permission-denied",
        "The approved proof must belong to this job.",
      );
    }

    const isFigurineJob =
      jobData.productType === "figurine" ||
      (typeof jobData.selectedStyle === "string" &&
        isFigurineStyle(jobData.selectedStyle));

    await jobRef.set(
      {
        status: "approved",
        productType: isFigurineJob
          ? "figurine"
          : (jobData.productType ?? "poster"),
        approvedImagePath: parsed.data.imagePath,
        approvedAt: FieldValue.serverTimestamp(),
        printFileStatus: isFigurineJob ? "not_applicable" : "generating",
        printFileOutputPrefix: isFigurineJob
          ? null
          : `print-files/${account.uid}/${parsed.data.jobId}`,
        printFileError: null,
        // Figurine approval is approval-only: it records the concept choice
        // and unlocks checkout. The 3D asset build runs after payment via
        // onFigurineBuildQueued (plan §4b).
        ...(isFigurineJob
          ? {
              checkoutEligibility: {
                eligible: true,
                reason: "concept_approved",
              },
            }
          : {}),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );

    if (isFigurineJob) {
      return {
        jobId: jobRef.id,
        status: "approved",
        approvedImagePath: parsed.data.imagePath,
        productType: "figurine",
        checkoutEligibility: {
          eligible: true,
          reason: "concept_approved",
        },
      };
    }

    let printFileArtifacts: PrintFileArtifacts;
    try {
      printFileArtifacts = await generatePrintFilesForApprovedJob({
        jobRef,
        jobId: jobRef.id,
        uid: account.uid,
        selectedImagePath: parsed.data.imagePath,
        selectedStyle:
          typeof jobData.selectedStyle === "string"
            ? jobData.selectedStyle
            : "",
      });
    } catch (error) {
      await jobRef.set(
        {
          printFileStatus: "failed",
          printFileError: buildPrintFileError(error),
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true },
      );

      throw new HttpsError(
        "failed-precondition",
        "Proof approved, but 3D preview generation failed. Check the Functions emulator and print-file generator logs.",
      );
    }

    return {
      jobId: jobRef.id,
      status: "approved",
      approvedImagePath: parsed.data.imagePath,
      printFileStatus: "generated",
      printFileArtifacts,
    };
  },
);

type CheckoutMode = "standard" | typeof manualProofFulfillmentMode;
type CheckoutLineItem = {
  quantity: number;
  price?: string;
  price_data?: {
    currency: "usd";
    unit_amount: number;
    product_data: {
      name: string;
      description: string;
    };
  };
};

function checkoutLineItems(input: {
  isFigurine: boolean;
  paintOption: "painted" | "unpainted" | null;
}): {
  lineItems: CheckoutLineItem[];
  priceSnapshot: {
    currency: "usd";
    unitAmount: number;
    stripePriceId: string | null;
  };
  figurinePriceId: string | null;
} {
  if (input.isFigurine) {
    const figurinePriceId =
      input.paintOption === "painted"
        ? (optionalRuntimeValue(stripeFigurinePaintedPriceId.value()) ??
          optionalRuntimeValue(process.env.STRIPE_FIGURINE_PAINTED_PRICE_ID))
        : (optionalRuntimeValue(stripeFigurineUnpaintedPriceId.value()) ??
          optionalRuntimeValue(process.env.STRIPE_FIGURINE_UNPAINTED_PRICE_ID));
    const figurineFallbackAmount =
      input.paintOption === "painted"
        ? figurinePaintedFallbackCents
        : figurineUnpaintedFallbackCents;
    return {
      lineItems: figurinePriceId
        ? [{ quantity: 1, price: figurinePriceId }]
        : [
            {
              quantity: 1,
              price_data: {
                currency: "usd",
                unit_amount: figurineFallbackAmount,
                product_data: {
                  name:
                    input.paintOption === "painted"
                      ? "Custom 3D Printed Figurine (Painted & finished)"
                      : "Custom 3D Printed Figurine (4-color printed, unpainted)",
                  description:
                    input.paintOption === "painted"
                      ? "6-inch hand-painted custom figurine with named base · Free shipping"
                      : "6-inch four-color 3D printed custom figurine with named base · Free shipping",
                },
              },
            },
          ],
      priceSnapshot: {
        currency: "usd",
        unitAmount: figurineFallbackAmount,
        stripePriceId: figurinePriceId ?? null,
      },
      figurinePriceId: figurinePriceId ?? null,
    };
  }

  const posterPriceId =
    optionalRuntimeValue(stripePosterPriceId.value()) ??
    optionalRuntimeValue(process.env.STRIPE_POSTER_PRICE_ID);
  return {
    lineItems: posterPriceId
      ? [{ quantity: 1, price: posterPriceId }]
      : [
          {
            quantity: 1,
            price_data: {
              currency: "usd",
              unit_amount: 6000,
              product_data: {
                name: "Custom 3D Print Poster",
                description: "5in x 7in physical relief poster",
              },
            },
          },
        ],
    priceSnapshot: {
      currency: "usd",
      unitAmount: 6000,
      stripePriceId: posterPriceId ?? null,
    },
    figurinePriceId: null,
  };
}

async function createStripeCheckoutForJob(input: {
  accountUid: string;
  jobId: string;
  jobData: Record<string, unknown>;
  orderRef: DocumentReference;
  existingOrderExists: boolean;
  existingOrderData: Record<string, unknown> | undefined;
  checkoutMode: CheckoutMode;
  approvedImagePath: string | null;
  checkoutSeed: string;
  cancelPath: string;
  paintOption: "painted" | "unpainted" | null;
  manualReviewSnapshot?: Record<string, unknown>;
}): Promise<{ orderId: string; checkoutUrl: string | null }> {
  const isFigurine = input.jobData.productType === "figurine";
  if (
    input.existingOrderData?.status === "paid" ||
    input.existingOrderData?.paymentStatus === "paid"
  ) {
    throw new HttpsError("failed-precondition", "This order is already paid.");
  }

  const previousCheckoutAttempt =
    typeof input.existingOrderData?.checkoutAttempt === "number"
      ? input.existingOrderData.checkoutAttempt
      : 0;
  const startingAfterExpiredCheckout =
    input.existingOrderData?.status === "checkout_expired" ||
    input.existingOrderData?.paymentStatus === "expired";
  const checkoutAttempt =
    input.existingOrderExists && startingAfterExpiredCheckout
      ? previousCheckoutAttempt + 1
      : Math.max(previousCheckoutAttempt, 1);
  const stripe = stripeClient();
  const appUrl =
    optionalRuntimeValue(publicAppUrl.value()) ??
    optionalRuntimeValue(process.env.PUBLIC_APP_URL) ??
    "http://localhost:3000";
  const { lineItems, priceSnapshot: listPriceSnapshot, figurinePriceId } =
    checkoutLineItems({
      isFigurine,
      paintOption: input.paintOption,
    });

  // Sale pricing: read the configured price's real amount, then let the
  // schedule decide whether the Valentine's coupon applies right now.
  const figurinePricing =
    isFigurine && input.paintOption
      ? figurineCheckoutPricing({
          paintOption: input.paintOption,
          listCents: figurinePriceId
            ? ((await stripe.prices.retrieve(figurinePriceId)).unit_amount ??
              listPriceSnapshot.unitAmount)
            : listPriceSnapshot.unitAmount,
          now: new Date(),
        })
      : null;
  const priceSnapshot = figurinePricing
    ? {
        ...listPriceSnapshot,
        unitAmount: figurinePricing.chargedCents,
        listUnitAmount: figurinePricing.chargedCents + figurinePricing.discountCents,
        discountAmount: figurinePricing.discountCents,
        discountCouponId: figurinePricing.couponId,
      }
    : listPriceSnapshot;

  const checkoutIdempotencyKey = [
    input.checkoutMode === manualProofFulfillmentMode
      ? "manual-review-checkout"
      : "checkout",
    input.accountUid,
    input.jobId,
    input.checkoutSeed,
    checkoutAttempt,
    input.paintOption ?? "none",
    figurinePricing?.couponId ?? "list",
  ].join(":");

  const session = await stripe.checkout.sessions.create(
    {
      mode: "payment",
      success_url: `${appUrl}/orders/${input.orderRef.id}?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${appUrl}${input.cancelPath}`,
      shipping_address_collection: {
        allowed_countries: ["US", "CA"],
      },
      ...(isFigurine
        ? {
            shipping_options: [
              {
                shipping_rate_data: {
                  type: "fixed_amount" as const,
                  fixed_amount: { amount: 0, currency: "usd" as const },
                  display_name: "Free shipping",
                },
              },
            ],
          }
        : {}),
      ...(figurinePricing?.couponId
        ? { discounts: [{ coupon: figurinePricing.couponId }] }
        : {}),
      ...(figurinePricing?.deliveryMessage
        ? { custom_text: { submit: { message: figurinePricing.deliveryMessage } } }
        : {}),
      line_items: lineItems,
      metadata: {
        ...(isDevProject ? { firebaseProject: "app-3dprintyou-dev" } : {}),
        uid: input.accountUid,
        jobId: input.jobId,
        orderId: input.orderRef.id,
        paintOption: input.paintOption ?? "",
        fulfillmentMode:
          input.checkoutMode === manualProofFulfillmentMode
            ? manualProofFulfillmentMode
            : "",
      },
    },
    { idempotencyKey: checkoutIdempotencyKey },
  );

  const printFileArtifacts = input.jobData.printFileArtifacts as
    | Partial<PrintFileArtifacts>
    | undefined;
  await input.orderRef.set(
    {
      uid: input.accountUid,
      jobId: input.jobId,
      approvedImagePath: input.approvedImagePath,
      printFileOutputPrefix: input.jobData.printFileOutputPrefix ?? null,
      printFileArtifacts,
      printFileAudit: input.jobData.printFileAudit ?? null,
      printability: input.jobData.printability ?? null,
      status: "checkout_created",
      paymentStatus: "pending",
      fulfillmentStatus:
        input.checkoutMode === manualProofFulfillmentMode
          ? manualProofFulfillmentMode
          : "not_started",
      fulfillmentMode:
        input.checkoutMode === manualProofFulfillmentMode
          ? manualProofFulfillmentMode
          : null,
      manualReview:
        input.checkoutMode === manualProofFulfillmentMode
          ? {
              status: "checkout_created",
              ...input.manualReviewSnapshot,
              createdAt: FieldValue.serverTimestamp(),
            }
          : null,
      stripeCheckoutSessionId: session.id,
      provider: null,
      providerOrderId: null,
      checkoutAttempt,
      checkoutIdempotencyKey,
      paintOption: input.paintOption,
      productType: input.jobData.productType ?? "poster",
      priceSnapshot,
      ...(input.existingOrderExists
        ? {}
        : { createdAt: FieldValue.serverTimestamp() }),
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true },
  );

  if (input.checkoutMode === manualProofFulfillmentMode) {
    await db.collection("jobs").doc(input.jobId).set(
      {
        fulfillmentMode: manualProofFulfillmentMode,
        manualCheckout: {
          status: "checkout_created",
          stripeCheckoutSessionId: session.id,
          updatedAt: FieldValue.serverTimestamp(),
        },
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
  }

  return {
    orderId: input.orderRef.id,
    checkoutUrl: session.url,
  };
}

export const createCheckoutSession = onCall(
  {
    secrets: [
      publicAppUrl,
      stripePosterPriceId,
      stripeFigurinePaintedPriceId,
      stripeFigurineUnpaintedPriceId,
      stripeSecretKey,
    ],
  },
  async (request) => {
    const account = requireSignedInAccount(request);

    const parsed = checkoutSchema.safeParse(request.data);
    if (!parsed.success) {
      throw new HttpsError("invalid-argument", "jobId is required.");
    }

    const jobSnap = await db.collection("jobs").doc(parsed.data.jobId).get();
    const jobData = jobSnap.data();
    if (!jobSnap.exists || jobData?.uid !== account.uid) {
      throw new HttpsError("not-found", "Job not found.");
    }
    if (isCustomerDeletedJob(jobData)) {
      throw new HttpsError("not-found", "Job not found.");
    }

    const isFigurine = jobData.productType === "figurine";
    const paintOption = isFigurine
      ? (parsed.data.paintOption ?? "unpainted")
      : null;
    if (isFigurine) {
      const eligibility = jobData.checkoutEligibility as
        | { eligible?: unknown; reason?: unknown }
        | undefined;
      if (eligibility?.eligible !== true) {
        throw new HttpsError(
          "failed-precondition",
          typeof eligibility?.reason === "string"
            ? eligibility.reason
            : "Figurine checkout is locked until print readiness review is complete.",
        );
      }
    }

    if (jobData.status !== "approved" || !jobData.approvedImagePath) {
      throw new HttpsError(
        "failed-precondition",
        "Approve a generated proof before checkout.",
      );
    }

    const printFileArtifacts = jobData.printFileArtifacts as
      | Partial<PrintFileArtifacts>
      | undefined;
    if (
      !isFigurine &&
      (jobData.printFileStatus !== "generated" ||
        typeof printFileArtifacts?.modelStl !== "string" ||
        typeof printFileArtifacts.previewGlb !== "string")
    ) {
      throw new HttpsError(
        "failed-precondition",
        "3D print file generation must finish before checkout.",
      );
    }

    const orderRef = db.collection("orders").doc(parsed.data.jobId);
    const existingOrder = await orderRef.get();
    const existingOrderData = existingOrder.data();
    if (
      existingOrder.exists &&
      (existingOrderData?.uid !== account.uid ||
        existingOrderData.jobId !== parsed.data.jobId)
    ) {
      throw new HttpsError("already-exists", "A different order uses this id.");
    }

    return createStripeCheckoutForJob({
      accountUid: account.uid,
      jobId: parsed.data.jobId,
      jobData,
      orderRef,
      existingOrderExists: existingOrder.exists,
      existingOrderData,
      checkoutMode: "standard",
      approvedImagePath: String(jobData.approvedImagePath),
      checkoutSeed: String(jobData.approvedImagePath),
      cancelPath: `/jobs/${parsed.data.jobId}?checkout=cancelled`,
      paintOption,
    });
  },
);

export const createFallbackFigurineCheckoutSession = onCall(
  {
    secrets: [
      publicAppUrl,
      stripeFigurinePaintedPriceId,
      stripeFigurineUnpaintedPriceId,
      stripeSecretKey,
    ],
  },
  async (request) => {
    const account = requireSignedInAccount(request);
    const parsed = checkoutSchema.safeParse(request.data);
    if (!parsed.success) {
      throw new HttpsError("invalid-argument", "jobId is required.");
    }

    const jobRef = db.collection("jobs").doc(parsed.data.jobId);
    const jobSnap = await jobRef.get();
    const jobData = jobSnap.data() as Record<string, unknown> | undefined;
    if (!jobSnap.exists || !jobData || jobData.uid !== account.uid) {
      throw new HttpsError("not-found", "Job not found.");
    }
    if (isCustomerDeletedJob(jobData)) {
      throw new HttpsError("not-found", "Job not found.");
    }

    const fallbackEligibility = fallbackFigurineCheckoutEligibility({
      jobId: parsed.data.jobId,
      uid: account.uid,
      jobData,
    });
    if (!fallbackEligibility.eligible) {
      throw new HttpsError(
        "failed-precondition",
        publicGenerationRecoveryMessage(),
      );
    }

    const workflowConfig = await readFigurineWorkflowConfig(db);
    const styleId =
      typeof jobData.selectedStyle === "string" ? jobData.selectedStyle : "";
    const workflowStyle = resolveVisibleWorkflowStyle(workflowConfig, styleId);
    if (!workflowStyle || workflowStyle.productType !== "figurine") {
      throw new HttpsError(
        "failed-precondition",
        "Studio review checkout is available for public figurine styles.",
      );
    }

    const orderRef = db.collection("orders").doc(parsed.data.jobId);
    const existingOrder = await orderRef.get();
    const existingOrderData = existingOrder.data() as
      | Record<string, unknown>
      | undefined;
    if (
      existingOrder.exists &&
      (existingOrderData?.uid !== account.uid ||
        existingOrderData.jobId !== parsed.data.jobId)
    ) {
      throw new HttpsError("already-exists", "A different order uses this id.");
    }

    const baseConfig = jobData.baseConfig as
      | { sign?: { text?: unknown } | null }
      | undefined;
    const signText =
      typeof baseConfig?.sign?.text === "string"
        ? baseConfig.sign.text.trim()
        : "";
    const generationState = jobData.generationState as
      | { failureCode?: unknown; stage?: unknown; state?: unknown }
      | undefined;
    const failureCode =
      typeof generationState?.failureCode === "string"
        ? generationState.failureCode
        : "generation_incomplete";
    const paintOption = parsed.data.paintOption ?? "unpainted";

    return createStripeCheckoutForJob({
      accountUid: account.uid,
      jobId: parsed.data.jobId,
      jobData,
      orderRef,
      existingOrderExists: existingOrder.exists,
      existingOrderData,
      checkoutMode: manualProofFulfillmentMode,
      approvedImagePath: null,
      checkoutSeed: failureCode,
      cancelPath: `/jobs/${parsed.data.jobId}/manual-checkout?checkout=cancelled`,
      paintOption,
      manualReviewSnapshot: {
        sourceImagePath: jobData.sourceImagePath,
        selectedStyle: workflowStyle.id,
        selectedStyleLabel: workflowStyle.label,
        signText,
        paintOption,
        failureCode,
        generationState:
          typeof generationState?.state === "string"
            ? generationState.state
            : null,
        generationStage:
          typeof generationState?.stage === "string"
            ? generationState.stage
            : null,
      },
    });
  },
);

export const stripeWebhook = onRequest(
  {
    secrets: [stripeWebhookSecret],
  },
  async (request, response) => {
    if (request.method !== "POST") {
      response.status(405).send("Method not allowed");
      return;
    }

    const signature = request.header("stripe-signature");
    if (!signature) {
      response.status(400).send("Missing Stripe signature");
      return;
    }

    let event: ReturnType<typeof Stripe.webhooks.constructEvent>;

    try {
      event = Stripe.webhooks.constructEvent(
        request.rawBody,
        signature,
        stripeWebhookSecret.value(),
      );
    } catch (error) {
      response
        .status(400)
        .send(`Webhook signature verification failed: ${String(error)}`);
      return;
    }

    if (isDevProject && (event.livemode ||
      (event.data.object as CheckoutSessionWebhookObject).metadata?.firebaseProject !== "app-3dprintyou-dev")) {
      response.json({ ignored: true });
      return;
    }

    if (event.type === "checkout.session.completed") {
      const session = event.data.object as CheckoutSessionWebhookObject;
      const orderId = session.metadata?.orderId;
      const jobId = session.metadata?.jobId ?? orderId;

      if (orderId) {
        const customerFields = customerFieldsFromSession(
          session as Record<string, unknown>,
        );
        const orderRef = db.collection("orders").doc(orderId);
        const orderSnap = await orderRef.get();
        const orderData = (orderSnap.data() ?? {}) as Record<string, unknown>;
        const manualProofOrder =
          hasManualProofFulfillmentMode({ orderData }) ||
          session.metadata?.fulfillmentMode === manualProofFulfillmentMode;
        const firstManualProofPayment =
          manualProofOrder &&
          orderData.status !== "paid" &&
          orderData.paymentStatus !== "paid";
        const paidAt = FieldValue.serverTimestamp();
        const batch = db.batch();
        batch.set(
          orderRef,
          {
            status: "paid",
            paymentStatus: "paid",
            fulfillmentStatus: manualProofOrder
              ? manualProofFulfillmentMode
              : "not_started",
            stripePaymentIntentId:
              typeof session.payment_intent === "string"
                ? session.payment_intent
                : null,
            customerName: customerFields.customerName,
            customerEmail: customerFields.customerEmail,
            shippingAddress: customerFields.shippingAddress,
            fulfillment: {
              stage: "paid",
              productionSubState: manualProofOrder
                ? manualProofFulfillmentMode
                : null,
              acceptedAt: null,
              acceptedBy: null,
              rejection: null,
              tracking: null,
              refund: null,
              history: FieldValue.arrayUnion({
                stage: "paid",
                at: Timestamp.now(),
                by: "stripe_webhook",
              }),
            },
            updatedAt: paidAt,
          },
          { merge: true },
        );
        if (jobId) {
          const jobRef = db.collection("jobs").doc(jobId);
          // One read decides the figurine build stamp. Stripe redelivers
          // webhooks; stamping over an existing figurineBuild record would
          // reset a running/finished build to queued and double-build, so the
          // stamp applies only when no record exists yet. No provider calls
          // happen here — the webhook stays fast and the build runs
          // out-of-band via onFigurineBuildQueued.
          const jobSnap = await jobRef.get();
          const queueFigurineBuild = shouldQueueFigurineBuildOnPayment(
            jobSnap.data(),
            manualProofOrder
              ? { ...orderData, fulfillmentMode: manualProofFulfillmentMode }
              : orderData,
          );
          batch.set(
            jobRef,
            {
              pipelineStage: "paid",
              pipelineUpdatedAt: paidAt,
              ...(manualProofOrder
                ? {
                    fulfillmentMode: manualProofFulfillmentMode,
                    manualCheckout: {
                      status: "paid",
                      paidAt,
                      updatedAt: paidAt,
                    },
                    ...(firstManualProofPayment
                      ? {
                          supportSummary: {
                            status: "open",
                            noteCount: FieldValue.increment(1),
                            lastNoteAt: paidAt,
                            lastNoteByUid: "system:stripe_webhook",
                            lastNoteByEmail: null,
                            lastNotePreview:
                              "Manual studio review requested after checkout.",
                            updatedAt: paidAt,
                          },
                        }
                      : {}),
                  }
                : {}),
              ...(queueFigurineBuild
                ? {
                    figurineBuild: {
                      status: "queued",
                      queuedAt: paidAt,
                      attempts: 0,
                    },
                  }
                : {}),
              updatedAt: paidAt,
            },
            { merge: true },
          );
          if (firstManualProofPayment) {
            batch.set(jobRef.collection("supportNotes").doc(), {
              body: "Manual studio review requested after checkout.",
              statusChange: "open",
              createdAt: paidAt,
              createdByUid: "system:stripe_webhook",
              createdByEmail: null,
            });
          }
        }
        await batch.commit();
      }
    }

    if (event.type === "checkout.session.expired") {
      const session = event.data.object as CheckoutSessionWebhookObject;
      const orderId = session.metadata?.orderId;

      if (orderId) {
        await db.collection("orders").doc(orderId).set(
          {
            status: "checkout_expired",
            paymentStatus: "expired",
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true },
        );
      }
    }

    response.json({ received: true });
  },
);

const figurineBaseIds = ["figurine-square-v1"] as const;
const figurineSignNameMaxCharacters = 12;
const figurineSignNamePattern = /^[A-Za-z0-9][A-Za-z0-9 .'-]*$/;

const updateFigurineBaseConfigSchema = z.object({
  jobId: jobIdSchema,
  baseShape: z.enum(["square"]).default("square"),
  baseId: z.enum(figurineBaseIds).default("figurine-square-v1"),
  signEnabled: z.boolean(),
  signText: z.string().max(64).optional(),
});

const figurineNamedBaseResponseSchema = z.object({
  job_id: z.string().min(1),
  status: z.string().min(1),
  base_id: z.string().min(1),
  normalized_name: z.string().min(1),
  artifact_paths: z.record(z.string(), z.string()),
  lettering: z.record(z.string(), z.unknown()),
  composed: z.record(z.string(), z.unknown()),
  warnings: z.array(z.string()).default([]),
});

const generateFigurineAssemblySchema = z.object({
  jobId: jobIdSchema,
});

const figurineAssemblyResponseSchema = z.object({
  job_id: z.string().min(1),
  status: z.string().min(1),
  assembly_id: z.string().min(1),
  base_id: z.string().min(1),
  source_preview_glb: z.string().min(1),
  named_base_revision: z.string().min(1),
  artifact_paths: z.record(z.string(), z.string()),
  metrics: z.record(z.string(), z.unknown()),
  warnings: z.array(z.string()).default([]),
});

function normalizeFigurineSignText(raw: string): string {
  const collapsed = raw.trim().replace(/\s+/g, " ");
  if (!collapsed) {
    throw new HttpsError(
      "invalid-argument",
      "Sign name is required when the sign is enabled.",
    );
  }
  if (collapsed.length > figurineSignNameMaxCharacters) {
    throw new HttpsError(
      "invalid-argument",
      `Sign name must be ${figurineSignNameMaxCharacters} characters or fewer.`,
    );
  }
  if (!figurineSignNamePattern.test(collapsed)) {
    throw new HttpsError(
      "invalid-argument",
      "Sign name may only use letters, numbers, spaces, hyphens, " +
        "apostrophes, and periods, and must start with a letter or number.",
    );
  }
  return collapsed;
}

async function generateFigurineNamedBaseForJob(input: {
  jobRef: DocumentReference;
  jobId: string;
  uid: string;
  baseId: string;
  signText: string;
}): Promise<{
  outputPrefix: string;
  normalizedName: string;
  artifacts: Record<string, string>;
  lettering: Record<string, unknown>;
  composed: Record<string, unknown>;
}> {
  const serviceUrl = resolveRequiredEnv("PRINT_FILE_GENERATOR_URL").replace(
    /\/$/,
    "",
  );
  const bucketName = resolveRequiredEnv("APP_STORAGE_BUCKET");
  const generationId = `${Date.now()}-${randomUUID().slice(0, 8)}`;
  const outputPrefix =
    `print-files/${input.uid}/${input.jobId}/figurine/named-base/` +
    `${input.baseId}/${generationId}`;

  console.info("figurine named-base generation started", {
    jobId: input.jobId,
    baseId: input.baseId,
    outputPrefix,
  });

  const response = await fetch(`${serviceUrl}/v1/figurine/named-base`, {
    method: "POST",
    headers: await printFileGeneratorHeaders(serviceUrl),
    signal: AbortSignal.timeout(printFileGeneratorFetchTimeoutMs),
    body: JSON.stringify({
      job_id: input.jobId,
      customer_name: input.signText,
      base_id: input.baseId,
      output_prefix: storagePathToGcsUri(bucketName, outputPrefix),
    }),
  });

  if (response.status === 422 || response.status === 400) {
    const detail = (await response.text()).slice(0, 300);
    throw new HttpsError(
      "invalid-argument",
      `The sign name could not be generated: ${detail}`,
    );
  }
  if (!response.ok) {
    throw new Error(
      `Named-base generator failed with HTTP ${response.status}: ${(await response.text()).slice(0, 1000)}`,
    );
  }

  const parsed = figurineNamedBaseResponseSchema.safeParse(
    await response.json(),
  );
  if (!parsed.success) {
    throw new Error("Named-base generator returned an invalid response.");
  }

  const artifacts: Record<string, string> = {};
  for (const [key, gcsUri] of Object.entries(parsed.data.artifact_paths)) {
    artifacts[key] = gcsUriToStoragePath(bucketName, gcsUri);
  }

  // Firestore rejects arrays nested directly inside arrays, so reshape the
  // generator's boundsMm ([[min...],[max...]]) into a map before persisting.
  const composedRaw = parsed.data.composed;
  const boundsMm = Array.isArray(composedRaw.boundsMm)
    ? { min: composedRaw.boundsMm[0] ?? null, max: composedRaw.boundsMm[1] ?? null }
    : null;
  const composedForFirestore: Record<string, unknown> = {
    ...composedRaw,
    boundsMm,
  };

  await input.jobRef.set(
    {
      figurineNamedBase: {
        status: "generated",
        baseId: parsed.data.base_id,
        normalizedName: parsed.data.normalized_name,
        outputPrefix,
        artifacts,
        lettering: parsed.data.lettering,
        composed: composedForFirestore,
        warnings: parsed.data.warnings,
        generatedAt: FieldValue.serverTimestamp(),
      },
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true },
  );

  try {
    const localMirror = await mirrorStoragePathsToLocalTmp({
      bucketName,
      storagePaths: Object.values(artifacts),
    });
    await input.jobRef.set(
      {
        figurineNamedBase: { localMirror },
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
  } catch (error) {
    await input.jobRef.set(
      {
        figurineNamedBase: { localMirror: buildLocalMirrorError(error) },
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
    console.warn("figurine named-base local mirror failed", {
      jobId: input.jobId,
      error: error instanceof Error ? error.message : String(error),
    });
  }

  return {
    outputPrefix,
    normalizedName: parsed.data.normalized_name,
    artifacts,
    lettering: parsed.data.lettering,
    composed: parsed.data.composed,
  };
}

function requireAdminSupport(request: {
  auth?: CallableAuth;
}): { uid: string; email: string | null } {
  return requireAdminRole(request);
}

function consoleRoles(request: {
  auth?: CallableAuth;
}): { principal: { uid: string; email: string | null }; role: string | null; isAdmin: boolean; isOperator: boolean; isUser: boolean } {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Sign in first.");
  }
  return rolesFromAuth(request.auth);
}

function requireOperator(request: {
  auth?: CallableAuth;
}): { uid: string; email: string | null } {
  return requireOperatorRole(request);
}

function buildAdminSupportFilters(
  data: z.infer<typeof listAdminSupportJobsSchema>,
): AdminSupportFilters {
  return {
    ...(data.productType ? { productType: data.productType } : {}),
    ...(data.jobStatus ? { jobStatus: data.jobStatus } : {}),
    ...(data.supportStatus ? { supportStatus: data.supportStatus } : {}),
    ...(data.issueType ? { issueType: data.issueType } : {}),
    ...(data.pipelineStage ? { pipelineStage: data.pipelineStage } : {}),
    ...(data.selectedStyle ? { selectedStyle: data.selectedStyle } : {}),
  };
}

// Customer name/email searches join the order per job, so bound how many
// recent jobs a single search scans. Matches the ceiling the filtered-list
// path already uses.
const ADMIN_SUPPORT_SEARCH_SCAN_LIMIT = 250;

function compareAdminSupportByUpdatedAtDesc(
  a: AdminSupportJobSummary,
  b: AdminSupportJobSummary,
): number {
  const aTime = a.updatedAt ? Date.parse(a.updatedAt) : 0;
  const bTime = b.updatedAt ? Date.parse(b.updatedAt) : 0;
  return (Number.isNaN(bTime) ? 0 : bTime) - (Number.isNaN(aTime) ? 0 : aTime);
}

function applyPrimaryAdminSupportFilter(
  query: Query,
  filters: AdminSupportFilters,
): Query {
  if (filters.productType) {
    return query.where("productType", "==", filters.productType);
  }
  if (filters.jobStatus) {
    return query.where("status", "==", filters.jobStatus);
  }
  if (filters.supportStatus && filters.supportStatus !== "open") {
    return query.where("supportSummary.status", "==", filters.supportStatus);
  }
  return query;
}

function isFirestoreMissingIndexError(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const candidate = error as {
    code?: unknown;
    details?: unknown;
    message?: unknown;
  };
  const code = candidate.code;
  const text = [candidate.details, candidate.message]
    .filter((value): value is string => typeof value === "string")
    .join(" ")
    .toLowerCase();
  return (
    (code === 9 || code === "9" || code === "failed-precondition") &&
    text.includes("requires an index")
  );
}

function rethrowAdminSupportListError(error: unknown): never {
  if (error instanceof HttpsError) {
    throw error;
  }
  if (isFirestoreMissingIndexError(error)) {
    throw new HttpsError(
      "failed-precondition",
      "Admin support job filters need a Firestore index. Deploy the repo's Firestore indexes to the dev project, then retry after the index finishes building.",
    );
  }
  throw error;
}

function orderHasPaymentIssue(orderData: Record<string, unknown> | undefined) {
  if (!orderData) {
    return false;
  }
  return (
    orderData.status === "checkout_expired" ||
    orderData.paymentStatus === "expired" ||
    orderData.paymentStatus === "failed" ||
    orderData.status === "payment_failed"
  );
}

function addPaymentIssue<T extends AdminSupportJobSummary>(
  summary: T,
  orderData: Record<string, unknown> | undefined,
): T {
  if (
    orderHasPaymentIssue(orderData) &&
    !summary.issueTypes.includes("payment")
  ) {
    return {
      ...summary,
      issueTypes: [...summary.issueTypes, "payment"],
    } as T;
  }

  return summary;
}

async function adminSupportSummaryForJobDoc(input: {
  jobId: string;
  jobData: Record<string, unknown>;
}): Promise<AdminSupportJobSummary> {
  const orderSnap = await db.collection("orders").doc(input.jobId).get();
  const orderData = orderSnap.data() as Record<string, unknown> | undefined;
  return addPaymentIssue(
    sanitizeAdminSupportJobSummary({
      jobId: input.jobId,
      jobData: input.jobData,
      orderData: orderData ?? null,
    }),
    orderData,
  );
}

async function adminSupportDetailForJob(input: {
  jobId: string;
  jobData: Record<string, unknown>;
}) {
  const jobRef = db.collection("jobs").doc(input.jobId);
  const [orderSnap, printFileAuditSnap, supportNotesSnap] = await Promise.all([
    db.collection("orders").doc(input.jobId).get(),
    jobRef.collection("audit").doc("printFileGeneration").get(),
    jobRef
      .collection("supportNotes")
      .orderBy("createdAt", "desc")
      .limit(25)
      .get(),
  ]);
  const orderData = orderSnap.data() as Record<string, unknown> | undefined;
  const detail = sanitizeAdminSupportJobDetail({
    jobId: input.jobId,
    jobData: input.jobData,
    orderData,
    printFileAuditData:
      (printFileAuditSnap.data() as Record<string, unknown> | undefined) ??
      null,
    supportNotes: supportNotesSnap.docs.map((noteSnap) => ({
      id: noteSnap.id,
      data: noteSnap.data() as Record<string, unknown>,
    })),
  });

  const ghlContactUrl = await ghlContactLinkForUid(input.jobData.uid);
  return { ...addPaymentIssue(detail, orderData), ghlContactUrl };
}

export const listAdminSupportJobs = onCall(
  async (request) => {
    try {
      requireAdminSupport(request);
      const parsed = listAdminSupportJobsSchema.safeParse(request.data ?? {});
      if (!parsed.success) {
        throw new HttpsError(
          "invalid-argument",
          "Support job filters are invalid.",
        );
      }

      const filters = buildAdminSupportFilters(parsed.data);
      const search = parsed.data.search?.trim();
      if (search) {
        const snapshots = new Map<string, Record<string, unknown>>();

        // Exact job-id and uid lookups find matches of any age, even when the
        // job is older than the recent-scan window below.
        const directJob = await db.collection("jobs").doc(search).get();
        if (directJob.exists) {
          snapshots.set(
            directJob.id,
            directJob.data() as Record<string, unknown>,
          );
        }

        const uidMatches = await db
          .collection("jobs")
          .where("uid", "==", search)
          .limit(parsed.data.pageSize)
          .get();
        for (const jobSnap of uidMatches.docs) {
          snapshots.set(jobSnap.id, jobSnap.data() as Record<string, unknown>);
        }

        // Customer name/email live on the order, which Firestore can't
        // substring-search, so scan recent jobs and match in memory after the
        // per-job order join in adminSupportSummaryForJobDoc.
        const recentScan = await db
          .collection("jobs")
          .orderBy("updatedAt", "desc")
          .limit(ADMIN_SUPPORT_SEARCH_SCAN_LIMIT)
          .get();
        for (const jobSnap of recentScan.docs) {
          snapshots.set(jobSnap.id, jobSnap.data() as Record<string, unknown>);
        }

        const summaries = await Promise.all(
          Array.from(snapshots.entries()).map(([jobId, jobData]) =>
            adminSupportSummaryForJobDoc({ jobId, jobData }),
          ),
        );
        return {
          items: summaries
            .filter((summary) => matchesAdminSupportSearch(summary, search))
            .filter((summary) => jobMatchesAdminSupportFilters(summary, filters))
            .sort(compareAdminSupportByUpdatedAtDesc)
            .slice(0, parsed.data.pageSize),
          nextCursor: null,
        };
      }

      const scanLimit =
        Object.keys(filters).length > 0
          ? Math.min(parsed.data.pageSize * 5, 250)
          : parsed.data.pageSize;
      let query = applyPrimaryAdminSupportFilter(
        db.collection("jobs").orderBy("updatedAt", "desc"),
        filters,
      );
      if (parsed.data.cursor) {
        const cursorSnap = await db
          .collection("jobs")
          .doc(parsed.data.cursor)
          .get();
        if (cursorSnap.exists) {
          query = query.startAfter(cursorSnap);
        }
      }

      let jobsSnap: QuerySnapshot;
      try {
        jobsSnap = await query.limit(scanLimit).get();
      } catch (error) {
        if (!isFirestoreMissingIndexError(error)) {
          throw error;
        }
        console.warn(
          "admin support indexed query missing index; falling back to recent scan",
          { filters },
        );
        let fallbackQuery = db.collection("jobs").orderBy("updatedAt", "desc");
        if (parsed.data.cursor) {
          const cursorSnap = await db
            .collection("jobs")
            .doc(parsed.data.cursor)
            .get();
          if (cursorSnap.exists) {
            fallbackQuery = fallbackQuery.startAfter(cursorSnap);
          }
        }
        jobsSnap = await fallbackQuery.limit(scanLimit).get();
      }
      const summaries = await Promise.all(
        jobsSnap.docs.map((jobSnap) =>
          adminSupportSummaryForJobDoc({
            jobId: jobSnap.id,
            jobData: jobSnap.data() as Record<string, unknown>,
          }),
        ),
      );
      const filteredSummaries = summaries
        .filter((summary) => jobMatchesAdminSupportFilters(summary, filters))
        .slice(0, parsed.data.pageSize);

      return {
        items: filteredSummaries,
        nextCursor:
          jobsSnap.docs.length === scanLimit
            ? jobsSnap.docs[jobsSnap.docs.length - 1]?.id ?? null
            : null,
      };
    } catch (error) {
      rethrowAdminSupportListError(error);
    }
  },
);

async function buildAdminJobAssetLinks(input: {
  jobId: string;
  jobData: Record<string, unknown>;
  orderData: Record<string, unknown> | null;
}): Promise<Array<{ label: string; category: string; ext: string; url: string }>> {
  const assets = collectAdminJobAssets(input);
  if (assets.length === 0) {
    return [];
  }
  const bucketName = resolveRequiredEnv("APP_STORAGE_BUCKET");
  const assetUrls = await operatorAssetUrls({
    bucketName,
    storagePaths: assets.map((asset) => asset.storagePath),
  });
  return assets
    .map((asset) => {
      const url = assetUrls[asset.storagePath];
      return url
        ? { label: asset.label, category: asset.category, ext: asset.ext, url }
        : null;
    })
    .filter(
      (asset): asset is { label: string; category: string; ext: string; url: string } =>
        asset !== null,
    );
}

export const getAdminSupportJob = onCall(
  { secrets: [appStorageBucket] },
  async (request) => {
    requireAdminSupport(request);
    const parsed = getAdminSupportJobSchema.safeParse(request.data);
    if (!parsed.success) {
      throw new HttpsError("invalid-argument", "jobId is required.");
    }

    const [jobSnap, orderSnap] = await Promise.all([
      db.collection("jobs").doc(parsed.data.jobId).get(),
      db.collection("orders").doc(parsed.data.jobId).get(),
    ]);
    const jobData = jobSnap.data() as Record<string, unknown> | undefined;
    if (!jobSnap.exists || !jobData) {
      throw new HttpsError("not-found", "Job not found.");
    }
    const orderData =
      (orderSnap.data() as Record<string, unknown> | undefined) ?? null;

    const [detail, assets] = await Promise.all([
      adminSupportDetailForJob({ jobId: parsed.data.jobId, jobData }),
      buildAdminJobAssetLinks({ jobId: parsed.data.jobId, jobData, orderData }),
    ]);

    return { job: { ...detail, assets } };
  },
);

export const getAdminJobPreview = onCall(
  {
    secrets: [appStorageBucket],
  },
  async (request) => {
    requireOperator(request);
    const parsed = getAdminJobPreviewSchema.safeParse(request.data);
    if (!parsed.success) {
      throw new HttpsError("invalid-argument", "jobId is required.");
    }

    const jobSnap = await db.collection("jobs").doc(parsed.data.jobId).get();
    const jobData = jobSnap.data() as Record<string, unknown> | undefined;
    if (!jobSnap.exists || !jobData) {
      throw new HttpsError("not-found", "Job not found.");
    }

    const job = sanitizeOperatorJobDocument(jobData);
    const bucketName = resolveRequiredEnv("APP_STORAGE_BUCKET");
    const assetUrls = await operatorAssetUrls({
      bucketName,
      storagePaths: Array.from(new Set(collectStoragePaths(job))),
    });

    return {
      jobId: parsed.data.jobId,
      job,
      assetUrls,
    };
  },
);

export const getManufacturingReview = onCall({secrets:[appStorageBucket]}, async request => {
  requireOperator(request);
  const parsed = operatorJobIdSchema.safeParse(request.data);
  if (!parsed.success) throw new HttpsError("invalid-argument", "jobId is required.");
  await ensureManufacturingReview(parsed.data.jobId);
  return manufacturingReviewList(parsed.data.jobId, paths => operatorAssetUrls({bucketName:resolveRequiredEnv("APP_STORAGE_BUCKET"),storagePaths:paths}));
});

export const addAdminSupportNote = onCall(
  async (request) => {
    const admin = requireAdminSupport(request);
    const parsed = addAdminSupportNoteSchema.safeParse(request.data);
    if (!parsed.success) {
      throw new HttpsError(
        "invalid-argument",
        "jobId and note body are required.",
      );
    }

    const body = normalizeAdminSupportNoteBody(parsed.data.body);
    if (!body) {
      throw new HttpsError("invalid-argument", "Support note cannot be empty.");
    }

    const jobRef = db.collection("jobs").doc(parsed.data.jobId);
    const jobSnap = await jobRef.get();
    const jobData = jobSnap.data() as Record<string, unknown> | undefined;
    if (!jobSnap.exists || !jobData) {
      throw new HttpsError("not-found", "Job not found.");
    }

    const currentSupportSummary = jobData.supportSummary as
      | { status?: unknown }
      | undefined;
    const nextStatus =
      parsed.data.status ??
      normalizeAdminSupportStatus(currentSupportSummary?.status) ??
      "open";
    const noteRef = jobRef.collection("supportNotes").doc();
    const batch = db.batch();
    batch.set(noteRef, {
      body,
      statusChange: parsed.data.status ?? null,
      createdAt: FieldValue.serverTimestamp(),
      createdByUid: admin.uid,
      createdByEmail: admin.email,
    });
    batch.set(
      jobRef,
      {
        supportSummary: {
          status: nextStatus,
          noteCount: FieldValue.increment(1),
          lastNoteAt: FieldValue.serverTimestamp(),
          lastNoteByUid: admin.uid,
          lastNoteByEmail: admin.email,
          lastNotePreview: body.slice(0, 160),
          updatedAt: FieldValue.serverTimestamp(),
        },
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
    await batch.commit();

    const updatedJobSnap = await jobRef.get();
    const updatedJobData = updatedJobSnap.data() as Record<string, unknown>;
    return {
      job: await adminSupportDetailForJob({
        jobId: parsed.data.jobId,
        jobData: updatedJobData,
      }),
    };
  },
);

// Recovers a failed funded figurine build (plan §4b): failed -> queued with
// attempts + 1, which re-fires onFigurineBuildQueued. Support handles
// customer comms at current volume.
export const requeueFigurineBuild = onCall(
  async (request) => {
    const admin = requireAdminSupport(request);
    const parsed = requeueFigurineBuildSchema.safeParse(request.data);
    if (!parsed.success) {
      throw new HttpsError("invalid-argument", "jobId is required.");
    }

    const jobRef = db.collection("jobs").doc(parsed.data.jobId);
    const requeued = await db.runTransaction(async (tx) => {
      const snap = await tx.get(jobRef);
      if (!snap.exists) {
        throw new HttpsError("not-found", "Job not found.");
      }
      const update = requeueFigurineBuildUpdate(snap.data()?.figurineBuild);
      if (!update) {
        return null;
      }
      tx.set(
        jobRef,
        {
          figurineBuild: update,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true },
      );
      return update;
    });

    if (!requeued) {
      throw new HttpsError(
        "failed-precondition",
        "Only a failed figurine build can be re-queued.",
      );
    }

    console.info("figurine build requeued", {
      jobId: parsed.data.jobId,
      by: admin.email ?? admin.uid,
      attempts: requeued.attempts,
    });

    return {
      jobId: parsed.data.jobId,
      figurineBuild: { status: "queued", attempts: requeued.attempts },
    };
  },
);

export const getConsoleRole = onCall(
  {},
  async (request) => {
    const roles = consoleRoles(request);
    return {
      role: roles.role,
      isAdmin: roles.isAdmin,
      isOperator: roles.isOperator,
      isUser: roles.isUser,
    };
  },
);

function encodeOperatorJobsCursor(input: { updatedAtMs: number; jobId: string }): string {
  return Buffer.from(JSON.stringify(input), "utf8").toString("base64url");
}

function decodeOperatorJobsCursor(cursor: string): z.infer<typeof operatorJobsCursorPayloadSchema> {
  try {
    const decoded = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
    const parsed = operatorJobsCursorPayloadSchema.safeParse(decoded);
    if (parsed.success) {
      return parsed.data;
    }
  } catch {
    // Fall through to the stable callable error below.
  }
  throw new HttpsError("invalid-argument", "The operator jobs cursor is invalid.");
}

export const listOperatorJobs = onCall(
  {},
  async (request) => {
    const startedAt = Date.now();
    requireOperator(request);
    const parsed = listOperatorJobsSchema.safeParse(request.data);
    if (!parsed.success) {
      throw new HttpsError("invalid-argument", "A valid tab is required.");
    }

    const stages = operatorTabStages[parsed.data.tab];
    let jobsQuery = db
      .collection("jobs")
      .where("pipelineStage", "in", stages)
      .orderBy("pipelineUpdatedAt", "desc")
      .orderBy(FieldPath.documentId(), "desc")
      .limit(parsed.data.limit + 1);

    if (parsed.data.cursor) {
      const cursor = decodeOperatorJobsCursor(parsed.data.cursor);
      jobsQuery = jobsQuery.startAfter(
        Timestamp.fromMillis(cursor.updatedAtMs),
        cursor.jobId,
      );
    }

    const jobsSnap = await jobsQuery.get();
    const hasMore = jobsSnap.docs.length > parsed.data.limit;
    const pageDocs = jobsSnap.docs.slice(0, parsed.data.limit);
    const orderRefs = pageDocs.map((jobDoc) => db.collection("orders").doc(jobDoc.id));
    const orderSnaps = orderRefs.length > 0 ? await db.getAll(...orderRefs) : [];
    const ordersById = new Map(
      orderSnaps.map((orderSnap) => [
        orderSnap.id,
        (orderSnap.data() ?? {}) as Record<string, unknown>,
      ]),
    );

    const items = pageDocs.map((jobDoc) =>
      sanitizeOperatorJobSummary({
        jobId: jobDoc.id,
        jobData: jobDoc.data() as Record<string, unknown>,
        orderData: ordersById.get(jobDoc.id) ?? {},
      }),
    );
    const lastPageDoc = hasMore ? pageDocs.at(-1) : null;
    const lastPageUpdatedAt = lastPageDoc?.get("pipelineUpdatedAt");
    if (lastPageDoc && !(lastPageUpdatedAt instanceof Timestamp)) {
      throw new HttpsError("internal", "The operator jobs page could not be continued.");
    }
    const nextCursor =
      lastPageDoc && lastPageUpdatedAt
        ? encodeOperatorJobsCursor({
            updatedAtMs: lastPageUpdatedAt.toMillis(),
            jobId: lastPageDoc.id,
          })
        : null;
    console.info("operator jobs listed", {
      tab: parsed.data.tab,
      count: items.length,
      hasMore,
      durationMs: Date.now() - startedAt,
    });
    return { items, nextCursor };
  },
);

const operatorPreviewJobFields = [
  "uid",
  "productType",
  "status",
  "sourceImagePath",
  "selectedStyle",
  "selectedStyleLabel",
  "conceptSource",
  "generatedImages",
  "approvedImagePath",
  "figurinePreview",
  "baseConfig",
  "figurineNamedBase",
  "figurineAssembly",
  "figurinePrintTooling",
  "figurineReview",
  "jobCost",
  "printFileStatus",
  "printFileArtifacts",
  "printability",
  "printFileError",
] as const;

const storagePathPrefixes = ["uploads/", "generated/", "print-files/", "stl/"];

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isFirestoreTimestamp(value: unknown): value is { toDate: () => Date } {
  return isPlainRecord(value) && typeof value.toDate === "function";
}

function callableSafeValue(value: unknown): unknown {
  if (value === undefined) {
    return null;
  }
  if (isFirestoreTimestamp(value)) {
    return value.toDate().toISOString();
  }
  if (Array.isArray(value)) {
    return value.map((item) => callableSafeValue(item));
  }
  if (isPlainRecord(value)) {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, entryValue]) => entryValue !== undefined)
        .map(([key, entryValue]) => [key, callableSafeValue(entryValue)]),
    );
  }
  return value;
}

function sanitizeOperatorJobDocument(
  jobData: Record<string, unknown>,
): Record<string, unknown> {
  const selected = Object.fromEntries(
    operatorPreviewJobFields.map((field) => [field, jobData[field]]),
  );
  return callableSafeValue(selected) as Record<string, unknown>;
}

function isStoragePath(value: string): boolean {
  return storagePathPrefixes.some((prefix) => value.startsWith(prefix));
}

function isLikelyStorageFilePath(value: string): boolean {
  const fileName = value.split("/").pop() ?? "";
  return isStoragePath(value) && fileName.includes(".");
}

function firebaseDownloadUrl(input: {
  bucketName: string;
  storagePath: string;
  token: string;
}): string {
  const emulator = process.env.FUNCTIONS_EMULATOR === "true" ? process.env.STORAGE_EMULATOR_HOST : null;
  const origin = emulator ? (emulator.startsWith("http") ? emulator : `http://${emulator}`) : "https://firebasestorage.googleapis.com";
  return (
    `${origin}/v0/b/${encodeURIComponent(input.bucketName)}` +
    `/o/${encodeURIComponent(input.storagePath)}?alt=media&token=${encodeURIComponent(input.token)}`
  );
}

function metadataDownloadToken(metadata: Record<string, unknown>): string | null {
  const rawToken = metadata.firebaseStorageDownloadTokens;
  if (typeof rawToken !== "string" || rawToken.trim().length === 0) {
    return null;
  }
  return rawToken.split(",")[0]?.trim() || null;
}

async function operatorAssetUrls(input: {
  bucketName: string;
  storagePaths: string[];
}): Promise<Record<string, string>> {
  const entries = await Promise.all(
    input.storagePaths.map(async (storagePath) => {
      // Supplier downloads must use live revision checks, never durable tokens.
      if (storagePath.startsWith("supplier-packages/")) return null;
      const file = getStorage().bucket(input.bucketName).file(storagePath);
      try {
        const [metadata] = await file.getMetadata();
        const customMetadata =
          (metadata.metadata as Record<string, unknown> | undefined) ?? {};
        const existingToken = metadataDownloadToken(customMetadata);
        if (existingToken) {
          return [
            storagePath,
            firebaseDownloadUrl({
              bucketName: input.bucketName,
              storagePath,
              token: existingToken,
            }),
          ] as const;
        }

        const token = randomUUID();
        await file.setMetadata({
          metadata: {
            ...customMetadata,
            firebaseStorageDownloadTokens: token,
          },
        });
        return [
          storagePath,
          firebaseDownloadUrl({
            bucketName: input.bucketName,
            storagePath,
            token,
          }),
        ] as const;
      } catch (error) {
        console.warn("operator storage asset URL failed", {
          storagePath,
          error: error instanceof Error ? error.message : String(error),
        });
        return null;
      }
    }),
  );

  return Object.fromEntries(
    entries.filter(
      (entry): entry is readonly [string, string] => entry !== null,
    ),
  );
}

function collectStoragePaths(value: unknown): string[] {
  if (typeof value === "string") {
    return isLikelyStorageFilePath(value) ? [value] : [];
  }
  if (Array.isArray(value)) {
    return value.flatMap((item) => collectStoragePaths(item));
  }
  if (value && typeof value === "object") {
    return Object.values(value as Record<string, unknown>).flatMap((item) =>
      collectStoragePaths(item),
    );
  }
  return [];
}

async function generateFigurineAssemblyForJob(input: {
  jobRef: DocumentReference;
  jobId: string;
  uid: string;
  jobData: Record<string, unknown>;
}): Promise<Record<string, unknown>> {
  const figurinePreview = input.jobData.figurinePreview as
    | { previewGlb?: unknown; status?: unknown }
    | undefined;
  const baseConfig = input.jobData.baseConfig as
    | { baseId?: unknown }
    | undefined;
  const namedBase = input.jobData.figurineNamedBase as
    | {
        status?: unknown;
        outputPrefix?: unknown;
        artifacts?: Record<string, unknown>;
      }
    | undefined;
  const reviewed = currentBodyInput(input.jobData, await activeFiles(input.jobRef));
  if (!reviewed) throw new HttpsError("failed-precondition", "Approve the current body and review its returned files before assembly.");
  const sourcePreviewGlb = reviewed.body.storagePath;
  const namedBaseStl = namedBase?.artifacts?.stl;
  const baseId = baseConfig?.baseId ?? "figurine-square-v1";

  if (figurinePreview?.status !== "preview_ready" || typeof sourcePreviewGlb !== "string") {
    throw new HttpsError(
      "failed-precondition",
      "Generate the Creative Lab figurine preview before assembly.",
    );
  }
  if (namedBase?.status !== "generated" || typeof namedBaseStl !== "string") {
    throw new HttpsError(
      "failed-precondition",
      "Generate the named base before assembly.",
    );
  }
  if (baseId !== "figurine-square-v1") {
    throw new HttpsError(
      "failed-precondition",
      "Only figurine-square-v1 assembly is enabled for this review path.",
    );
  }

  const serviceUrl = resolveRequiredEnv("PRINT_FILE_GENERATOR_URL").replace(
    /\/$/,
    "",
  );
  const bucketName = resolveRequiredEnv("APP_STORAGE_BUCKET");
  const assemblyId = `${Date.now()}-${randomUUID().slice(0, 8)}`;
  const outputPrefix =
    `print-files/${input.uid}/${input.jobId}/figurine/assembled/${assemblyId}`;
  const namedBaseRevision =
    typeof namedBase.outputPrefix === "string"
      ? namedBase.outputPrefix
      : namedBaseStl;

  await input.jobRef.set(
    {
      figurineAssembly: {
        status: "assembling",
        assemblyId,
        sourcePreviewGlb,
        namedBaseRevision,
        sourceRevision: reviewed.revision,
        startedAt: FieldValue.serverTimestamp(),
      },
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true },
  );

  const response = await fetch(`${serviceUrl}/v1/figurine/assemble`, {
    method: "POST",
    headers: await printFileGeneratorHeaders(serviceUrl),
    signal: AbortSignal.timeout(printFileGeneratorFetchTimeoutMs),
    body: JSON.stringify({
      job_id: input.jobId,
      uid: input.uid,
      source_preview_glb_path: storagePathToGcsUri(bucketName, sourcePreviewGlb),
      named_base_stl_path: storagePathToGcsUri(bucketName, namedBaseStl),
      base_id: baseId,
      named_base_revision: namedBaseRevision,
      output_prefix: storagePathToGcsUri(bucketName, outputPrefix),
      target_body_height_mm: 152.0,
    }),
  });

  if (!response.ok) {
    throw new Error(
      `Figurine assembly failed with HTTP ${response.status}: ${(await response.text()).slice(0, 1000)}`,
    );
  }

  const parsed = figurineAssemblyResponseSchema.safeParse(await response.json());
  if (!parsed.success) {
    throw new Error("Figurine assembly service returned an invalid response.");
  }

  const artifacts: Record<string, string> = {};
  for (const [key, gcsUri] of Object.entries(parsed.data.artifact_paths)) {
    artifacts[key] = gcsUriToStoragePath(bucketName, gcsUri);
  }
  const assembly = {
    status: "assembled",
    assemblyId: parsed.data.assembly_id,
    baseId: parsed.data.base_id,
    sourcePreviewGlb: gcsUriToStoragePath(
      bucketName,
      parsed.data.source_preview_glb,
    ),
    namedBaseRevision: parsed.data.named_base_revision,
    sourceRevision: reviewed.revision,
    outputPrefix,
    artifacts,
    metrics: parsed.data.metrics,
    warnings: parsed.data.warnings,
    completedAt: FieldValue.serverTimestamp(),
  };

  const measured = deliverySchema.safeParse(parsed.data.metrics.supplierDelivery);
  if (!measured.success || !artifacts.supplierGlb) throw new Error("The assembly is missing verified supplier dimensions.");
  // Avoid admitting an assembly made from a review that changed in flight.
  await db.runTransaction(async tx => {
    const current = (await tx.get(input.jobRef)).data();
    const files = await activeFiles(input.jobRef, tx);
    if (!current || currentBodyInput(current, files)?.revision !== reviewed.revision ||
        current.figurineAssembly?.assemblyId !== assemblyId) throw new HttpsError("failed-precondition", "Body, base or review changed during assembly. Rebuild the current revision.");
    tx.update(input.jobRef, { figurineAssembly: firestoreSafeValue(assembly),
      figurineColorPrint: FieldValue.delete(), updatedAt: FieldValue.serverTimestamp() });
  });
  await recordManufacturingArtifacts({jobRef:input.jobRef,uid:input.uid,group:"assembly",taskId:assembly.assemblyId,
    parentRevision:reviewed.revision,files:[{role:"supplier-glb",sourcePath:artifacts.supplierGlb}]});
  // Prior color and tooling outputs are retained as history, but cease to be
  // current files when the source assembly is replaced.
  await db.runTransaction(async tx => {
    const files = await tx.get(input.jobRef.collection("manufacturingArtifacts").where("active", "==", true));
    for (const f of files.docs) if (["color","tooling"].includes(f.get("group"))) tx.update(f.ref,{active:false});
  });
  await input.jobRef.set(
    {
      figurineReview: {
        status: "needs_review",
        decision: null,
        notes: null,
        updatedAt: FieldValue.serverTimestamp(),
      },
      figurinePreview: {
        printReadiness: "needs_review",
      },
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true },
  );
  await refreshJobCostFromFirestore(
    input.jobRef,
    "figurine_assembly_completed",
  );

  try {
    const localMirror = await mirrorStoragePathsToLocalTmp({
      bucketName,
      storagePaths: Object.values(artifacts),
    });
    await input.jobRef.set(
      {
        figurineAssembly: { localMirror },
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
  } catch (error) {
    await input.jobRef.set(
      {
        figurineAssembly: { localMirror: buildLocalMirrorError(error) },
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
  }

  return assembly;
}

async function loadOperatorJobDocs(jobId: string) {
  const jobRef = db.collection("jobs").doc(jobId);
  const orderRef = db.collection("orders").doc(jobId);
  const [jobSnap, orderSnap] = await Promise.all([jobRef.get(), orderRef.get()]);
  const jobData = jobSnap.data() as Record<string, unknown> | undefined;
  if (!jobSnap.exists || !jobData) {
    throw new HttpsError("not-found", "Job not found.");
  }
  return {
    jobRef,
    orderRef,
    jobData,
    orderData: (orderSnap.data() ?? {}) as Record<string, unknown>,
  };
}

async function operatorJobDetailPayload(jobId: string) {
  const { jobData, orderData } = await loadOperatorJobDocs(jobId);
  const detail = sanitizeOperatorJobDetail({ jobId, jobData, orderData });

  const bucketName = resolveRequiredEnv("APP_STORAGE_BUCKET");
  const thumbnailPath =
    (jobData.figurinePreview as { thumbnailPath?: string } | undefined)
      ?.thumbnailPath ??
    (typeof jobData.approvedImagePath === "string"
      ? jobData.approvedImagePath
      : null);
  const isFigurine = jobDataIsFigurine(jobData);
  const manufacturing = isFigurine ? await manufacturingReviewList(jobId, async () => ({})) : null;
  const bundlePath =
    !isFigurine && detail.bundle.status === "ready" ? detail.bundle.storagePath : null;
  const bundleFiles = selectBundleFiles({ jobId, jobData });
  const assetUrls = await operatorAssetUrls({
    bucketName,
    storagePaths: Array.from(
      new Set(
        [thumbnailPath, bundlePath, ...bundleFiles.map((file) => file.storagePath)]
          .filter(
            (storagePath): storagePath is string =>
              typeof storagePath === "string" && storagePath.length > 0,
          ),
      ),
    ),
  });

  const previewUrl = thumbnailPath ? (assetUrls[thumbnailPath] ?? null) : null;
  const bundleUrl = bundlePath ? (assetUrls[bundlePath] ?? null) : null;
  const extraFiles = bundleFiles.map((file) => ({
    name: file.name,
    url: assetUrls[file.storagePath] ?? null,
  }));

  return { job: { ...detail, ...(isFigurine && !manufacturing?.releaseReady ? {bundle:{...detail.bundle,status:"needs_review"}} : {}),
    previewUrl, bundleUrl, files: extraFiles, manufacturing } };
}

export const getOperatorJob = onCall(
  {
    secrets: [appStorageBucket],
  },
  async (request) => {
    requireOperator(request);
    const parsed = operatorJobIdSchema.safeParse(request.data);
    if (!parsed.success) {
      throw new HttpsError("invalid-argument", "jobId is required.");
    }
    return operatorJobDetailPayload(parsed.data.jobId);
  },
);

async function applyFulfillmentTransition(input: {
  jobId: string;
  toStage: string;
  by: { uid: string; email: string | null };
  note?: string;
  extraOrderFields?: Record<string, unknown>;
}) {
  const jobRef = db.collection("jobs").doc(input.jobId);
  const orderRef = db.collection("orders").doc(input.jobId);

  await db.runTransaction(async (tx) => {
    const orderSnap = await tx.get(orderRef);
    const jobSnap = await tx.get(jobRef);
    const orderData = orderSnap.data();
    if (!orderSnap.exists || !orderData) {
      throw new HttpsError("failed-precondition", "This job has no paid order.");
    }
    const currentStage = (orderData.fulfillment as { stage?: unknown } | undefined)
      ?.stage;
    if (!canTransition(currentStage, input.toStage)) {
      throw new HttpsError(
        "failed-precondition",
        `Cannot move this job from "${String(currentStage)}" to "${input.toStage}".`,
      );
    }
    if (input.toStage === "in_production" && jobDataIsFigurine(jobSnap.data())) {
      await checkProductionRelease(tx, input.jobId);
    }
    const now = FieldValue.serverTimestamp();
    const extra = (input.extraOrderFields ?? {}) as Record<string, unknown>;
    const extraFulfillment = (extra.fulfillment ?? {}) as Record<string, unknown>;
    const { fulfillment: _ignored, ...extraTopLevel } = extra;
    const previousFulfillment = (orderData.fulfillment ?? {}) as Record<string, unknown>;
    tx.set(
      orderRef,
      {
        fulfillment: {
          ...previousFulfillment,
          stage: input.toStage,
          ...extraFulfillment,
          history: FieldValue.arrayUnion({
            stage: input.toStage,
            at: Timestamp.now(),
            by: input.by.email ?? input.by.uid,
            ...(input.note ? { note: input.note } : {}),
          }),
        },
        ...extraTopLevel,
        updatedAt: now,
      },
      { merge: true },
    );
    tx.set(
      jobRef,
      { pipelineStage: input.toStage, pipelineUpdatedAt: now, updatedAt: now },
      { merge: true },
    );
  });
}

async function buildPrintBundle(input: { jobId: string }): Promise<void> {
  const orderRef = db.collection("orders").doc(input.jobId);
  try {
    const { jobData, orderData } = await loadOperatorJobDocs(input.jobId);
    const files = selectBundleFiles({ jobId: input.jobId, jobData });
    if (files.length === 0) {
      throw new Error("No print artifacts found for this job.");
    }
    const bucketName = resolveRequiredEnv("APP_STORAGE_BUCKET");
    const bucket = getStorage().bucket(bucketName);
    const uid = typeof jobData.uid === "string" ? jobData.uid : "unknown";
    const bundlePath = `print-files/${uid}/${input.jobId}/operator/print-bundle-${displayJobId(input.jobId).toLowerCase()}.zip`;

    const archive = archiver("zip", { zlib: { level: 6 } });
    const passthrough = new PassThrough();
    const upload = bucket.file(bundlePath).save(passthrough, {
      contentType: "application/zip",
      resumable: false,
    });
    archive.on("error", (archiveError) => {
      passthrough.destroy(archiveError);
    });
    archive.pipe(passthrough);

    archive.append(
      buildJobSheet({ jobId: input.jobId, jobData, orderData }),
      { name: "job-sheet.txt" },
    );
    for (const file of files) {
      const [buffer] = await bucket.file(file.storagePath).download();
      archive.append(buffer, { name: file.name });
    }
    await archive.finalize();
    await upload;

    await orderRef.set(
      {
        printBundle: {
          status: "ready",
          storagePath: bundlePath,
          error: null,
          builtAt: FieldValue.serverTimestamp(),
        },
      },
      { merge: true },
    );
  } catch (error) {
    console.error("buildPrintBundle failed", { jobId: input.jobId, error });
    await orderRef.set(
      {
        printBundle: {
          status: "failed",
          error: String(error).slice(0, 500),
          builtAt: FieldValue.serverTimestamp(),
        },
      },
      { merge: true },
    );
  }
}

export const operatorAcceptJob = onCall(
  {
    secrets: [appStorageBucket],
    timeoutSeconds: 300,
    memory: "1GiB",
  },
  async (request) => {
    const operator = requireOperator(request);
    const parsed = operatorJobIdSchema.safeParse(request.data);
    if (!parsed.success) {
      throw new HttpsError("invalid-argument", "jobId is required.");
    }

    const {jobData: acceptanceJob} = await loadOperatorJobDocs(parsed.data.jobId);
    const figurine = jobDataIsFigurine(acceptanceJob);
    await applyFulfillmentTransition({
      jobId: parsed.data.jobId,
      toStage: "accepted",
      by: operator,
      extraOrderFields: {
        fulfillment: {
          stage: "accepted",
          acceptedAt: FieldValue.serverTimestamp(),
          acceptedBy: { uid: operator.uid, email: operator.email },
        },
        ...(figurine ? {} : {printBundle: { status: "building", error: null }}),
      },
    });

    if (!figurine) await buildPrintBundle({ jobId: parsed.data.jobId });
    return operatorJobDetailPayload(parsed.data.jobId);
  },
);

export const operatorUpdateFulfillment = onCall(
  {
    secrets: [appStorageBucket],
  },
  async (request) => {
    const operator = requireOperator(request);
    const parsed = operatorUpdateFulfillmentSchema.safeParse(request.data);
    if (!parsed.success) {
      throw new HttpsError("invalid-argument", "Invalid fulfillment action.");
    }
    const data = parsed.data;

    if (data.action === "start_production") {
      await applyFulfillmentTransition({
        jobId: data.jobId,
        toStage: "in_production",
        by: operator,
        extraOrderFields: {
          fulfillment: { stage: "in_production", productionSubState: "printing" },
        },
      });
    } else if (data.action === "release_manual_proof") {
      const jobRef = db.collection("jobs").doc(data.jobId);
      const orderRef = db.collection("orders").doc(data.jobId);
      const supportNoteRef = jobRef.collection("supportNotes").doc();
      await db.runTransaction(async (tx) => {
        const [jobSnap, orderSnap] = await Promise.all([
          tx.get(jobRef),
          tx.get(orderRef),
        ]);
        const jobData = jobSnap.data() as Record<string, unknown> | undefined;
        const orderData = orderSnap.data() as Record<string, unknown> | undefined;
        if (!jobSnap.exists || !jobData || !orderSnap.exists || !orderData) {
          throw new HttpsError(
            "failed-precondition",
            "Manual studio review requires a paid job and order.",
          );
        }
        if (!hasManualProofFulfillmentMode({ jobData, orderData })) {
          throw new HttpsError(
            "failed-precondition",
            "This job is already on the standard production path.",
          );
        }
        if (jobData.figurineBuild !== undefined && jobData.figurineBuild !== null) {
          throw new HttpsError(
            "failed-precondition",
            "A figurine build is already queued for this job.",
          );
        }
        const uid = typeof jobData.uid === "string" ? jobData.uid : "";
        const expectedPrefix = `generated/${uid}/${data.jobId}/`;
        if (!data.reviewedConceptPath.startsWith(expectedPrefix)) {
          throw new HttpsError(
            "permission-denied",
            "Reviewed concept must be stored under this job's generated path.",
          );
        }
        const now = FieldValue.serverTimestamp();
        tx.set(
          jobRef,
          {
            status: "approved",
            approvedImagePath: data.reviewedConceptPath,
            conceptSource: "manual_studio_review",
            generatedImages: FieldValue.arrayUnion({
              id: `manual-studio-concept-${Date.now()}`,
              label: "Manual studio concept",
              storagePath: data.reviewedConceptPath,
              status: "ready",
              isPlaceholder: false,
            }),
            checkoutEligibility: {
              eligible: true,
              reason: "manual_studio_review_released",
            },
            manualCheckout: {
              status: "released",
              reviewedConceptPath: data.reviewedConceptPath,
              releasedAt: now,
              releasedByUid: operator.uid,
              releasedByEmail: operator.email,
            },
            figurineBuild: {
              status: "queued",
              queuedAt: now,
              attempts: 0,
            },
            supportSummary: {
              status: "open",
              noteCount: FieldValue.increment(1),
              lastNoteAt: now,
              lastNoteByUid: operator.uid,
              lastNoteByEmail: operator.email,
              lastNotePreview: "Manual studio concept released to build.",
              updatedAt: now,
            },
            updatedAt: now,
          },
          { merge: true },
        );
        const previousFulfillment = (orderData.fulfillment ?? {}) as Record<
          string,
          unknown
        >;
        tx.set(
          orderRef,
          {
            manualReview: {
              status: "released",
              reviewedConceptPath: data.reviewedConceptPath,
              releasedAt: now,
              releasedByUid: operator.uid,
              releasedByEmail: operator.email,
            },
            fulfillment: {
              ...previousFulfillment,
              productionSubState: "manual_proof_released",
              history: FieldValue.arrayUnion({
                stage: "manual_proof_released",
                at: Timestamp.now(),
                by: operator.email ?? operator.uid,
              }),
            },
            updatedAt: now,
          },
          { merge: true },
        );
        tx.set(supportNoteRef, {
          body: "Manual studio concept released to build.",
          statusChange: "open",
          createdAt: now,
          createdByUid: operator.uid,
          createdByEmail: operator.email,
        });
      });
    } else if (data.action === "set_production_substate") {
      const { orderRef, orderData } = await loadOperatorJobDocs(data.jobId);
      const stage = (orderData.fulfillment as { stage?: unknown } | undefined)?.stage;
      if (stage !== "in_production") {
        throw new HttpsError(
          "failed-precondition",
          "Sub-state can only change while the job is in production.",
        );
      }
      // Same-stage substate toggle (no stage-machine invariant at risk); intentionally
      // non-transactional — the frontend disables this control while a request is in flight.
      const previousFulfillment = (orderData.fulfillment ?? {}) as Record<string, unknown>;
      await orderRef.set(
        {
          fulfillment: { ...previousFulfillment, productionSubState: data.subState },
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true },
      );
    } else if (data.action === "reject") {
      await applyFulfillmentTransition({
        jobId: data.jobId,
        toStage: "rejected_by_operator",
        by: operator,
        note: data.reason,
        extraOrderFields: {
          fulfillment: {
            stage: "rejected_by_operator",
            rejection: {
              reason: data.reason,
              at: Timestamp.now(),
              by: operator.email ?? operator.uid,
            },
          },
        },
      });
      // Surface the rejection in the existing admin-support workflow.
      const jobRef = db.collection("jobs").doc(data.jobId);
      const noteRef = jobRef.collection("supportNotes").doc();
      const batch = db.batch();
      batch.set(noteRef, {
        body: `Print service rejected this job: ${data.reason}`,
        statusChange: "open",
        createdAt: FieldValue.serverTimestamp(),
        createdByUid: operator.uid,
        createdByEmail: operator.email,
      });
      batch.set(
        jobRef,
        {
          supportSummary: {
            status: "open",
            noteCount: FieldValue.increment(1),
            lastNoteAt: FieldValue.serverTimestamp(),
            lastNoteByUid: operator.uid,
            lastNoteByEmail: operator.email,
            lastNotePreview: `Print service rejected: ${data.reason}`.slice(0, 160),
            updatedAt: FieldValue.serverTimestamp(),
          },
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true },
      );
      await batch.commit();
    } else {
      await applyFulfillmentTransition({
        jobId: data.jobId,
        toStage: "shipped",
        by: operator,
        extraOrderFields: {
          fulfillment: {
            stage: "shipped",
            tracking: {
              carrier: data.carrier,
              number: data.trackingNumber,
              at: Timestamp.now(),
            },
          },
        },
      });
    }

    return operatorJobDetailPayload(data.jobId);
  },
);

const adminJobIdSchema = z.object({ jobId: z.string().min(1) });

export const adminRefundJob = onCall(
  {
    secrets: [stripeSecretKey],
  },
  async (request) => {
    const admin = requireAdminSupport(request);
    const parsed = adminJobIdSchema.safeParse(request.data);
    if (!parsed.success) {
      throw new HttpsError("invalid-argument", "jobId is required.");
    }

    const { orderData } = await loadOperatorJobDocs(parsed.data.jobId);
    const stage = (orderData.fulfillment as { stage?: unknown } | undefined)?.stage;
    if (!canTransition(stage, "refunded")) {
      throw new HttpsError(
        "failed-precondition",
        "Only paid jobs that are not already refunded can be refunded.",
      );
    }
    const paymentIntentId = orderData.stripePaymentIntentId;
    if (typeof paymentIntentId !== "string" || !paymentIntentId) {
      throw new HttpsError(
        "failed-precondition",
        "No Stripe payment intent is recorded for this order.",
      );
    }

    const stripe = stripeClient();
    const refund = await stripe.refunds.create(
      { payment_intent: paymentIntentId },
      { idempotencyKey: `refund:${parsed.data.jobId}:${paymentIntentId}` },
    );

    await applyFulfillmentTransition({
      jobId: parsed.data.jobId,
      toStage: "refunded",
      by: admin,
      extraOrderFields: {
        fulfillment: {
          stage: "refunded",
          refund: {
            stripeRefundId: refund.id,
            amountCents: refund.amount,
            at: Timestamp.now(),
            by: admin.email ?? admin.uid,
          },
        },
      },
    });
    return { refundId: refund.id };
  },
);

const adminSetFulfillmentSchema = z.object({
  jobId: z.string().min(1),
  action: z.enum(["complete", "requeue", "cancel"]),
});

export const adminSetFulfillment = onCall(
  async (request) => {
    const admin = requireAdminSupport(request);
    const parsed = adminSetFulfillmentSchema.safeParse(request.data);
    if (!parsed.success) {
      throw new HttpsError("invalid-argument", "jobId and action are required.");
    }

    if (parsed.data.action === "complete") {
      await applyFulfillmentTransition({
        jobId: parsed.data.jobId,
        toStage: "completed",
        by: admin,
      });
    } else if (parsed.data.action === "requeue") {
      await applyFulfillmentTransition({
        jobId: parsed.data.jobId,
        toStage: "paid",
        by: admin,
        note: "Re-queued after operator rejection.",
        extraOrderFields: {
          fulfillment: { stage: "paid", rejection: null },
          printBundle: { status: "not_built", storagePath: null, error: null },
        },
      });
    } else {
      // cancel: unpaid jobs only — there is no order/fulfillment doc to transition.
      // Re-read orders/{jobId} inside the transaction (rather than before it) so this
      // races safely against the Stripe webhook's "paid" write instead of against a
      // stale pre-check snapshot.
      const orderRef = db.collection("orders").doc(parsed.data.jobId);
      const jobRef = db.collection("jobs").doc(parsed.data.jobId);
      await db.runTransaction(async (tx) => {
        const orderSnap = await tx.get(orderRef);
        if (
          orderSnap.exists &&
          (orderSnap.data()?.paymentStatus === "paid" ||
            orderSnap.data()?.status === "paid")
        ) {
          throw new HttpsError(
            "failed-precondition",
            "Paid jobs cannot be canceled — refund instead.",
          );
        }
        const now = FieldValue.serverTimestamp();
        tx.set(
          jobRef,
          {
            status: "canceled",
            pipelineStage: "canceled",
            pipelineUpdatedAt: now,
            updatedAt: now,
          },
          { merge: true },
        );
      });
    }
    return { ok: true };
  },
);

export const updateFigurineBaseConfig = onCall(
  {
    secrets: printFileRuntimeSecrets,
    timeoutSeconds: 540,
  },
  async (request) => {
    const account = requireSignedInAccount(request);

    const parsed = updateFigurineBaseConfigSchema.safeParse(request.data);
    if (!parsed.success) {
      throw new HttpsError(
        "invalid-argument",
        "jobId, signEnabled, and a supported base are required.",
      );
    }

    const jobRef = db.collection("jobs").doc(parsed.data.jobId);
    const jobSnap = await jobRef.get();
    const jobData = jobSnap.data();

    if (!jobSnap.exists || jobData?.uid !== account.uid) {
      throw new HttpsError("not-found", "Job not found.");
    }

    const isFigurineJob =
      jobData.productType === "figurine" ||
      (typeof jobData.selectedStyle === "string" &&
        isFigurineStyle(jobData.selectedStyle));
    if (!isFigurineJob) {
      throw new HttpsError(
        "failed-precondition",
        "Base sign configuration is only available for figurine jobs.",
      );
    }

    const signText = parsed.data.signEnabled
      ? normalizeFigurineSignText(parsed.data.signText ?? "")
      : null;

    const baseConfig = {
      shape: parsed.data.baseShape,
      baseId: parsed.data.baseId,
      sign: {
        enabled: parsed.data.signEnabled,
        text: signText,
      },
      updatedAt: FieldValue.serverTimestamp(),
    };

    if (!parsed.data.signEnabled || !signText) {
      await jobRef.set(
        {
          baseConfig,
          figurineNamedBase: FieldValue.delete(),
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true },
      );

      return {
        jobId: parsed.data.jobId,
        status: "saved",
        baseConfig: {
          shape: parsed.data.baseShape,
          baseId: parsed.data.baseId,
          sign: { enabled: false, text: null },
        },
        namedBase: null,
      };
    }

    await jobRef.set(
      {
        baseConfig,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );

    let namedBase: Awaited<ReturnType<typeof generateFigurineNamedBaseForJob>>;
    try {
      namedBase = await generateFigurineNamedBaseForJob({
        jobRef,
        jobId: parsed.data.jobId,
        uid: account.uid,
        baseId: parsed.data.baseId,
        signText,
      });
    } catch (error) {
      if (error instanceof HttpsError) {
        throw error;
      }
      const message = error instanceof Error ? error.message : String(error);
      console.error("figurine named-base generation failed", {
        jobId: parsed.data.jobId,
        error: message,
        stack: error instanceof Error ? error.stack : undefined,
      });
      throw new HttpsError(
        "internal",
        `Base sign generation failed: ${message.slice(0, 200)}`,
      );
    }

    // Funded flow: pre-payment jobs have no built figurine body yet, so base
    // naming records the sign + named base and leaves body/base assembly to
    // the post-payment operator tooling.
    if (!figurinePreviewReadyForAssembly(jobData) || !currentBodyInput({ ...jobData,
        figurineNamedBase:{status:"generated",outputPrefix:namedBase.outputPrefix,artifacts:namedBase.artifacts}}, await activeFiles(jobRef))) {
      return {
        jobId: parsed.data.jobId,
        status: "saved",
        baseConfig: {
          shape: parsed.data.baseShape,
          baseId: parsed.data.baseId,
          sign: { enabled: true, text: namedBase.normalizedName },
        },
        namedBase: {
          baseId: parsed.data.baseId,
          normalizedName: namedBase.normalizedName,
          outputPrefix: namedBase.outputPrefix,
          artifacts: namedBase.artifacts,
          lettering: namedBase.lettering,
        },
        assembly: null,
      };
    }

    let assembly: Record<string, unknown>;
    try {
      assembly = await generateFigurineAssemblyForJob({
        jobRef,
        jobId: parsed.data.jobId,
        uid: account.uid,
        jobData: {
          ...jobData,
          baseConfig,
          figurineNamedBase: {
            status: "generated",
            baseId: parsed.data.baseId,
            outputPrefix: namedBase.outputPrefix,
            artifacts: namedBase.artifacts,
          },
        },
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error("figurine automatic assembly failed", {
        jobId: parsed.data.jobId,
        error: message,
        stack: error instanceof Error ? error.stack : undefined,
      });
      await jobRef.set(
        {
          figurineAssembly: {
            status: "failed",
            error: { message: message.slice(0, 500) },
            failedAt: FieldValue.serverTimestamp(),
          },
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true },
      );
      await refreshJobCostFromFirestore(jobRef, "figurine_assembly_failed");
      if (error instanceof HttpsError) {
        throw error;
      }
      throw new HttpsError(
        "internal",
        `Figurine assembly failed: ${message.slice(0, 200)}`,
      );
    }

    return {
      jobId: parsed.data.jobId,
      status: "assembled",
      baseConfig: {
        shape: parsed.data.baseShape,
        baseId: parsed.data.baseId,
        sign: { enabled: true, text: namedBase.normalizedName },
      },
      namedBase: {
        baseId: parsed.data.baseId,
        normalizedName: namedBase.normalizedName,
        outputPrefix: namedBase.outputPrefix,
        artifacts: namedBase.artifacts,
        lettering: namedBase.lettering,
      },
      assembly,
    };
  },
);

export const generateFigurineAssembly = onCall(
  {
    secrets: printFileRuntimeSecrets,
    timeoutSeconds: 540,
  },
  async (request) => {
    requireOperator(request);

    const parsed = generateFigurineAssemblySchema.safeParse(request.data);
    if (!parsed.success) {
      throw new HttpsError("invalid-argument", "jobId is required.");
    }

    const jobRef = db.collection("jobs").doc(parsed.data.jobId);
    const jobSnap = await jobRef.get();
    const jobData = jobSnap.data() as Record<string, unknown> | undefined;
    if (!jobSnap.exists || !jobData) {
      throw new HttpsError("not-found", "Job not found.");
    }
    if (!jobDataIsFigurine(jobData)) {
      throw new HttpsError(
        "failed-precondition",
        "Figurine assembly is only available for figurine jobs.",
      );
    }

    try {
      const assembly = await generateFigurineAssemblyForJob({
        jobRef,
        jobId: parsed.data.jobId,
        uid: typeof jobData.uid === "string" ? jobData.uid : "unknown",
        jobData,
      });
      return {
        jobId: parsed.data.jobId,
        status: "assembled",
        assembly,
      };
    } catch (error) {
      if (error instanceof HttpsError) {
        throw error;
      }
      const message = error instanceof Error ? error.message : String(error);
      console.error("figurine assembly failed", {
        jobId: parsed.data.jobId,
        error: message,
        stack: error instanceof Error ? error.stack : undefined,
      });
      await jobRef.set(
        {
          figurineAssembly: {
            status: "failed",
            error: { message: message.slice(0, 500) },
            failedAt: FieldValue.serverTimestamp(),
          },
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true },
      );
      await refreshJobCostFromFirestore(jobRef, "figurine_assembly_failed");
      throw new HttpsError(
        "internal",
        `Figurine assembly failed: ${message.slice(0, 200)}`,
      );
    }
  },
);

// Keep the old callable as an explicit failure for stale clients. The production
// route uses reviewed body corrections and the idempotent cartoon conversion.
export const runFigurinePrintTooling = onCall({}, async request => {
  requireOperator(request);
  throw new HttpsError("failed-precondition", "Legacy repair/remesh tooling is retired. Review or upload a corrected body, then build the current 152 mm supplier assembly.");
});
