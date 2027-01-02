# Figurine Style Workflow Contracts

Status: current runtime/admin contract aligned with Chibi-only launch visibility as of 2026-12-22.

This document is the compact source of truth for public/admin figurine style behavior. It replaces the former per-style workflow pages, which duplicated fast-moving state and had drifted from the funded-build and storyfront flows.

## Evidence Anchors

- Runtime admin config updated and verified on 2026-12-22: `adminConfig/figurineWorkflow` in Firebase project `app-3dprintyou` (`visibleStyleCount: 4`, Chibi-only public; Super Hero and Heroic fantasy styles preserved as disabled).
- Backend config/defaults/normalizers: `apps/functions/src/figurineWorkflowConfig.ts`.
- Web config/defaults/normalizers: `apps/web/lib/figurineWorkflowConfig.ts`.
- Job creation and approval: `apps/functions/src/index.ts`, callables `createGenerationJob` and `approveGeneratedImage`.
- Paid provider build trigger: `apps/functions/src/figurineBuild.ts`, exported Firestore trigger `onFigurineBuildQueued`.
- Provider adapters: `apps/functions/src/meshyFigurineProvider.ts` and `apps/functions/src/hi3dFigurineProvider.ts`.
- Storyfront customer surfaces: `apps/web/app/start/page.tsx`, `apps/web/app/start/[styleId]/page.tsx`, `apps/web/app/jobs/[jobId]/page.tsx`, `apps/web/app/jobs/[jobId]/home/page.tsx`, and `apps/web/components/storyfront/`.

## Current Runtime Style Matrix

The saved admin config updated on 2026-12-22 has `proofGenerationCount: 4` and `visibleStyleCount: 4`, exposing only the four approved Chibi launch styles publicly. Super Hero (`creative_lab_figure`, `super_hero_figure_female`) and Heroic fantasy (`heroic_fantasy_male`, `heroic_fantasy_female`) remain saved in Firestore and checked-in defaults with `enabled: false` so admins can inspect or re-enable them later without deleting prompts, providers, or reference images.

| Style ID | Public label | Runtime enabled (2026-12-22) | Launch | Proof mode | Proof rendering | 3D workflow | Runtime provider/model | Enabled references | Customer-reviewed concept |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `creative_lab_figure` | Super Hero Figure - Male | No | **No** | `template_face_swap` | None | `direct_multi_image_to_3d` | `hi3d` / `hitem3dv2.1` | 1 | Vertex swapped template image |
| `super_hero_figure_female` | Super Hero Figure - Female | No | **No** | `template_face_swap` | None | `direct_multi_image_to_3d` | `hi3d` / `hitem3dv2.1` | 1 | Vertex swapped template image |
| `chibi_figure` | Chibi heroic fantasy male | Yes | **Yes** | `template_face_swap` | None | `creative_lab_figure` | Meshy Creative Lab | 1 | Meshy prototype concept |
| `chibi_female` | Chibi heroic fantasy female | Yes | **Yes** | `template_face_swap` | None | `creative_lab_figure` | Meshy Creative Lab | 1 | Meshy prototype concept |
| `chibi_photo_male` | Chibi male | Yes | **Yes** | `generated_options` | `realistic_person` | `creative_lab_figure` | Meshy Creative Lab | 0 | Meshy prototype concept |
| `chibi_photo_female` | Chibi female | Yes | **Yes** | `generated_options` | `realistic_person` | `creative_lab_figure` | Meshy Creative Lab | 0 | Meshy prototype concept |
| `chibi_police` | Chibi Police | Yes (since 2026-12-28) | **Yes** | `generated_options` | `realistic_person` + `proofOutfit` | `creative_lab_figure` | Meshy Creative Lab | 0 | Meshy prototype concept |
| `chibi_navy_enlisted` | Chibi US Navy Enlisted | Dev only (since 2026-12-28) | **No** (owner review) | `generated_options` | `realistic_person` + `proofOutfit` | `creative_lab_figure` | Meshy Creative Lab | 0 | Meshy prototype concept |
| `chibi_navy_officer` | Chibi US Navy Officer | Dev only (since 2026-12-29) | **No** (owner review) | `generated_options` | `realistic_person` + `proofOutfit` | `creative_lab_figure` | Meshy Creative Lab | 0 | Meshy prototype concept |
| `chibi_air_force_enlisted` | Chibi US Air Force Enlisted | Dev only (since 2026-12-30) | **No** (owner review) | `generated_options` | `realistic_person` + `proofOutfit` | `creative_lab_figure` | Meshy Creative Lab | 0 | Meshy prototype concept |
| `chibi_air_force_officer` | Chibi US Air Force Officer | Dev only (since 2026-12-31) | **No** (owner review) | `generated_options` | `realistic_person` + `proofOutfit` | `creative_lab_figure` | Meshy Creative Lab | 0 | Meshy prototype concept |
| `chibi_marine_enlisted` | Chibi US Marine Enlisted | Dev only (since 2027-01-01) | **No** (owner review) | `generated_options` | `realistic_person` + `proofOutfit` | `creative_lab_figure` | Meshy Creative Lab | 0 | Meshy prototype concept |
| `heroic_fantasy_male` | Heroic fantasy male | No | **No** | `template_face_swap` | None | `direct_multi_image_to_3d` | `hi3d` / `hitem3dv2.1` | 1 | Vertex swapped template image |
| `heroic_fantasy_female` | Heroic fantasy female | No | **No** | `template_face_swap` | None | `direct_multi_image_to_3d` | `hi3d` / `scene-portraitv2.1` | 1 | Vertex swapped template image |
| `emoji_avatar` | Emoji Avatar | No | **No** | `generated_options` | None | `creative_lab_figure` | Meshy Creative Lab if enabled | 0 | Vertex proof options unless changed |

