import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import Stripe from "stripe";

const project = "app-3dprintyou-dev";

test("Firebase defaults and dev Storage CORS target development", () => {
  const root = new URL("../../../", import.meta.url);
  const read = (name) => JSON.parse(readFileSync(new URL(name, root), "utf8"));
  const aliases = read(".firebaserc").projects;
  assert.equal(aliases.default, project);
  assert.equal(aliases.dev, project);
  assert.equal(aliases.production, "app-3dprintyou");
  const cors = read("package.json").scripts["firebase:deploy:storage-cors:dev"];
  assert.ok(cors.includes("gs://" + project + ".firebasestorage.app "));
});

test("dev Stripe receiver ignores live events and unrelated test sessions", async () => {
  process.env.GCLOUD_PROJECT = project;
  process.env.STRIPE_WEBHOOK_SECRET = randomUUID();
  const { stripeWebhook } = await import("../lib/index.js");
  for (const [livemode, firebaseProject, expected] of [
    [true, project, { ignored: true }],
    [false, "other", { ignored: true }],
    [false, undefined, { ignored: true }],
    [false, project, { received: true }],
  ]) {
    // No order ID, so even the accepted event cannot write to Firestore.
    const payload = JSON.stringify({
      type: "checkout.session.expired",
      livemode,
      data: { object: { metadata: { firebaseProject } } },
    });
    const signature = Stripe.webhooks.generateTestHeaderString({
      payload, secret: process.env.STRIPE_WEBHOOK_SECRET,
    });
    let result;
    await stripeWebhook(
      { method: "POST", rawBody: Buffer.from(payload), header: () => signature },
      { json: (value) => { result = value; } },
    );
    assert.deepEqual(result, expected);
  }
});
