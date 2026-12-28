# 3DPrintPosters Agent Guide

This file is the first place Codex or another coding agent should read before working in this repository. `PROJECT_STATE.md` keeps compact current project state, `DECISIONS.md` keeps durable product and architecture decisions, and this file keeps the operating rules and current implementation shape.

## Working Rules

- Develop and test on the existing dev branch. Main is the production release branch. A push to main deploys the public website. Keep dev work on dev unless the owner requests a production release. Do not create, switch, or rename branches unless explicitly asked.
- Check branch and scope before a commit or push. Preserve the working tree when moving reviewed changes onto main for release. Ask before rewriting or discarding work or when the intended scope is ambiguous.
- Open PRs only when the user explicitly asks for a PR.
- Never commit or paste secrets. Local `.env` files are ignored and must stay local.
- Use `STL`, not `SLT`; treat `SLT` as a typo.
- Preserve the web-first PWA architecture with backend services that can support native apps later.
- Keep print-file generation server-side. Do not move geometry generation, texture packaging, or fulfillment logic into the browser.
- Do not recreate tracked `human-tasks/` files. If an agent needs a short-lived human handoff, put it under ignored `.tmp/human-tasks/` and summarize the action in the response. Durable product decisions belong in the normal docs, not in an accumulating task folder.
- Develop toward the intended final product behavior first. Do not leave a chosen direction as opt-in, experimental, or hidden behind a fallback plan after a decision has been made; wire it into the real workflow and let testing reveal the next fix.
- `CHECKLIST.md` is now an archive pointer, not the active tracker. Do not add new task lists there. Use `PROJECT_STATE.md` for compact current state, `DECISIONS.md` for durable decisions, `docs/DESIGN.md` for the front-end design system (brand, tokens, type, the landing/hero spec, the storyfront funnel, and voice/persuasion principles), `research/MESHY_SERVICE_IMPLEMENTATION_PLAN.md` for Meshy implementation detail, `docs/Workflows/figurine-and-operator-workflows.md` for the current customer/operator flow map, and `docs/Workflows/figurine-style-workflow-contracts.md` for current style contracts. `docs/MESHY_FIGURINE_UI_WORKFLOW.md` is a PrintU-inspired planning reference, not the current workflow source of truth.
- Use `research/FIGURINE_FULFILLMENT_SUPPLY_CHAIN.md` as the durable working record for physical supplier discovery, U.S./Mexico RFQs, landed-cost comparisons, open fulfillment questions, samples, pilots, and sourcing decisions. Keep only high-level traffic-light status in `docs/ROADMAP.md`.
- `elliot_quick_dev_Startup.md` is a local, ignored runbook for Elliot's startup and experiment commands. Reference it from `.tmp` handoffs when useful, and keep personal or local-only details there instead of copying them into tracked docs.

## Project Manager Skill

- Use the repo-scoped `$project-manager-3dprintposters` skill for project status, roadmap, backlog, sprint/iteration planning, blocker/risk review, release readiness, docs drift, and handoff summaries.
- The skill lives at `.agents/skills/project-manager-3dprintposters/SKILL.md` and should synthesize project management outputs from the current repo artifacts instead of relying on generic PM templates.
- For PM, roadmap, architecture, docs-drift, ownership-boundary, or "what should we do next?" work, use Graphify before opening broad source docs. Start with `graphify query "<task-specific question>"`, then verify the result against the current files. This keeps new-chat context smaller and avoids reading all of `PROJECT_STATE.md`, `DECISIONS.md`, or `CHANGELOG.md` before knowing which sections matter.
- Keep `docs/ROADMAP.md` as the durable traffic-light status board. Do not put detailed implementation plans, active scratch checklists, or long decision threads there.
- For detailed temporary PM plans, create an ignored folder under `.tmp/pm-plans/YYYY-MM-DD-short-slug/` with `plan.md`, `implementation.md`, and optional `evidence.md` only when those files materially help the work. Delete the folder after implementation, and move durable outcomes to `CHANGELOG.md`, `DECISIONS.md`, `PROJECT_STATE.md`, the relevant `docs/` or `research/` file, or the roadmap only if status/priority changed.
- PM handoffs should summarize human-owned next actions in the response. Create a temporary `.tmp/human-tasks/` note only when it materially helps the current handoff.
- After an AI developer implements and verifies a meaningful PM/checklist task, note any needed full-product browser validation for Elliot in the response or a temporary `.tmp/human-tasks/` note. Human testing should exercise the app as a final product, not just isolated technical checks.

