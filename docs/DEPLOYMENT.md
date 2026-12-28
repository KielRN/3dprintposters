# Deployment Notes

## Local Tools

Already detected locally:

- Node.js 22
- npm
- Firebase CLI
- Google Cloud CLI (`gcloud`)

## Firebase

| Environment | Git branch | Project | Storage |
| --- | --- | --- | --- |
| Desktop | dev | app-3dprintyou-dev | app-3dprintyou-dev.firebasestorage.app |
| Production | main | app-3dprintyou | app-3dprintyou.firebasestorage.app |

Both projects use us-central1 and the existing billing account. Firebase CLI aliases dev and default select the dev project. The production alias selects the live project. Always pass the target explicitly to gcloud. Never deploy these rules to the legacy shared project.

### Desktop workflow

Start the three terminals in [README](../README.md#local-testing-hybrid-mode). Sign up with a new dev email/password account. To grant an existing dev account admin access, run `npm run dev:seed-auth-roles -- --admin <dev-email>` and sign out and back in. Operator and customer role flags are --operator and --user. No production accounts are imported.

The dev Functions command starts local callables and a Firestore listener for scene rendering and queued 3D builds. Keep one instance running. It resumes queued builds after restart and does not regenerate historical scenes. Do not deploy a second set of these triggers into dev while running the desktop listener. The scheduled production reconciler is not deployed in dev. CRM sync and live forms are disabled.

The root .env supplies STRIPE_SECRET_KEY in test mode. In apps/functions/.secret.local use STRIPE_SECRET_KEY=runtime-test-only and the dev price IDs. Keep GHL_API_TOKEN unset. Use the existing real AI provider credentials locally. A completed sandbox order can spend real provider credits. Full emulator runs are separate from this cloud checkout flow.

Stripe sends completed and expired sandbox sessions to https://us-central1-app-3dprintyou-dev.cloudfunctions.net/stripeWebhook. The dev receiver verifies the signature, mode and project metadata. Its own signing secret is in dev Secret Manager. Run `./scripts/firebase/deploy-dev-webhook.ps1` to redeploy that receiver after changes. Never substitute a historical local webhook secret. Production uses its own endpoint and secrets.

### Release

Test changes on dev. Review and merge to main when approved for production. Pushing main triggers Railway. Deploy changed production Functions or rules separately with the explicit production alias. Never reuse the local environment files for Railway.

## Web App Local Config

The customer app now initializes Firebase directly in the browser. Add these public web app values to `apps/web/.env.local` before testing sign-in or upload:

- `NEXT_PUBLIC_FIREBASE_API_KEY`
- `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`
- `NEXT_PUBLIC_FIREBASE_PROJECT_ID`
- `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET`
- `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`
- `NEXT_PUBLIC_FIREBASE_APP_ID`
- `NEXT_PUBLIC_USE_FIREBASE_EMULATORS=false`
- `NEXT_PUBLIC_USE_FIREBASE_FUNCTIONS_EMULATOR=true`

Railway uses the production web configuration with both emulator flags false. It does not need backend/provider credentials or a browser Stripe secret. Checkout creation stays in the Firebase callable Function.

For full local emulator testing, install JDK 21+, set `NEXT_PUBLIC_USE_FIREBASE_EMULATORS=true`, and run Firebase emulators for Auth, Functions, Firestore, and Storage:

```powershell
npm run firebase:emulators:full
```

The script builds Functions first, runs `scripts/firebase/check-emulator-java.mjs`, and then starts the configured emulator suite. Use `npm run firebase:emulators:full:export` when you want Auth, Firestore, and Storage emulator state imported/exported under `.codex-run/firebase-emulators`. Leave `NEXT_PUBLIC_USE_FIREBASE_EMULATORS=false` when using the cloud dev Firebase project.

For customer-flow testing against the cloud dev Firebase project, a function-only local path is also supported:

```powershell
npm run firebase:emulators:functions
```

Set `NEXT_PUBLIC_USE_FIREBASE_FUNCTIONS_EMULATOR=true` for the web app when using that path. This keeps Auth, Firestore, and Storage pointed at the configured Firebase project while callable Functions run locally. On this machine, JDK 21+ is installed, new terminals resolve `java -version` to Java 21, and the full emulator suite preflight passes.

Source uploads are written by the browser to `uploads/{uid}/{jobId}/source.{jpg|png}`. The `createGenerationJob` callable Function now requires the same `jobId` and source path, verifies that they belong to the authenticated user, reads `adminConfig/figurineWorkflow` for proof/style settings, creates `jobs/{jobId}` with `status: "generating"`, and calls the server-side Vertex/Gemini provider adapter. Current style contracts live in `docs/Workflows/figurine-style-workflow-contracts.md`: some styles store Vertex/Gemini proof images directly, while Creative Lab concept-gate styles store one Meshy prototype concept for review. The `/admin` page edits workflow config through callable Functions and uploads per-style reference images under `admin/workflow-style-references/{styleId}/{imageId}.{jpg|png}`; admin/support access is gated by custom claims. The `approveGeneratedImage` callable records the selected figurine concept and unlocks normal checkout; Stripe payment then queues the post-payment `figurineBuild` provider path.

## Firebase Rules Deployment

`firebase.json` deploys Firestore rules from `infra/firebase/firestore.rules`, Firestore indexes from `infra/firebase/firestore.indexes.json`, and Storage rules from `infra/firebase/storage.rules`.

Use the root scripts for dev rules deployment:

```powershell
npm run firebase:deploy:firestore-rules:dry-run
npm run firebase:deploy:firestore-rules:dev
npm run firebase:deploy:storage-rules:dry-run
npm run firebase:deploy:storage-rules:dev
npm run firebase:deploy:rules:dry-run
npm run firebase:deploy:rules:dev
```

Storage rules control who can read and write objects. Admin reference-image access under `admin/workflow-style-references/` requires the admin custom claim and keeps JPG/PNG plus 5 MB limits. Browser-based media/GLB reads also need bucket CORS for every deployed web origin:

```powershell
npm run firebase:deploy:storage-cors:dev
```

The Firestore and Storage rules dry-run successfully for the `dev` project, and both rule sets have been deployed to `dev`.

As of 2026-07-13, the tracked CORS policy and live dev bucket include `https://3dprintposters-production.up.railway.app` alongside the local and existing branded origins.

The :dev scripts target the dev project. Production rule changes require an intentional deployment with --project production.

## GoHighLevel (customer email and CRM)

Production Functions secret `GHL_API_TOKEN` is the Private Integration token of the **Texas AI Consulting** GHL sub-account (`d2K8peAv7MftCHYvXMjv`). There is no separate 3DPrintYou sub-account. Only `processGhlSyncTask` binds it, together with `PUBLIC_APP_URL`. Dev (`app-3dprintyou-dev`) has no such secret, and the code forces GHL off there. Keep it that way. Before deleting or rotating the secret, read `docs/GHL_CUSTOMER_ENGAGEMENT.md`.

## AI Provider Keys

Required local variables for current AI-provider experiments:

- `GOOGLE_API_KEY`
- `GEMINI_API_KEY`
- `VERTEX_API_KEY`
- `VERTEX_PROJECT`
- `VERTEX_LOCATION`
- `VERTEX_GCS_BUCKET`
- `VERTEX_IMAGE_MODEL` for generated proofs; defaults to `gemini-3-pro-image`
- `MESHY_API_KEY` for the figurine provider evaluation path. Keep it in local secrets or server-only runtime secrets; never expose it to the browser.
- `HI3D_ACCESS_KEY` / `HI3D_SECRET_KEY` for the Hi3D (Hitem3D v2.1) direct Multi-Image-to-3D provider. Stored in root `.env` locally, `apps/functions/.secret.local` for emulator runs, and Firebase Secret Manager (set 2026-07-08) for deployed Functions. The provider exchanges them for a Bearer token at `POST /open-api/v1/auth/token`; never expose them to the browser.
- `MESHY_WEBHOOK_URL` should point to the active Cloudflare receiver at `https://api.3dprintyou.com/webhooks/meshy`. `MESHY_WEBHOOK_SECRET` is stored locally in root `.env` and was uploaded as an encrypted Cloudflare Worker secret on 2026-05-23. A real Meshy delivery confirmed the secret arrives in `x-meshy-api-webhook-secret-key`, and the receiver now rejects webhook POSTs without the matching secret. Meshy webhook creation is currently configured in the Meshy web app API settings page, not through a documented REST endpoint.

Firebase CLI automatically loads `apps/functions/.env` during deploy as plain Cloud Run environment variables. Do not put deployed Functions runtime config there. Values declared with `defineSecret` belong in ignored `apps/functions/.secret.local` for local emulator runs; use `apps/functions/.secret.local.example` as the shape reference. For deployed Functions, configure the same names as Firebase Functions secrets / Secret Manager values. Without `.secret.local`, the emulator may try Google Secret Manager and log missing-secret warnings before local fallback behavior.

Meshy notes:

- The API key is sent as an `Authorization: Bearer ...` header from server code only.
- Meshy API tasks are asynchronous; a create call returns a task id, then the app either polls task status or receives webhook updates.
- Meshy webhook deliveries include `x-meshy-api-webhook-secret-key` and `x-meshy-api-webhook-user-id`; never log either value.
- Non-enterprise API-generated assets are retained by Meshy for a maximum of 3 days, so any accepted GLB/STL/3MF assets should be downloaded into Firebase Storage promptly.
- Webhooks require an HTTPS URL. The Cloudflare Worker endpoint is live at `https://api.3dprintyou.com/webhooks/meshy` and returns `202 Accepted` for valid JSON POSTs. The default `workers.dev` trigger is disabled so the branded custom domain is the intended public endpoint.

Verification status on 2026-04-26:

- `GOOGLE_API_KEY` and `GEMINI_API_KEY` are present in the root `.env`, currently match each other, and both completed a live Gemini Developer API `gemini-2.5-flash` request.
- `VERTEX_API_KEY` is present in the root `.env`, is separate from the Google/Gemini key, and completed a live Vertex AI Gemini API `gemini-2.5-flash` request.
- The Functions direct provider uses the Vertex AI express-mode `generateContent` endpoint with `responseModalities: ["TEXT", "IMAGE"]` and `VERTEX_IMAGE_MODEL=gemini-3-pro-image` unless overridden.
- `VERTEX_PROJECT`, `VERTEX_LOCATION`, and `VERTEX_GCS_BUCKET` are present locally.
- `gcloud auth application-default login --project=gen-lang-client-0675309660` completed successfully.
- Vertex AI, Gemini API, and Cloud Storage APIs are enabled for the configured project.
- The configured `VERTEX_GCS_BUCKET` was reachable with `gcloud storage buckets describe`.

## Web Hosting

Current live public deployment, cut over and verified 2026-12-23:

- **Canonical live URL:** `https://3dprintyou.com` (`https://www.3dprintyou.com` 301-redirects to `https://3dprintyou.com/` at Cloudflare).
- **Railway placement:** service `3dprintposters` (`23c0578c-b0b2-46a6-9bc8-4bbc6b1440ee`) in project `joyful-hope` (`a8e3586c-88f5-4897-b282-ea77417f758f`), environment `production` (`68c1c8b9-5555-40b0-81fd-6e164da5c0df`). The former `3dprintyou` coming-soon service (`aba86002-f6b1-447e-b30e-fbb95da756e8`) no longer holds the `3dprintyou.com` custom domain.
- **Cloudflare DNS (`3dprintyou.com` zone `2ee750c1c76f7e569184cbeacaa6787d`):** proxied apex CNAME `3dprintyou.com -> p0o0ambd.up.railway.app` (`CERTIFICATE_STATUS_TYPE_VALID`). Keep `api.3dprintyou.com` untouched on the Cloudflare Worker Meshy webhook receiver, and keep email records (`mail.3dprintyou.com`, `email.mail.3dprintyou.com`, `_dmarc`, MX, SPF, DKIM) untouched.
- **Source & delivery:** `KielRN/3dprintposters`, branch `main`, repository root; pushes to `main` automatically trigger a Railway deployment.
- **Build & start:** Railpack runs root `npm run build` (`next build` + `apps/web/scripts/prepare-standalone.mjs`); `HOSTNAME=0.0.0.0 npm start` runs `apps/web/.next/standalone/apps/web/server.js`; healthcheck `/api/health` (120s timeout).
- **Indexing & SEO:** Public pages (`/`, `/start`, `/contact`, `/privacy-policy`, `/terms-and-conditions`) are indexable on `https://3dprintyou.com` with `/robots.txt` and `/sitemap.xml` (plus permanent redirects `/privacy -> /privacy-policy` and `/terms -> /terms-and-conditions`). Private/transactional routes (`/admin/*`, `/operator/*`, `/jobs/*`, `/orders/*`, `/api/*`, `/unsubscribe`) and the raw Railway hostname `3dprintposters-production.up.railway.app` send `X-Robots-Tag: noindex, nofollow, noarchive`.
- **Firebase integration:** `3dprintyou.com` is authorized in Firebase Auth and Storage CORS on dedicated project `app-3dprintyou`. Firebase Functions secret `PUBLIC_APP_URL` is set to `https://3dprintyou.com` (bound by `createCheckoutSession`, `createFallbackFigurineCheckoutSession`, and `processGhlSyncTask`).

`apps/web/apphosting.yaml` remains historical Firebase App Hosting configuration and is not the active Railway deployment manifest. `railway.toml` at the repository root is the current web-hosting source of truth.

## Cloud Run 3D Conversion Service

`services/print-file-generator` is deployed on Cloud Run in `app-3dprintyou` (`us-central1`, `https://print-file-generator-afb3b4gh5a-uc.a.run.app`, `2Gi` memory, `2` vCPU, `600s` timeout) as a private service (`--no-allow-unauthenticated`).

- `roles/run.invoker` is granted to `serviceAccount:1018787327406-compute@developer.gserviceaccount.com`.
- Firebase Functions secret `PRINT_FILE_GENERATOR_URL` points to that Cloud Run origin, and `apps/functions/src/printFileGeneratorClient.ts` attaches a GCE metadata OIDC identity token (`Authorization: Bearer ...`) whenever deployed Functions call an `https://` generator URL.
- Note: Google Front End intercepts external `/healthz` requests with a GFE 404 on `*.run.app`; verify authenticated external reachability against `/openapi.json` or `/v1/...` routes.

## Stripe

Stripe is live on app-3dprintyou. The live provisioning helper uses STRIPE_LIVE_SECRET_KEY and STRIPE_LIVE_WEBHOOK_SECRET in the ignored root .env. Use `npm run stripe:setup-live:dry-run` for an audit. Local checkout uses the test key and sandbox prices.

Live products, prices, and webhook. Since the 2026-12-28 Valentine's release the secrets hold the regular `$149` / `$99` prices below, and checkout adds the sale coupons `valentines-2027-painted` and `valentines-2027-unpainted` through Feb 14, 2027 (see `AGENTS.md` for the release order):

- `STRIPE_FIGURINE_PAINTED_PRICE_ID`: `price_1UrfoWJMSxLnpBGhJUXK5VgV` (`prod_VrEIgnrApB8NW9`, `$149.00` regular price, free shipping)
- `STRIPE_FIGURINE_UNPAINTED_PRICE_ID`: `price_1UrfoWJMSxLnpBGhfQtqcaZu` (`prod_VrEIqETdJOu0rW`, `$99.00` 4-color regular price, free shipping)
- Live webhook `we_1UpVr0JMSxLnpBGhJIV80Evz`: `https://stripewebhook-afb3b4gh5a-uc.a.run.app` (`checkout.session.completed`, `checkout.session.expired`)

Required secrets (redeploy `createCheckoutSession`, `createFallbackFigurineCheckoutSession`, `stripeWebhook`, and `adminRefundJob` after rotating any Stripe secret):

- `STRIPE_SECRET_KEY`
- `STRIPE_WEBHOOK_SECRET`
- `STRIPE_FIGURINE_PAINTED_PRICE_ID`
- `STRIPE_FIGURINE_UNPAINTED_PRICE_ID`

## Cloudflare

Keep DNS and WAF simple for the first launch:

- Preferred launch domain for the figurine pivot: `3dprintyou.com`.
- Current public apex launch: `3dprintyou.com` is proxied through Cloudflare to the Railway coming-soon site at `nr47nw9p.up.railway.app`.
- `www.3dprintyou.com` has DNS but still needs the Railway custom-domain or Cloudflare redirect follow-up because it returned `404` on 2026-07-05.
- `api.3dprintyou.com` must remain on the `3dprintyou-meshy-webhook` Worker/custom-domain surface.
- Existing poster-relief domain: `3dprintposters.com`.
- Cloudflare account API token access was verified again on 2026-05-23 for account token verification and zone lookup. The same token did not have DNS record or Worker route read access, so webhook receiver setup needs a broader least-privilege token or dashboard access.
- Store local Cloudflare credentials only in environment variables such as `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, and `CLOUDFLARE_ZONE_NAME`.
- AI Gateway is a planned foundation, but no project gateway or provider is configured yet.
- SSL/TLS mode set according to host recommendation.
- Add basic bot/rate limiting only after checkout/upload flows are stable.
