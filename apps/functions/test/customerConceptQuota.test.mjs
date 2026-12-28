import assert from "node:assert/strict";
import test from "node:test";

import {
  evaluateCustomerConceptQuota,
  FREE_CONCEPT_QUOTA_EXCEEDED_MESSAGE,
} from "../lib/customerConceptQuota.js";

test("allows first 3 unpaid concepts and blocks the 4th", () => {
  const twoJobs = [
    { status: "preview_ready", createdAt: new Date("2026-12-23T01:00:00Z") },
    { status: "approved", createdAt: new Date("2026-12-23T02:00:00Z") },
  ];
  const afterTwo = evaluateCustomerConceptQuota({ existingJobs: twoJobs });
  assert.equal(afterTwo.allowed, true);
  assert.equal(afterTwo.unpaidConceptsUsed, 2);

  const threeJobs = [
    ...twoJobs,
    { status: "generating", createdAt: new Date("2026-12-23T03:00:00Z") },
  ];
  const afterThree = evaluateCustomerConceptQuota({ existingJobs: threeJobs });
  assert.equal(afterThree.allowed, false);
  assert.equal(afterThree.unpaidConceptsUsed, 3);
  assert.equal(afterThree.message, FREE_CONCEPT_QUOTA_EXCEEDED_MESSAGE);
});

test("counts soft-deleted customerDeleted jobs so deleting does not reset free quota", () => {
  const deletedJobs = [
    {
      status: "preview_ready",
      customerDeleted: true,
      createdAt: new Date("2026-12-23T01:00:00Z"),
    },
    {
      status: "preview_ready",
      customerDeleted: true,
      createdAt: new Date("2026-12-23T02:00:00Z"),
    },
    {
      status: "preview_ready",
      customerDeletedAt: new Date("2026-12-23T03:05:00Z"),
      createdAt: new Date("2026-12-23T03:00:00Z"),
    },
  ];
  const result = evaluateCustomerConceptQuota({ existingJobs: deletedJobs });
  assert.equal(result.allowed, false);
  assert.equal(result.unpaidConceptsUsed, 3);
});

test("resets the 3-free-preview cycle after a paid order", () => {
  const jobs = [
    { status: "preview_ready", createdAt: new Date("2026-12-23T01:00:00Z") },
    { status: "preview_ready", createdAt: new Date("2026-12-23T02:00:00Z") },
    {
      status: "approved",
      pipelineStage: "paid",
      createdAt: new Date("2026-12-23T03:00:00Z"),
      pipelineUpdatedAt: new Date("2026-12-23T03:30:00Z"),
      orderHistory: [
        { stage: "paid", by: "stripe_webhook", at: new Date("2026-12-23T03:30:00Z") },
      ],
    },
  ];
  const unlocked = evaluateCustomerConceptQuota({ existingJobs: jobs });
  assert.equal(unlocked.allowed, true);
  assert.equal(unlocked.paidJobsCount, 1);
  assert.equal(unlocked.unpaidConceptsUsed, 0);

  const usedPostOrderQuota = [
    ...jobs,
    { status: "preview_ready", createdAt: new Date("2026-12-23T04:00:00Z") },
    { status: "preview_ready", createdAt: new Date("2026-12-23T05:00:00Z") },
    { status: "preview_ready", createdAt: new Date("2026-12-23T06:00:00Z") },
  ];
  const blockedAgain = evaluateCustomerConceptQuota({
    existingJobs: usedPostOrderQuota,
  });
  assert.equal(blockedAgain.allowed, false);
  assert.equal(blockedAgain.unpaidConceptsUsed, 3);
});

const postPaymentPreviews = [2000, 3000, 4000].map((createdAt) => ({
  status: "preview_ready",
  createdAt,
}));

test("fulfillment updates, requeues and repeated Stripe deliveries cannot renew previews", () => {
  const orderHistory = [
    { stage: "paid", by: "stripe_webhook", at: { seconds: 1 } },
    { stage: "accepted", by: "operator", at: 5000 },
    { stage: "paid", by: "admin", at: 6000 },
    { stage: "paid", by: "stripe_webhook", at: 7000 },
  ];
  for (const pipelineStage of [
    "paid", "accepted", "in_production", "shipped", "completed", "rejected_by_operator",
  ]) {
    const result = evaluateCustomerConceptQuota({
      existingJobs: [
        { pipelineStage, orderHistory, pipelineUpdatedAt: 8000, updatedAt: 8000,
          manualCheckout: { paidAt: 7000 } },
        ...postPaymentPreviews,
      ],
    });
    assert.equal(result.unpaidConceptsUsed, 3, pipelineStage);
    assert.equal(result.allowed, false, pipelineStage);
  }
});