## Graphify Knowledge Graph

- Use Graphify first for architecture, ownership-boundary, dependency, "where is this implemented?", cross-file, PM, roadmap, and docs-drift questions. Prefer `graphify query "<question>"` against an existing graph before broad raw-file searching or opening large docs.
- If `graphify-out/graph.json` is present, query it first:

```powershell
graphify query "Where is the figurine preview workflow implemented?"
graphify query "What files explain the current figurine roadmap status and launch blockers?"
graphify explain "approveGeneratedImage"
graphify path "approveGeneratedImage" "meshyFigurineProvider"
```

- Graphify outputs live in ignored `graphify-out/`. Treat them as generated local context, not source of truth to commit.
- The repo includes a Gemini-backed Graphify automation helper at `scripts/graphify/update-graph.ps1`. It loads only `GEMINI_API_KEY` or `GOOGLE_API_KEY` from the local root `.env` into the current process and must not print, copy, or move the secret value.
- Use these repo scripts from the repo root:

```powershell
npm run graphify:check          # no Gemini call; verifies local key + Graphify binary
npm run graphify:update         # rebuild graphify-out/ with Gemini semantic extraction
npm run graphify:update:deep    # richer semantic extraction; higher token/API cost
npm run graphify:update:global  # also merge this repo into the user-level global graph
```

- Do not run `graphify:update`, `graphify:update:deep`, or `graphify:update:global` casually in the middle of unrelated work; they can call Gemini and consume API quota. Run them when the user asks for a graph refresh, when architecture has changed materially, or before a broad onboarding/review pass.
- Graphify is a navigation and synthesis aid. After using it, open only the smallest relevant source sections with `rg`/targeted reads, then verify current files and tests directly before changing behavior.

## Cloudflare Skill

- Use the repo-scoped `$cloudflare-3dprintyou` skill for Cloudflare account, zone, DNS, Workers, routes, custom-domain, AI Gateway, and webhook work for `3dprintyou.com` or `3dprintposters.com`.
- The skill lives at `.agents/skills/cloudflare-3dprintyou/SKILL.md` and includes the account-scoped token verification pattern, known project zone IDs, and safe commands that do not print secrets.
- Prefer read-only Cloudflare inspection before mutating live DNS or Worker configuration. State the intended external change before applying it, and ask first if it could disrupt live traffic.

## Snapmaker U1 Operations

- Read `docs/SNAPMAKER_U1_OPERATIONS.md` before preparing or controlling the studio printer `3DPrintYou-U1`; it records the verified MCP/GUI/Moonraker boundary and physical tool numbering.
- Keep machine-specific paths and the LAN address in the ignored `elliot_quick_dev_Startup.md`. Cloud credentials remain in ignored `.env` files; never copy values or tokens into docs or print files.
- The `orcaslicer` MCP prepares/analyzes files only. Check live printer status, actual tool/material mapping, and the exported slice before an authorized upload/start. Never change firmware/configuration for this workflow.
- Physical toolhead 2 is zero-based `extruder1` / `T1`, observed with black SnapSpeed PLA on 2026-10-24; recheck before each job. A black swatch or object filament number alone is insufficient evidence.
- Starting one plate does not authorize subsequent starts. Require removal of finished parts and a fresh clear-bed confirmation before each next plate. Verify actual printer acceptance before reporting a start; print completion/quality require separate evidence.

## Dev Seeding Skill

- Use the repo-scoped `$seed-dev-paid-order` skill when a dev/test job must appear in the Print Console by being seeded as a paid order.
- The skill lives at `.agents/skills/seed-dev-paid-order/SKILL.md` and wraps `npm run dev:seed-paid-order -- <jobId>`.
- The seeder mirrors the Stripe webhook's paid-order shape for dev data: `jobs/{jobId}.pipelineStage = "paid"` plus paid `orders/{jobId}` status, payment status, and fulfillment stage. Do not use it as proof of a real payment.

## Figurine Workflow Skills

