# Style Addition Map

Use this reference when adding or mirroring a figurine style.

## Code Surfaces

Config mirrors:

- `apps/functions/src/figurineWorkflowConfig.ts`: backend schema/defaults/normalizers, the exported style constant, and `publicFigurineWorkflowConfig` (the fields the storefront receives).
- `apps/web/lib/figurineWorkflowConfig.ts`: browser mirror of config/defaults/normalizers.

Hardcoded style lists:

- `apps/functions/src/figurineWorkflow.ts`: `isFigurineStyle` allow-list. It routes the proof prompt and the paid build.
- `apps/web/components/JobDetail.tsx`: `styleLabels` for the job page.
- `apps/web/components/storyfront/styleCardContent.ts` and `styleCardContent.test.ts`: `/start` card copy and banner title.
- `apps/functions/scripts/seed-chibi-launch-visibility.mjs`: `publicLaunchStyleIds`, for production styles only.
- `apps/web/components/LandingSections.tsx`: landing `gallery`. Each card has a `styleId` and shows only while that style is on in the live config.

Job path for a new style field:

- `apps/functions/src/index.ts` (`createGenerationJob`) passes style fields to `apps/functions/src/aiProvider.ts`, which builds the Vertex prompt.
- `apps/web/components/AdminWorkflowConfig.tsx`: admin prompt mode, 3D workflow, provider selectors, visibility, reference images, and editors such as **Outfit** for `proofOutfit`.

Assets and seeding:

- `scripts/storyfront/generate-assets.mjs`: Vertex card art, written to `apps/web/public/storyfront/cards/{id}.webp` and `apps/web/public/storyfront/manifest.json`.
- `apps/web/public/landing/cards/`: landing gallery images.
- `apps/functions/scripts/seed-*-workflow.mjs` plus `seed:*` npm scripts in `apps/functions/package.json`: upsert the style, upload reference images, guard production.

Other:

- `apps/functions/src/jobCost.ts`: provider cost classification when the workflow/provider affects operator spend.
- `apps/functions/test/figurineWorkflowConfig.test.mjs`: default, mirror, and public-config tests.
- `docs/Workflows/figurine-and-operator-workflows.md`: overall customer/operator flow.
- `docs/Workflows/figurine-style-workflow-contracts.md`: compact runtime style matrix and family contracts.

## Style Families

- Chibi face-swap Creative Lab: `template_face_swap` plus `creative_lab_figure`.
- Chibi photo Creative Lab: `generated_options` with `proofRendering: realistic_person` plus `creative_lab_figure`. Occupation and costume variants add `proofOutfit` (`chibi_police`).
- Heroic/Super Hero direct: `template_face_swap` plus `direct_multi_image_to_3d`, default Hi3D provider/model unless the task explicitly selects Meshy rollback.

## Done Means

The style is not done until code mirrors, hardcoded lists, the public config, storefront card, admin visibility, seed behavior, docs, and tests all agree, and one dev order has run end to end. If live seeding is part of the request, verify Storage and Firestore, not just the script exit code.