The live `adminConfig/figurineWorkflow` docs in `app-3dprintyou` and `app-3dprintyou-dev` expose the five **Launch: Yes** Chibi rows publicly, while keeping non-launch styles disabled/admin-only without deleting their historical IDs, reference images, or provider implementation. Checked-in defaults enable the original four; `chibi_police` ships disabled in code (tested) and is switched on only by its Firestore seed. Use `npm --workspace apps/functions run seed:chibi-launch-visibility:dry-run` / `seed:chibi-launch-visibility` to inspect or reapply Chibi-only public visibility; its `publicLaunchStyleIds` includes `chibi_police` since 2026-12-28. `npm --workspace apps/functions run seed:chibi-police-workflow[:dry-run]` upserts the style itself; it defaults to `app-3dprintyou-dev` and refuses production without `--allow-production`.

## Launch Catalog Decision

The complete launch catalog is:

1. **Chibi female** — `chibi_photo_female`
2. **Chibi male** — `chibi_photo_male`
3. **Chibi heroic fantasy female** — `chibi_female`
4. **Chibi heroic fantasy male** — `chibi_figure`

The owner rejected the other tested style results because they did not meet the launch-quality bar. Direct Heroic fantasy, Super Hero, faithful/realistic, Emoji, and any other variants are non-launch unless a later reviewed decision explicitly restores them.

## Common Customer Contract

1. `/start` shows the style gallery from the visible workflow config.
2. `/start/[styleId]` collects sign-in/account creation, name/sign text, source photo, and style-specific copy through `ProjectPageView`, `AuthPanel`, and `UploadPanel`.
3. `createGenerationJob` creates the job, stamps workflow/provider metadata, records `generationState`, and runs the pre-payment concept path.
4. `/jobs/[jobId]` shows the customer-reviewable concept only.
5. `approveGeneratedImage` is approval-only for figurines. It records `approvedImagePath` and sets `checkoutEligibility: { eligible: true, reason: "concept_approved" }`.
6. `/jobs/[jobId]/home` is the scene/claim/checkout page. Scene renders are presentation garnish and never gate checkout.
7. Stripe payment stamps `figurineBuild: queued` for normal paid figurine jobs.
8. `onFigurineBuildQueued` claims `queued -> running` and runs the selected Meshy/Hi3D provider build server-side.
9. Provider GLBs, print-readiness, build failures, and fulfillment state are operator/support surfaces. Customers do not see figurine GLBs or `figurineBuild` internals.

Manual studio review is the exception path: server-confirmed terminal generation can use `/jobs/{jobId}/manual-checkout`, and paid manual-review orders do not queue provider generation until an operator supplies a reviewed concept and releases it.

## Family Contracts

### Template Face Swap + Creative Lab

Styles: `chibi_figure`, `chibi_female`.

- The first enabled admin reference image is the fixed style template.
- `chibi_female` uses the single approved V3 template `chibi-heroic-fantasy-female-v3` from `admin/workflow-style-references/chibi_female/chibi-heroic-fantasy-female-v3.png`. Its prompt preserves the royal-blue cape, plain blue diamond chest emblem, unstriped white skirt with only the gold belt, upright swept-guard sword, chibi proportions, toy materials, and full-body framing while changing only customer facial identity.
- Vertex/Gemini edits that template with the customer's face/head identity.
- Meshy Creative Lab prototype turns the swapped image into the single customer-reviewed concept.
- Approval records the Meshy concept.
- The paid build continues from the stored Creative Lab prototype task.
- The 2026-08-26 paid `chibi_female` V3 validation proved that this route can preserve the approved design through face swap, Creative Lab prototype, and 3D build. Its normalized outputs remain operator-review-only because Meshy found 309,928 degenerate faces and local normalization found 70,476 boundary/non-manifold edges; topology repair plus slicer/physical review is required before print-ready status.