- Use the repo-scoped `$edit-figurine-workflow-prompts` skill when changing Vertex/Gemini proof prompts, reusable prompt presets, `template_face_swap` wording, `generated_options` prompts, proof rendering, or admin-visible prompt options.
- Use the repo-scoped `$debug-figurine-workflow` skill when a figurine workflow fails or stalls, including misleading upload errors, missing proofs, Meshy/Hi3D provider failures, stuck job state, missing GLB artifacts, or provider task IDs.
- Use the repo-scoped `$add-figurine-workflow-style` skill when adding, mirroring, seeding, or exposing a public/admin figurine style.
- These skills live under `.agents/skills/` and include small helper scripts for prompt-surface checks, workflow-style parity checks, and curated job diagnostics. They do not replace the normal build/typecheck/test verification gates.

## Meshy MCP

- User-global Meshy MCP is configured across Antigravity (Meshy Marketplace plugin via `mcp.meshy.ai`), Claude (`~/.claude.json` and Claude Desktop), and Codex (`~/.codex/config.toml` via `@meshy-ai/meshy-mcp-server`). Keep `MESHY_API_KEY` in user-global or ignored local config only; never create tracked `.mcp.json` or `.codex/config.toml` files with credentials.
- Read-only and diagnostic MCP calls are safe to run freely: credit/usage checks (`get_balance` / `meshy_check_balance`, `meshy_list_usage`), task/model inspection (`get_task` / `meshy_get_task_status`, `list_tasks` / `meshy_list_tasks`, `meshy_list_models`, `download_model` / `meshy_download_model`), and free FDM printability checks (`meshy_analyze_printability`). Prefer these alongside `$debug-figurine-workflow` when checking stuck provider task IDs or expiring Meshy assets.
- Require explicit user confirmation and state expected credit cost before calling any paid or mutating Meshy MCP tool (`meshy_creative_lab`, `image_to_3d` / `meshy_image_to_3d`, `meshy_multi_image_to_3d`, `text_to_3d_*`, `text_to_image` / `image_to_image`, `texture_model` / `meshy_retexture`, `meshy_remesh`, `meshy_repair_printability`, `meshy_process_multicolor`).
- Do not replace repo pipelines with ad-hoc MCP calls: production generation stays behind the server-side adapter in `apps/functions`, repeatable figurine benchmarks stay in `npm run meshy:experiment` (`scripts/meshy/run-standard-figurine-experiment.mjs`), and generated figurines remain body-only with deterministic base/text assembly in `services/print-file-generator`.

## Project Shape

- Web app: `apps/web`, Next.js PWA.
- Current live web deployment: Railway standalone service (`3dprintposters`) serving the live public domain **`https://3dprintyou.com`** (cut over 2026-12-23, Cloudflare proxied CNAME `p0o0ambd.up.railway.app`), configured by root `railway.toml` and connected to the dedicated `app-3dprintyou` Firebase project. Public pages (`/`, `/start`, `/contact`, `/privacy-policy`, `/terms-and-conditions`) are SEO-indexable on `3dprintyou.com`, while private app routes (`/admin`, `/operator`, `/jobs`, `/orders`, `/api`, `/unsubscribe`) and the raw `3dprintposters-production.up.railway.app` host send `X-Robots-Tag: noindex, nofollow, noarchive`.
- Backend orchestration: `apps/functions`, Firebase Cloud Functions 2nd gen on Node.js 22.
- Print-file generator: `services/print-file-generator`, FastAPI service deployed privately on Cloud Run in `app-3dprintyou` (`us-central1`, `https://print-file-generator-afb3b4gh5a-uc.a.run.app`), called by Firebase Functions with GCE metadata OIDC tokens (`apps/functions/src/printFileGeneratorClient.ts`).
- Dedicated Firebase/GCP project: `app-3dprintyou` ("3DPrintYou", migrated 2026-11-23 off the shared `gen-lang-client-0675309660` project).
- Customer email, CRM and the `/contact` and `/unsubscribe` forms: GoHighLevel, in the existing **Texas AI Consulting** sub-account `d2K8peAv7MftCHYvXMjv` (by decision, there is no separate 3DPrintYou sub-account). The app tags contacts and GHL `3DPY – ` workflows send the emails. Production only. Read `docs/GHL_CUSTOMER_ENGAGEMENT.md` before changing order emails, support alerts or those forms.
- Product domains: **`https://3dprintyou.com`** is the live public ordering & marketing domain (`www.3dprintyou.com` 301-redirects to `https://3dprintyou.com/`); `api.3dprintyou.com` is the Cloudflare Worker custom domain for Meshy webhooks; `3dprintposters-production.up.railway.app` remains the noindexed raw Railway service domain; `3dprintposters.com` remains available for the parked poster-relief line.