test("a second purchase resets once even when an older order ships later", () => {
  const result = evaluateCustomerConceptQuota({
    existingJobs: [
      { pipelineStage: "shipped", pipelineUpdatedAt: 9000,
        orderHistory: [{ stage: "paid", by: "stripe_webhook", at: 1000 }] },
      ...postPaymentPreviews,
      { pipelineStage: "accepted", pipelineUpdatedAt: 8000,
        orderHistory: [{ stage: "paid", by: "stripe_webhook", at: 5000 }] },
      { status: "preview_ready", createdAt: 6000 },
    ],
  });
  assert.equal(result.unpaidConceptsUsed, 1);
  assert.equal(result.allowed, true);
});

test("legacy manual payment timestamps work, but edits alone never grant previews", () => {
  const job = { pipelineStage: "completed", updatedAt: 9000, pipelineUpdatedAt: 9000 };
  for (const [extra, expected] of [
    [{ manualCheckout: { paidAt: 3500 } }, 1],
    [{ orderHistory: [{ stage: "paid", by: "admin", at: 5000 }] }, 3],
    [{}, 3],
  ]) {
    const result = evaluateCustomerConceptQuota({
      existingJobs: [{ ...job, ...extra }, ...postPaymentPreviews],
    });
    assert.equal(result.unpaidConceptsUsed, expected);
  }
});

test("refunded jobs do not count as paid unlocks", () => {
  const jobs = [
    {
      status: "approved",
      pipelineStage: "refunded",
      orderHistory: [{ stage: "paid", by: "stripe_webhook", at: new Date("2026-12-23T05:00:00Z") }],
      createdAt: new Date("2026-12-23T01:00:00Z"),
      pipelineUpdatedAt: new Date("2026-12-23T02:00:00Z"),
    },
    { status: "preview_ready", createdAt: new Date("2026-12-23T03:00:00Z") },
    { status: "preview_ready", createdAt: new Date("2026-12-23T04:00:00Z") },
  ];
  const result = evaluateCustomerConceptQuota({ existingJobs: jobs });
  assert.equal(result.paidJobsCount, 0);
  assert.equal(result.unpaidConceptsUsed, 3);
  assert.equal(result.allowed, false);
});

test("system-failed jobs do not consume the 3 preview slots up to the 6-attempt ceiling", () => {
  const withTwoFailures = [
    { status: "failed", createdAt: new Date("2026-12-23T01:00:00Z") },
    {
      status: "generating",
      generationState: { state: "stale" },
      createdAt: new Date("2026-12-23T02:00:00Z"),
    },
    { status: "preview_ready", createdAt: new Date("2026-12-23T03:00:00Z") },
    { status: "preview_ready", createdAt: new Date("2026-12-23T04:00:00Z") },
  ];
  const stillAllowed = evaluateCustomerConceptQuota({
    existingJobs: withTwoFailures,
  });
  assert.equal(stillAllowed.allowed, true);
  assert.equal(stillAllowed.unpaidConceptsUsed, 2);
  assert.equal(stillAllowed.unpaidAttemptsUsed, 4);

  const sixFailures = Array.from({ length: 6 }, (_, index) => ({
    status: "failed",
    createdAt: new Date(`2026-12-23T0${index + 1}:00:00Z`),
  }));
  const hardStopped = evaluateCustomerConceptQuota({
    existingJobs: sixFailures,
  });
  assert.equal(hardStopped.allowed, false);
  assert.equal(hardStopped.unpaidAttemptsUsed, 6);
});

test("admin and operator accounts are exempt from the free concept limit", () => {
  const manyUnpaidJobs = Array.from({ length: 10 }, (_, index) => ({
    status: "preview_ready",
    createdAt: new Date(`2026-12-23T1${index}:00:00Z`),
  }));
  const result = evaluateCustomerConceptQuota({
    existingJobs: manyUnpaidJobs,
    isAdminOrOperator: true,
  });
  assert.equal(result.allowed, true);
  assert.equal(result.exempt, true);
});
