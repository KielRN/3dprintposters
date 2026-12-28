---
name: add-figurine-workflow-style
description: Use when adding, mirroring, seeding, or exposing a 3DPrintPosters figurine workflow style such as Chibi, Chibi occupation/costume variants (proofOutfit), Heroic fantasy, Super Hero, Creative Lab, direct Multi-Image-to-3D, or another public/admin style, and when releasing a dev style to production. This skill keeps Functions/Web workflow config parity, hardcoded style lists, storefront cards, reference-image seeding, admin visibility, docs, tests, and provider routing aligned.
---

# Add Figurine Workflow Style

## Overview

Use this skill when the user wants a new style or "the same workflow" cloned to another style, gender, outfit, provider, or reference image. Mirror the proven workflow first; redesign only when the user asks for a different workflow.

A style touches more than the two config mirrors. Several files keep their own hardcoded list of style ids, and a missed one fails without an error: the proof runs down the non-figurine prompt path, the job page shows a raw id, the style page shows the wrong concept count, or a later visibility seed hides a live style. The helper script checks those lists.

## Required Inputs

Identify or infer these before editing:

- Style id and label. Labels are title case since 2026-12-28, for example `chibi_police` and `Chibi Police`.
- Source workflow to mirror, if any.
- Reference image path, if `template_face_swap` is used.
- Proof mode: `generated_options` or `template_face_swap`.
- Proof rendering: `realistic_person` for the photo-driven Chibi family.
- Outfit: for an occupation or costume variant of the photo-driven Chibi flow, use the optional `proofOutfit` field, not a new proof mode or template. Outfits carry no words, numbers, real agency insignia, or weapons.
- 3D workflow: `creative_lab_figure` or `direct_multi_image_to_3d`.
- Direct provider/model when using direct Multi-Image-to-3D: current default is Hi3D `hitem3dv2.1`, with Meshy `meshy-6` as rollback.
- Target: dev only, or owner-approved for production. Production needs the owner's explicit approval.

Price is set per finish (painted or 4-color unpainted), not per style. A new style needs no Stripe or price change.

## Implementation Checklist

1. Read current workflow docs and configs:
   - `docs/Workflows/figurine-and-operator-workflows.md`
   - `docs/Workflows/figurine-style-workflow-contracts.md`
   - `apps/functions/src/figurineWorkflowConfig.ts`
   - `apps/web/lib/figurineWorkflowConfig.ts`
   - `apps/web/components/AdminWorkflowConfig.tsx`
2. Mirror the existing style path before changing behavior:
   - `template_face_swap + creative_lab_figure`: Vertex swaps a template image, then Meshy Creative Lab creates the reviewable concept/build.
   - `template_face_swap + direct_multi_image_to_3d`: Vertex swaps a template image, then the paid build sends that image to Hi3D/Meshy direct.
   - `generated_options + realistic_person + creative_lab_figure`: Vertex creates one internal realistic person render (wearing `proofOutfit` when set), then Meshy Creative Lab makes the single customer concept.
3. Patch both workflow config mirrors in the same pass. Keep ids, labels, prompt constants, proof mode, proof rendering, outfit, generation workflow, provider fields, enabled state, and default ordering aligned. Export the style as a named constant (like `approvedChibiPoliceStyle`) so the seed script imports it instead of copying it.
4. Add the id to every hardcoded style list. The helper reports a miss in any of them:
   - `isFigurineStyle` in `apps/functions/src/figurineWorkflow.ts`. Without it the proof prompt takes the non-figurine path.
   - `styleLabels` in `apps/web/components/JobDetail.tsx`.
   - `cards` in `apps/web/components/storyfront/styleCardContent.ts` and the id list in `styleCardContent.test.ts`.