## Firebase projects

The dev and default aliases target app-3dprintyou-dev. The production alias targets app-3dprintyou. Use an explicit project for all deployments. Local testing uses cloud dev accounts, data, and storage with local Functions, the desktop job listener and real AI providers. See docs/DEPLOYMENT.md.

- Firestore rules in `infra/firebase/firestore.rules` cover ONLY 3DPrintYou / 3DPrintPosters (`jobs`, `orders`, `fulfillmentEvents`, with default-deny for server-only collections `users`, `adminConfig`, `customerContacts`, `ghlSyncTasks`, and job subcollections). SupplyCloset rules have been removed from this file.
- Production Storage bucket: `app-3dprintyou.firebasestorage.app` (`us-central1`).
- Deploy rules from this repo with `npm run firebase:deploy:firestore-rules:dry-run` / `npm run firebase:deploy:firestore-rules:dev` (targets `app-3dprintyou-dev`).
- Legacy project `gen-lang-client-0675309660` (used by SupplyCloset and Texas AI Consulting landing page admin sign-in) now runs SupplyCloset's own Firestore rules again (re-enabled and deployed from `E:\PROJECTS\SupplyCloset\supply-closet\firebase` on 2026-11-23). Never deploy this repo's dedicated `infra/firebase/firestore.rules` to `gen-lang-client-0675309660`.

## Current Business Priority

As of 2026-05-23, the active priority is customer acquisition and business-model proof, not more poster-relief tuning. Build toward a PrintU-like personalized figurine workflow first:

Launch scope was finalized on 2026-08-26 as Chibi-only: `chibi_photo_female` (Chibi female), `chibi_photo_male` (Chibi male), `chibi_female` (Chibi heroic fantasy female), and `chibi_figure` (Chibi heroic fantasy male). `chibi_police` (Chibi Police) joined them on 2026-12-28 by owner approval. Other styles did not meet the owner's launch-quality bar and must remain disabled or admin/R&D-only unless a later reviewed decision explicitly restores them. The implemented Hi3D direct Multi-Image-to-3D styles are not launch offers.

1. User uploads a photo.
2. User chooses figurine style, with MakerWorld PrintU as UX reference: Bobblehead, Chibi, Cartoon, Emoji, or provider-backed equivalents.
3. User chooses posture: Natural pose, Image pose, T-pose, or provider-backed equivalent.
4. Backend generates a 2D figurine proof.
5. User approves the proof/concept.
6. User reaches the page-4 scene/claim/checkout surface.
7. Stripe payment queues the server-side figurine build through `figurineBuild`.
8. Backend generates or imports the standalone 3D figurine through the selected server-side provider boundary for operator/support review. Current workflow docs should decide the provider per style: Meshy Creative Lab powers the Creative Lab/Chibi paths, and Hi3D is the current direct Multi-Image-to-3D provider for Heroic fantasy and Super Hero direct-3D styles.
9. Customer surfaces do not show provider GLBs or print-readiness internals. Checkout is allowed after concept approval for the normal funded-build flow, or through the explicit manual studio-review checkout path after server-confirmed terminal generation.

The old image-to-3D rejection applies only to poster relief. Full 3D reconstruction was wrong for image-plane depth, but may be right for standalone figurines.

## Standard Figurine Experiment Protocol

