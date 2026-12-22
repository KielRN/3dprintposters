import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Stripe from "stripe";

// Configures Live Stripe products, launch prices ($129 painted, $59 four-color
// unpainted), the Live webhook endpoint for app-3dprintyou, and GCP Secret
// Manager values without ever printing secret keys or webhook secrets.
//
// Prerequisite: set STRIPE_SECRET_KEY=sk_live_... in local ignored .env (or
// process environment), then run:
//   npm run stripe:setup-live:dry-run
//   npm run stripe:setup-live

const projectId = process.env.GCLOUD_PROJECT ?? "app-3dprintyou";
const webhookUrl =
  process.env.STRIPE_WEBHOOK_URL ??
  "https://stripewebhook-afb3b4gh5a-uc.a.run.app";

const figurineOffers = [
  {
    key: "painted",
    secretName: "STRIPE_FIGURINE_PAINTED_PRICE_ID",
    sku: "figurine-chibi-152mm-painted-launch",
    name: "Custom 3D Printed Figurine (Painted & finished)",
    description:
      "Launch discount (reg. $149) · 6-inch hand-painted custom figurine with named base · Free shipping.",
    unitAmount: 12900,
    regularUnitAmount: 14900,
  },
  {
    key: "unpainted",
    secretName: "STRIPE_FIGURINE_UNPAINTED_PRICE_ID",
    sku: "figurine-chibi-152mm-4color-unpainted-launch",
    name: "Custom 3D Printed Figurine (4-color printed, unpainted)",
    description:
      "Launch discount (reg. $99) · 6-inch four-color 3D printed custom figurine with named base · Free shipping.",
    unitAmount: 5900,
    regularUnitAmount: 9900,
  },
];

const webhookEvents = [
  "checkout.session.completed",
  "checkout.session.expired",
];

function hasFlag(name) {
  return process.argv.includes(name);
}

function parseEnvFile(filePath) {
  const values = {};
  if (!fs.existsSync(filePath)) {
    return values;
  }
  for (const rawLine of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) {
      continue;
    }
    const separator = line.indexOf("=");
    if (separator < 0) {
      continue;
    }
    const key = line.slice(0, separator).trim();
    let value = line.slice(separator + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    values[key] = value;
  }
  return values;
}

function resolveGcloudBinary() {
  const windowsSdkCandidate = path.join(
    process.env.LOCALAPPDATA ?? "",
    "Google",
    "Cloud SDK",
    "google-cloud-sdk",
    "bin",
    "gcloud.cmd",
  );
  if (windowsSdkCandidate && fs.existsSync(windowsSdkCandidate)) {
    return windowsSdkCandidate;
  }
  return process.platform === "win32" ? "gcloud.cmd" : "gcloud";
}

function addSecretVersion(secretName, secretValue) {
  const gcloud = resolveGcloudBinary();
  const tempFile = path.join(
    os.tmpdir(),
    `stripe-secret-${secretName}-${process.pid}-${Date.now()}.txt`,
  );
  const gcloudArgs = [
    "secrets",
    "versions",
    "add",
    secretName,
    `--data-file=${tempFile}`,
    `--project=${projectId}`,
  ];
  try {
    fs.writeFileSync(tempFile, secretValue, { encoding: "utf8", mode: 0o600 });
    if (process.platform === "win32") {
      execFileSync(
        "powershell.exe",
        [
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          "& $env:__GCLOUD_BIN secrets versions add $env:__SECRET_NAME --data-file=$env:__DATA_FILE --project=$env:__PROJECT_ID; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }",
        ],
        {
          stdio: ["ignore", "pipe", "pipe"],
          env: {
            ...process.env,
            __GCLOUD_BIN: gcloud,
            __SECRET_NAME: secretName,
            __DATA_FILE: tempFile,
            __PROJECT_ID: projectId,
          },
        },
      );
    } else {
      execFileSync(gcloud, gcloudArgs, { stdio: ["ignore", "pipe", "pipe"] });
    }
  } finally {
    if (fs.existsSync(tempFile)) {
      fs.unlinkSync(tempFile);
    }
  }
}

function upsertEnvKeyInFile(filePath, key, value) {
  if (!fs.existsSync(filePath)) {
    return false;
  }
  const raw = fs.readFileSync(filePath, "utf8");
  const lineBreak = raw.includes("\r\n") ? "\r\n" : "\n";
  const lines = raw.split(/\r?\n/);
  let replaced = false;
  const updated = lines.map((line) => {
    if (new RegExp(`^\\s*${key}\\s*=`).test(line)) {
      replaced = true;
      return `${key}=${value}`;
    }
    return line;
  });
  if (!replaced) {
    updated.push(`${key}=${value}`);
  }
  fs.writeFileSync(filePath, updated.join(lineBreak), "utf8");
  return true;
}

