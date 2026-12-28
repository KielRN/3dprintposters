import fs from "node:fs";
import Stripe from "stripe";
import { ensureOfferPricing, figurineOffers } from "./figurine-pricing.mjs";

// Test-mode (sandbox) twin of the live pricing setup for the dev environment.
// Finds the sandbox figurine products from the price IDs already in
// apps/functions/.secret.local, ensures each has its regular price and the
// Valentine's Day Sale coupon, then points .secret.local at the regular prices.
// Never prints secret keys.
//
//   npm run stripe:setup-sandbox-pricing:dry-run
//   npm run stripe:setup-sandbox-pricing

const SECRET_LOCAL = "apps/functions/.secret.local";

function parseEnvFile(filePath) {
  const values = {};
  if (!fs.existsSync(filePath)) return values;
  for (const rawLine of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator < 0) continue;
    let value = line.slice(separator + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    values[line.slice(0, separator).trim()] = value;
  }
  return values;
}

function upsertEnvKey(filePath, key, value) {
  const raw = fs.readFileSync(filePath, "utf8");
  const lineBreak = raw.includes("\r\n") ? "\r\n" : "\n";
  let replaced = false;
  const lines = raw.split(/\r?\n/).map((line) => {
    if (new RegExp(`^\\s*${key}\\s*=`).test(line)) {
      replaced = true;
      return `${key}=${value}`;
    }
    return line;
  });
  if (!replaced) lines.push(`${key}=${value}`);
  fs.writeFileSync(filePath, lines.join(lineBreak), "utf8");
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const secretKey = (
    process.env.STRIPE_SECRET_KEY ?? parseEnvFile(".env").STRIPE_SECRET_KEY ?? ""
  ).trim();
  if (!secretKey.startsWith("sk_test_")) {
    throw new Error("Sandbox pricing needs a test-mode STRIPE_SECRET_KEY in the root .env.");
  }
  if (!fs.existsSync(SECRET_LOCAL)) {
    throw new Error(`${SECRET_LOCAL} is missing.`);
  }
  const local = parseEnvFile(SECRET_LOCAL);
  const stripe = new Stripe(secretKey);

  const results = [];
  for (const offer of figurineOffers) {
    const currentPriceId = local[offer.secretName];
    if (!currentPriceId?.startsWith("price_")) {
      throw new Error(`${offer.secretName} in ${SECRET_LOCAL} is not a price ID.`);
    }
    const current = await stripe.prices.retrieve(currentPriceId);
    if (current.livemode) throw new Error("Refusing to touch a live-mode price.");
    const product = await stripe.products.retrieve(current.product);
    const result = await ensureOfferPricing(stripe, {
      offer,
      product,
      environment: "sandbox",
      dryRun,
    });
    if (!dryRun && result.regularPriceId.startsWith("price_")) {
      upsertEnvKey(SECRET_LOCAL, offer.secretName, result.regularPriceId);
    }
    results.push({
      ...result,
      previousUnitAmount: current.unit_amount,
      secretLocalUpdated: !dryRun && current.id !== result.regularPriceId,
    });
  }

  console.log(JSON.stringify({ dryRun, mode: "test", offers: results }, null, 2));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