5. Check the public config. `publicFigurineWorkflowConfig` in `apps/functions/src/figurineWorkflowConfig.ts` copies only listed fields to the storefront. A new style field the storefront reads must be added there; prompts and `proofOutfit` must never be. On 2026-12-28 it dropped `proofRendering`, and every `realistic_person` style page said "Proof options 4" instead of "Concept options 1".
6. Thread any new style field through the job path: `createGenerationJob` in `apps/functions/src/index.ts` passes style fields to `aiProvider.ts`, and `AdminWorkflowConfig.tsx` needs an editor for it.
7. Make the storefront card art. `scripts/storyfront/generate-assets.mjs` has an entry per card (`card-{id}` writing `cards/{id}.webp`) and merges it into `apps/web/public/storyfront/manifest.json`. It runs on Vertex only. Make one card with `node scripts/storyfront/generate-assets.mjs generate --only card-{id}`, then write the WebP and manifest entry with `convert --only card-{id}`.
8. Add a seed script `apps/functions/scripts/seed-{style}-workflow.mjs` that upserts the style into Firestore `adminConfig/figurineWorkflow` (and uploads its reference image, if any). Follow `seed-chibi-police-workflow.mjs`: import the compiled constant from `../lib`, default to `app-3dprintyou-dev`, refuse production without `--allow-production`, and add `seed:{style}` plus `seed:{style}:dry-run` npm scripts that build first.
9. Add tests in `apps/functions/test/figurineWorkflowConfig.test.mjs`: the style mirrors its source, ships with the intended default `enabled`, and the public config keeps or drops each new field as intended.
10. Update `docs/Workflows/figurine-style-workflow-contracts.md` (matrix row and family section), `CHANGELOG.md`, and `PROJECT_STATE.md`. Record a new field or workflow pattern in `DECISIONS.md`.

## Releasing a Style to Production

Only after the owner approves it:

1. Seed production with the style's seed script and `--allow-production`, after a dry run against production.
2. Add the id to `publicLaunchStyleIds` in `apps/functions/scripts/seed-chibi-launch-visibility.mjs`. Otherwise the next run of that script hides the style in production.
3. Add a landing gallery card to `gallery` in `apps/web/components/LandingSections.tsx` with `styleId` set to the style id, and its scene image in `apps/web/public/landing/cards/` (see the `generate-cinematic-scenes` skill). The card shows only while the style is on in that site's live config, so add it for dev styles too.
4. Add the style to the launch scope in `AGENTS.md` (Current Business Priority), `DECISIONS.md`, `docs/ROADMAP.md`, and the contracts matrix (Runtime enabled and Launch columns).
5. Deploy any Functions change to production (needs the owner's approval), then push `main`. The web half ships on push; the Functions half only on deploy.

The code default can stay `enabled: false` with Firestore as the switch, as `chibi_police` does.

## Helper

After edits, run the tripwire:

```powershell
node .agents/skills/add-figurine-workflow-style/scripts/check-workflow-style-surfaces.mjs --style-id chibi_police --label "Chibi Police"
```

Add `--public` for a production style. That also checks the launch visibility seed. Every run checks the landing gallery card. The script checks the config mirrors, the hardcoded lists, the storefront card and manifest, seed scripts, and docs. It does not replace tests or live seed verification.

## Verification

Use the risk-appropriate subset:

```powershell
npm --workspace apps/functions run test:workflow-config
npm --workspace apps/functions run build
npm --workspace apps/web run typecheck
npm --workspace apps/web run test
git diff --check
```

If a seed script is added or changed, run its dry-run command. After live seeding, read back Firestore (and Storage for reference images); a script's exit code alone does not count.

Then check the real flow in dev:

- Open `/start/{id}`. Check the card, label, and "Concept options" count (1 for `realistic_person` and `template_face_swap` styles).
- Run one order end to end: proof, concept approval, sandbox checkout, paid build. Read the Vertex render to confirm the outfit or template came through.
- Local web dev calls the deployed dev Functions unless the Functions emulator is running (`npm run firebase:emulators:functions`). A Functions change has no effect on the page until one of them runs the new code.
- Dev Auth (`app-3dprintyou-dev`) has its own users, separate from production. Grant test roles with `npm run dev:seed-auth-roles -- --admin <email> --user <email>`. A user signs out and back in to pick up new claims.

## Gotchas

- The Functions and Web workflow config files drift easily. Re-read both edited regions before validation.
- If the user says "the same workflow," clone proof mode, proof rendering, generation workflow, provider selection, approval path, and seeding behavior before introducing new abstractions.
- Public style visibility comes from `enabled` and `visibleWorkflowStyles(config)`. Seeds still recompute `visibleStyleCount` from the enabled styles, so a newly enabled style is never cut off by the legacy count.
- `template_face_swap` requires at least one enabled reference image. Missing templates fail proof generation before the 3D provider can help.
- Meshy Creative Lab takes no text prompt. Anything the figurine must wear or hold has to be in the Vertex image it receives.
- All image generation goes through Vertex AI. Never use the Gemini Developer API, AI Studio, or `GEMINI_API_KEY` for proofs or card art.
- Keep generated provider body outputs body-only. Base, name text, and final assembly stay in deterministic print-file services.