async function main() {
  const dryRun = hasFlag("--dry-run");
  const recreateWebhook = hasFlag("--recreate-webhook");
  const env = {
    ...parseEnvFile("apps/functions/.secret.local"),
    ...parseEnvFile(".env"),
    ...process.env,
  };
  const secretKey = (env.STRIPE_SECRET_KEY ?? "").trim();

  if (!secretKey) {
    throw new Error(
      "STRIPE_SECRET_KEY is missing. Set STRIPE_SECRET_KEY=sk_live_... in local .env first.",
    );
  }
  if (!secretKey.startsWith("sk_live_")) {
    throw new Error(
      "STRIPE_SECRET_KEY in local .env is still a test/non-live key (expected sk_live_...). Update STRIPE_SECRET_KEY in local .env to your Stripe Live secret key first.",
    );
  }

  const stripe = new Stripe(secretKey);
  const existingProducts = await stripe.products.list({
    active: true,
    limit: 100,
  });
  const existingWebhooks = await stripe.webhookEndpoints.list({ limit: 100 });

  const resolvedOffers = [];
  for (const offer of figurineOffers) {
    let product = existingProducts.data.find(
      (item) =>
        item.metadata?.app === "3dprintyou" && item.metadata?.sku === offer.sku,
    );
    let price = null;
    if (product) {
      const prices = await stripe.prices.list({
        product: product.id,
        active: true,
        limit: 100,
      });
      price =
        prices.data.find(
          (item) =>
            item.currency === "usd" &&
            item.unit_amount === offer.unitAmount &&
            item.type === "one_time",
        ) ?? null;
    }

    if (!dryRun) {
      if (!product) {
        product = await stripe.products.create({
          name: offer.name,
          description: offer.description,
          shippable: true,
          metadata: {
            app: "3dprintyou",
            sku: offer.sku,
            paintOption: offer.key,
            regularUnitAmount: String(offer.regularUnitAmount),
            environment: "live",
          },
        });
      }
      if (!price) {
        price = await stripe.prices.create({
          product: product.id,
          currency: "usd",
          unit_amount: offer.unitAmount,
          metadata: {
            app: "3dprintyou",
            sku: offer.sku,
            paintOption: offer.key,
            regularUnitAmount: String(offer.regularUnitAmount),
            environment: "live",
          },
        });
      }
    }

    resolvedOffers.push({
      key: offer.key,
      secretName: offer.secretName,
      unitAmount: offer.unitAmount,
      productId: product?.id ?? "(will-create)",
      priceId: price?.id ?? "(will-create)",
      livemode: price?.livemode ?? true,
    });
  }

  let matchingWebhook =
    existingWebhooks.data.find((endpoint) => endpoint.url === webhookUrl) ??
    null;
  let newWebhookSecret = null;

  if (!dryRun) {
    if (matchingWebhook && recreateWebhook) {
      await stripe.webhookEndpoints.del(matchingWebhook.id);
      matchingWebhook = null;
    }

    if (!matchingWebhook) {
      const created = await stripe.webhookEndpoints.create({
        url: webhookUrl,
        enabled_events: webhookEvents,
        description: "3DPrintYou Firebase Functions live checkout webhook",
      });
      matchingWebhook = created;
      newWebhookSecret = created.secret ?? null;
    } else {
      matchingWebhook = await stripe.webhookEndpoints.update(
        matchingWebhook.id,
        {
          enabled_events: webhookEvents,
          disabled: false,
        },
      );
    }

    addSecretVersion("STRIPE_SECRET_KEY", secretKey);
    for (const offer of resolvedOffers) {
      addSecretVersion(offer.secretName, offer.priceId);
      upsertEnvKeyInFile(
        "apps/functions/.secret.local",
        offer.secretName,
        offer.priceId,
      );
    }
    upsertEnvKeyInFile(
      "apps/functions/.secret.local",
      "STRIPE_SECRET_KEY",
      secretKey,
    );

    if (newWebhookSecret) {
      addSecretVersion("STRIPE_WEBHOOK_SECRET", newWebhookSecret);
      upsertEnvKeyInFile(
        "apps/functions/.secret.local",
        "STRIPE_WEBHOOK_SECRET",
        newWebhookSecret,
      );
      upsertEnvKeyInFile(".env", "STRIPE_WEBHOOK_SECRET", newWebhookSecret);
    }
  }

  console.log(
    JSON.stringify(
      {
        dryRun,
        projectId,
        keyMode: "LIVE",
        offers: resolvedOffers,
        webhook: {
          url: webhookUrl,
          endpointId: matchingWebhook?.id ?? "(will-create)",
          status: matchingWebhook?.status ?? "pending",
          events: webhookEvents,
          webhookSecretRotatedToSecretManager: Boolean(newWebhookSecret),
          note:
            !dryRun && !newWebhookSecret
              ? "Webhook endpoint already existed; pass --recreate-webhook if STRIPE_WEBHOOK_SECRET in Secret Manager does not match this live endpoint."
              : undefined,
        },
      },
      null,
      2,
    ),
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
