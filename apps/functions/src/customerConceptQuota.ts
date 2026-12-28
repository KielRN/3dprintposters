import { derivePipelineStage } from "./pipeline.js";

export const MAX_FREE_UNPAID_CONCEPTS_PER_CYCLE = 3;
export const MAX_UNPAID_ATTEMPTS_INCLUDING_FAILURES = 6;

export const FREE_CONCEPT_QUOTA_EXCEEDED_MESSAGE =
  "You've used all 3 free hero previews on this account. Complete an order for one of your heroes to unlock 3 more free previews, or email support@3dprintyou.com if you need help.";

const paidPipelineStages = new Set([
  "paid",
  "accepted",
  "in_production",
  "shipped",
  "completed",
  "rejected_by_operator",
]);

type LooseRecord = Record<string, unknown>;

function asRecord(value: unknown): LooseRecord {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as LooseRecord)
    : {};
}

function timestampToMillis(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (value instanceof Date) {
    return value.getTime();
  }
  if (value && typeof value === "object") {
    const candidate = value as {
      toMillis?: () => number;
      seconds?: unknown;
      _seconds?: unknown;
    };
    if (typeof candidate.toMillis === "function") {
      return candidate.toMillis();
    }
    const seconds =
      typeof candidate.seconds === "number"
        ? candidate.seconds
        : typeof candidate._seconds === "number"
          ? candidate._seconds
          : null;
    if (seconds !== null) {
      return seconds * 1000;
    }
  }
  return null;
}

export function isPaidCustomerJob(jobData: unknown): boolean {
  const job = asRecord(jobData);
  const stage = derivePipelineStage({ job });
  return paidPipelineStages.has(stage);
}

export function isSystemFailedGenerationJob(jobData: unknown): boolean {
  const job = asRecord(jobData);
  const generationState = asRecord(job.generationState);
  return (
    job.status === "failed" ||
    generationState.state === "failed" ||
    generationState.state === "stale"
  );
}

function paidJobTimestampMillis(jobData: unknown): number | null {
  const job = asRecord(jobData);
  // The webhook appends to orders/{jobId}.fulfillment.history. Use only
  // the first payment per order, even after redelivery or an admin requeue.
  if (Array.isArray(job.orderHistory)) {
    for (const entry of job.orderHistory) {
      const event = asRecord(entry);
      if (
        event.stage === "paid" &&
        (event.by === "stripe_webhook" || event.by === "dev_seed_paid_order")
      ) {
        const paidAt = timestampToMillis(event.at);
        if (paidAt !== null) return paidAt;
      }
    }
  }
  // Older manual orders may only have a payment stamp on the job.
  return timestampToMillis(asRecord(job.manualCheckout).paidAt);
}

function createdJobTimestampMillis(jobData: unknown): number | null {
  const job = asRecord(jobData);
  return timestampToMillis(job.createdAt) ?? timestampToMillis(job.updatedAt);
}

export type CustomerConceptQuotaEvaluation = {
  allowed: boolean;
  exempt: boolean;
  unpaidConceptsUsed: number;
  unpaidAttemptsUsed: number;
  maxFreeUnpaidConcepts: number;
  paidJobsCount: number;
  message: string | null;
};

/**
 * Evaluates whether an account can start a new pre-checkout concept generation.
 *
 * Rules:
 * - Admin and operator accounts are exempt (unlimited testing).
 * - Regular customer accounts get 3 free unpaid concept generations
 *   (including soft-deleted `customerDeleted` jobs so deleting from "Your heroes"
 *   cannot bypass the cap).
 * - Completing a paid order resets the customer's 3-free-preview cycle for jobs
 *   created after that order's payment timestamp.
 * - Transient system/provider failures do not burn one of the 3 concept slots,
 *   up to a hard ceiling of 6 total unpaid attempts in the current cycle.
 */
export function evaluateCustomerConceptQuota(input: {
  existingJobs: unknown[];
  isAdminOrOperator?: boolean;
  maxFreeUnpaidConcepts?: number;
  maxUnpaidAttemptsIncludingFailures?: number;
}): CustomerConceptQuotaEvaluation {
  const maxFreeUnpaidConcepts =
    input.maxFreeUnpaidConcepts ?? MAX_FREE_UNPAID_CONCEPTS_PER_CYCLE;
  const maxAttempts =
    input.maxUnpaidAttemptsIncludingFailures ??
    MAX_UNPAID_ATTEMPTS_INCLUDING_FAILURES;

  if (input.isAdminOrOperator) {
    return {
      allowed: true,
      exempt: true,
      unpaidConceptsUsed: 0,
      unpaidAttemptsUsed: 0,
      maxFreeUnpaidConcepts,
      paidJobsCount: 0,
      message: null,
    };
  }

  let paidJobsCount = 0;
  let latestPaidAtMs: number | null = null;

  for (const rawJob of input.existingJobs) {
    if (!isPaidCustomerJob(rawJob)) {
      continue;
    }
    paidJobsCount += 1;
    const paidAtMs = paidJobTimestampMillis(rawJob);
    if (
      paidAtMs !== null &&
      (latestPaidAtMs === null || paidAtMs > latestPaidAtMs)
    ) {
      latestPaidAtMs = paidAtMs;
    }
  }

  let unpaidConceptsUsed = 0;
  let unpaidAttemptsUsed = 0;

  for (const rawJob of input.existingJobs) {
    if (isPaidCustomerJob(rawJob)) {
      continue;
    }

    if (latestPaidAtMs !== null) {
      const createdAtMs = createdJobTimestampMillis(rawJob);
      if (createdAtMs !== null && createdAtMs <= latestPaidAtMs) {
        continue;
      }
    }

    unpaidAttemptsUsed += 1;
    if (!isSystemFailedGenerationJob(rawJob)) {
      unpaidConceptsUsed += 1;
    }
  }

  if (
    unpaidConceptsUsed >= maxFreeUnpaidConcepts ||
    unpaidAttemptsUsed >= maxAttempts
  ) {
    return {
      allowed: false,
      exempt: false,
      unpaidConceptsUsed,
      unpaidAttemptsUsed,
      maxFreeUnpaidConcepts,
      paidJobsCount,
      message: FREE_CONCEPT_QUOTA_EXCEEDED_MESSAGE,
    };
  }

  return {
    allowed: true,
    exempt: false,
    unpaidConceptsUsed,
    unpaidAttemptsUsed,
    maxFreeUnpaidConcepts,
    paidJobsCount,
    message: null,
  };
}