After each figurine model comparison, update the [figurine model scorecard](research/FIGURINE_PROVIDER_RESEARCH.md#figurine-model-scorecard) with the exact version or alias, task, evidence and grade. Keep vendor benchmarks separate from project results.

Use one runner for future Meshy figurine experiments:

```powershell
npm run meshy:experiment -- -- --experiment-slug exp-00N-short-name
```

The runner is `scripts/meshy/run-standard-figurine-experiment.mjs`. It owns the full experiment path in one file:

1. Source photo.
2. Vertex/Gemini body-only 2D concept.
3. Meshy Image-to-Image multi-view references.
4. Meshy Multi-Image-to-3D.
5. Meshy printability analysis.
6. Local scale/orientation normalization through `services/print-file-generator/scripts/normalize_meshy_artifact.py`.

Outputs land under `.tmp/experiments/meshy/standard/{experimentSlug}-{timestamp}` with stable `input/`, `vertex/`, `meshy/`, and `normalized/` subfolders. The latest run summary is also written to `.tmp/experiments/meshy/standard/latest.sanitized.json`.

Build future experiments by adding or removing stages, flags, or prompt policy inside this standard runner. Do not create another parallel Meshy runner unless the user explicitly asks for a one-off external prototype. Historical runners live under `scripts/meshy/archive/2026-05-26-legacy-runners/` for reproducing old results only; they are not the active experiment protocol.

The provider-generated body should be body-only. Do not ask Vertex/Gemini, Meshy, Hi3D, or another generated-3D provider to create the reusable product base, star details, customer name text, pedestal, platform, or nameplate. The base, text, and final body/base assembly belong in a separate deterministic service inside `services/print-file-generator`.

## Existing Relief Flow

1. User signs in or continues as guest.
2. User uploads one JPG/PNG source image to `uploads/{uid}/{jobId}/source.{jpg|png}`.
3. Web calls `createGenerationJob`.
4. Functions call Vertex/Gemini through the internal provider adapter and store proof output under `generated/{uid}/{jobId}/preview.{png|jpg|webp}`.
5. User approves a proof on `/jobs/{jobId}`.
6. `approveGeneratedImage` calls `PRINT_FILE_GENERATOR_URL` with `masked_depth_detail_blend`, `lithophane_baseline` detail source at `detail_weight: 0.38`, 400px mesh output width, 768px geometry-analysis width, the 5in x 7in image-window / 5.5in x 7.5in physical dimensions, and the production relief settings.
7. The print-file generator writes artifacts under `print-files/{uid}/{jobId}`:
   - `model.stl`
   - `preview.glb`
   - `heightmap.png`
   - `metadata.json`
8. The job page renders the generated `preview.glb`.
9. Checkout is allowed only after the proof is approved and print-file artifacts are generated.

This relief flow is implemented R&D and may remain useful later, but it is not the current customer-acquisition blocker.

## Local End-To-End Testing

Use live Vertex/Gemini generation by default. Do not switch to stubbed AI unless the user asks.

Run three terminals:

```powershell
cd services/print-file-generator
python -m uvicorn app.main:app --reload --port 8089
```

```powershell
npm run firebase:emulators:functions
```

```powershell
npm run dev
```

Firebase Functions runtime config is declared with `defineSecret`, even for deploy-time non-secret values, so deploys do not push local `.env` keys as plain Cloud Run environment variables. Mirror these values in ignored `apps/functions/.secret.local` for local emulator runs and configure the same names as Firebase Functions secrets for deployed runtimes:

```text
AI_PROVIDER_ROUTE=vertex-gemini-direct
APP_STORAGE_BUCKET=app-3dprintyou-dev.firebasestorage.app
PRINT_FILE_GENERATOR_URL=http://127.0.0.1:8089
PUBLIC_APP_URL=http://localhost:3000
VERTEX_PROJECT=app-3dprintyou
VERTEX_LOCATION=us-central1
VERTEX_GCS_BUCKET=...
VERTEX_IMAGE_MODEL=gemini-3-pro-image
VERTEX_MAX_SOURCE_IMAGE_BYTES=8388608
STRIPE_FIGURINE_PAINTED_PRICE_ID=...
STRIPE_FIGURINE_UNPAINTED_PRICE_ID=...
STRIPE_POSTER_PRICE_ID=...
ADMIN_SUPPORT_ALLOWLIST=...
OPERATOR_ALLOWLIST=...
```

Provider credentials also live in ignored `apps/functions/.secret.local` for emulator runs and Firebase Functions secrets for deployed runtimes:

```text
VERTEX_API_KEY=...
MESHY_API_KEY=...
STRIPE_SECRET_KEY=runtime-test-only
```

Keep GHL_API_TOKEN absent in development. Use Stripe sandbox prices in the local Functions config. The dev launcher reads STRIPE_SECRET_KEY from the ignored root .env and requires test mode. The dev webhook uses a separate signing secret in dev Secret Manager.

### Stripe Live Mode & Launch Pricing

Production Stripe is live in app-3dprintyou. Only the live provisioning helper uses STRIPE_LIVE_SECRET_KEY in the ignored root .env. It must never rewrite Functions emulator credentials.

- **Do not create accidental live charges** or switch production secrets back to test mode without explicit owner direction. For dev/test Print Console order testing without real payments, use `$seed-dev-paid-order` (`npm run dev:seed-paid-order -- <jobId>`).
- **Live figurine offers & pricing — Valentine's Day Sale (decided 2026-12-28, see `DECISIONS.md`).** Same sale prices as the launch sale: `painted` (*Painted & finished*) **`$129`** (reg. `$149`) and `unpainted` (*4-color printed, unpainted* — four-color studio 3D print, not bare gray resin) **`$59`** (reg. `$99`), free shipping, through Feb 14, 2027 11:59 pm Central; regular prices return automatically from Feb 15. Order-by dates for Valentine's delivery: painted Jan 23, 4-color Feb 2. The schedule lives in `apps/web/lib/promo.ts` (site copy, prices, countdowns) and is mirrored in `apps/functions/src/figurinePromo.ts` (checkout coupons and delivery note); `test/figurinePromo.test.mjs` fails if they drift.
  - Mechanics: Stripe products carry the **regular** price; `createCheckoutSession` adds coupon `valentines-2027-painted` (-$20) or `valentines-2027-unpainted` (-$40) only inside the window and only when the configured price really is the regular price, so the old `$129` / `$59` price IDs can never be discounted twice. Coupons also expire at the sale end.
  - Live products: `prod_VrEIgnrApB8NW9` (painted) and `prod_VrEIqETdJOu0rW` (unpainted). Released 2026-12-28: live secrets point at the regular prices `price_1UrfoWJMSxLnpBGhJUXK5VgV` (`$149`) and `price_1UrfoWJMSxLnpBGhfQtqcaZu` (`$99`). The old launch prices `price_1UpVpmJMSxLnpBGhxSeub2cL` (`$129`) and `price_1UpVpmJMSxLnpBGhQ6tdeUi3` (`$59`) are no longer bound.
  - Pricing release order (needs owner approval): `npm run stripe:setup-live:dry-run` → `npm run stripe:setup-live` (regular prices, coupons, descriptions, Secret Manager) → redeploy the four Stripe-bound Functions → push `main`.
  - Sandbox: `npm run stripe:setup-sandbox-pricing[:dry-run]` does the same in test mode and points `apps/functions/.secret.local` at the sandbox regular prices.
- **Live webhook:** `we_1UpVr0JMSxLnpBGhJIV80Evz` → `https://stripewebhook-afb3b4gh5a-uc.a.run.app` (`checkout.session.completed`, `checkout.session.expired`).
- **Provisioning helper:** use `npm run stripe:setup-live:dry-run` / `npm run stripe:setup-live` (`scripts/stripe/setup-live-stripe.mjs`) when auditing or updating live figurine Stripe products, prices, webhook, and Secret Manager bindings. Whenever `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, or price ID secrets change in Secret Manager, redeploy all four Stripe-bound Functions (`createCheckoutSession`, `createFallbackFigurineCheckoutSession`, `stripeWebhook`, `adminRefundJob`).

Required print-file generator values belong in the print-file generator process environment or local root `.env`:

```text
HUGGINGFACE_API_KEY=...
```

Required Meshy experiment values belong in the local root `.env` or process environment:

```text
MESHY_API_KEY=...
```

Graphify automation can also use the local root `.env`:

```text
GEMINI_API_KEY=...
GOOGLE_API_KEY=...
```

These values are for local graph refreshes only. Never print or commit them.

The hybrid relief path uses the print-file generator's normal Python dependencies for local Depth Anything V2.

Required web values belong in `apps/web/.env.local`. Keep `NEXT_PUBLIC_USE_FIREBASE_FUNCTIONS_EMULATOR=true` for the hybrid local flow.

The standard Meshy figurine experiment uses live Vertex/Gemini and Meshy by default and can consume paid provider credits. Do not switch it to stubbed generation unless the user asks.

JDK 21+ is installed on this machine, so the full Firebase emulator suite can run locally. Function-only emulator testing remains available for the hybrid dev Firebase flow.

## Implementation Notes

- Keep AI provider calls behind the adapter in `apps/functions/src/aiProvider.ts`.
- Keep the direct Vertex/Gemini route as the MVP default.
- Keep Cloudflare AI Gateway deferred until provider comparison, centralized AI observability, rate limits, or retries become important.
- Keep `services/print-file-generator` as the production print-file boundary. Do not vendor the standalone `E:\PROJECTS\print-file-generator` Flask routes, SQLite project database, browser session state, local CLI flow, TD1 hardware code, or old open-surface mesh topology.
- Current print-file path is the hybrid relief provider: validated image input, separate 5:7 image-window normalizations for a 768px geometry-analysis image and 400px mesh/color output image, geometry-only proof cleanup, Depth Anything V2 semantic depth, SegFormer subject masking with contour smoothing, reduced `lithophane_baseline` in-mask detail, guided-filter bas-relief compression, broader face smoothing, face/forehead pit guarding, closed watertight 139.7mm x 190.5mm mesh with a 127mm x 177.8mm relief window and 6.35mm border, binary STL, image-colored GLB preview, heightmap PNG, metadata JSON, debug PNGs, and printability checks.
- Firestore stores metadata and Storage paths, not binary payloads or signed URLs.
- Use idempotency for job creation, checkout, file handoff, and fulfillment actions.

## Relief Quality Direction

Current status: parked R&D while the PrintU-like figurine path is validated.

- The chosen production relief provider is `masked_depth_detail_blend` with `lithophane_baseline` detail source at `detail_weight: 0.38`.
- The Super Dad generated proof is the MVP north star for the HueForge-like product direction: controlled printable art, smooth stylized human surfaces, clean body volumes, crisp raised text/logos, simple backgrounds, and intentional texture only.
- The customer photo is identity/reference input. The approved generated proof plus style/surface policy should be the manufacturing input.
- Current Phase 3 focus is product geometry and quality tuning: 5in x 7in image relief window, 1/4in border on all sides, intentional frame geometry, edge fade, geometry-analysis cleanup, contour-smoothed subject edges, face smoothing/pit guarding without a nose-specific boost, higher mesh resolution, better GLB preview lighting/material, and surface-intent-aware smoothing/detail gating.
- Default surface policy should be smooth unless explicitly called: skin, scalp/top-of-head, neck, ears, hands, simple clothing, and backgrounds should not inherit rough source/proof texture. Text, logos, graphic edges, panel lines, hair, fabric, and other material textures should keep detail only when intentionally marked.
- Run future experiments as sidecar scripts until reviewed, then promote the chosen path into the real checkout workflow instead of leaving it opt-in.
- Use canonical local inputs from `.tmp/input_image` for future relief comparisons when relevant: `Gemini_Generated_Image_lzneejlzneejlzne.png` and `Profile-Pic-HIMSS.jpg`.
- Keep experiment outputs under ignored local paths such as `.tmp/experiments/{provider}/{jobId}`.
- Full image-to-3D reconstruction providers such as TripoSR, Stable Fast 3D, TRELLIS, SAM 3D Objects, TriplaneGaussian, and Meshy-style providers are rejected for poster relief because they reconstruct standalone objects rather than image-plane depth. They are now valid candidates for the standalone figurine product.
- Nano Banana / Gemini 2.5 Flash Image belongs in proof cleanup and depth-friendly preprocessing, not final STL/GLB geometry generation.

## Security And Secrets

- Keep API keys, Stripe keys, webhook secrets, Cloudflare tokens, and provider credentials out of source and chat.
- Secret-bearing configuration and API surfaces are in scope for analysis: agents may inspect variable names, example env files, config readers, provider adapters, Firebase callable functions, API routes, and service contracts, but must never print, copy, summarize, or move secret values.
- A Hugging Face API key may exist in the local root `.env`; do not print it, commit it, copy it into docs, or move it into tracked files.
- Use Firebase Functions secrets or Secret Manager for deployed runtimes.
- Storage rules should restrict reads/writes by authenticated user path ownership.
- Users cannot directly mark jobs complete, set print artifact paths, create fulfillment orders, or mutate order state.

## Verification

Common checks:

```powershell
npm --workspace apps/functions run build
npm --workspace apps/web run typecheck
python -m pytest tests
npm run firebase:deploy:storage-rules:dry-run
```

Run Python tests from `services/print-file-generator`.

## Documentation

When behavior changes, update the relevant docs:

- `CHANGELOG.md`
- `README.md`
- `DECISIONS.md`
- `PROJECT_STATE.md`
- `CHECKLIST.md` only if the archive/source-of-truth pointer changes
- `docs/DESIGN.md` when the brand, design tokens, type system, landing/hero experience, storyfront funnel, voice/copy, or persuasion principles change
- `docs/PRINT_FILE_GENERATION_WORKFLOW.md`
- `research/FIGURINE_FULFILLMENT_SUPPLY_CHAIN.md` when physical supplier research, quotes, landed economics, samples, pilots, or sourcing decisions

## Imported Claude Cowork project instructions