### Realistic Person Cleanup + Creative Lab

Styles: `chibi_photo_male`, `chibi_photo_female`, `chibi_police` (public since 2026-12-28), and `chibi_navy_enlisted`, `chibi_navy_officer`, `chibi_air_force_enlisted`, `chibi_air_force_officer` and `chibi_marine_enlisted` (dev only, awaiting owner review).

- There is no admin template/reference image.
- Vertex/Gemini creates one internal realistic full-body cleanup render from the customer photo.
- An optional `proofOutfit` (editable in `/admin` Workflow Controls as **Outfit**) replaces the customer's own clothing in that render. `chibi_police` uses it for a plain navy police uniform with no lettering, numbers, agency insignia, or firearm. `chibi_navy_enlisted` (men only) uses it for the Navy enlisted Service Dress Blue jumper, black neckerchief and white hat, with plain sleeves, generic ribbon bars, and no lettering, seals, anchors, eagles, or other branch insignia; `seed-chibi-launch-visibility.mjs` keeps it public in dev only (`devReviewStyleIds`). `chibi_navy_officer` (men only) uses it for the Navy officer Service Dress Blue double-breasted coat with six gold buttons, white shirt and black tie, and the white-topped combination cap, with two plain gold sleeve stripes, a plain round cap badge, generic ribbon bars, and no lettering, seals, anchors, eagles, stars, or other branch insignia; it is also a dev-review style. `chibi_air_force_enlisted` (men only) uses it for the Air Force enlisted service dress coat (single-breasted, three silver buttons), light blue shirt and blue tie, and the plain flight cap, with plain three-stripe sleeve chevrons, bare lapels, generic ribbon bars, and no lettering, seals, wings, eagles, stars, or other branch insignia; it is also a dev-review style. `chibi_air_force_officer` (men only) uses it for the Air Force officer service dress coat (single-breasted, three silver buttons, shoulder epaulets), light blue shirt and blue tie, and the peaked officer service cap, with a plain two-bar rank stand-in on each epaulet, the thin blue sleeve braid, bare lapels, a plain round cap disc, generic ribbon bars, and no lettering, seals, wings, eagles, stars, visor clouds, or other branch insignia; it is also a dev-review style. `chibi_marine_enlisted` (men only) uses it for the Marine Corps enlisted Blue Dress uniform at sergeant rank (midnight blue standing-collar coat with seven plain gold buttons and red piping, white web belt with a plain buckle plate, sky blue trousers with the scarlet stripe, white frame cap with a blank front), with plain gold-on-red three-stripe chevrons, a bare collar, generic ribbon bars, and no lettering, seals, eagles, globes, anchors, crossed rifles, or other branch insignia; it is also a dev-review style. Styles without it keep the customer's clothing, and their prompt is byte-identical to before. Meshy Creative Lab receives only the image, so the outfit must come from the Vertex render.
- The customer does not review the internal cleanup render.
- Meshy Creative Lab prototype performs the Chibi stylization and creates the single customer-reviewed concept.
- Approval records the Meshy concept.
- The paid build continues from the stored Creative Lab prototype task.

### Template Face Swap + Direct Multi-Image-to-3D

Deferred non-launch styles: `creative_lab_figure` as Super Hero Figure - Male, `super_hero_figure_female`, `heroic_fantasy_male`, `heroic_fantasy_female`.

- The first enabled admin reference image is the fixed style template.
- Vertex/Gemini edits that template with the customer's face/head identity.
- The swapped image is both the customer-reviewed concept and the later direct-3D input.
- Approval records the swapped concept.
- If exercised in R&D/admin flows, the paid build calls the job-stamped direct provider/model. Hi3D is the current runtime provider for these deferred direct styles, and Meshy `meshy-6` remains the admin-selectable rollback provider.

## Change Rules

- Do not add another long per-style workflow page for routine style additions.
- Update this matrix when a style becomes public, changes proof mode, changes provider/model, or changes customer-visible concept behavior.
- Update `docs/Workflows/figurine-and-operator-workflows.md` only when the overall customer/operator flow changes.
- Update `DECISIONS.md` for durable product or architecture decisions, not for every seed-data refresh.
- Use `.agents/skills/add-figurine-workflow-style`, `.agents/skills/edit-figurine-workflow-prompts`, or `.agents/skills/debug-figurine-workflow` for repeated workflow work.
