# Figurine Provider And PrintU Workflow Research

Date: 2026-05-23
Last updated: 2026-12-20

## Figurine model scorecard

**Meshy Creative Lab is the Chibi baseline.** The owner accepted a 100 mm four-color male print after color corrections. We still need to verify the same result at the 152 mm body target. Hi3D Portrait 2.1 led the direct face comparison. Direct styles remain outside the [Chibi launch catalog](../DECISIONS.md).

Grades apply to the specific task and sample in each row. The letters below are a retrospective assessment from the recorded results, added on 2026-12-20. The original reviews were qualitative. **A** means the owner accepted the physical sample, **B** means useful results with corrections or physical validation still needed, and **C** means the result missed the stated goal. **Ungraded** means the test did not evaluate quality. An untested version has no grade.

### Our tests

| Model or workflow | Task and date | Grade | What we observed | Evidence |
| --- | --- | --- | --- | --- |
| Meshy Creative Lab + Cartoon | 100 mm male Chibi, Nov 2026 | **A** | The owner liked the finished print and support removal. We removed baked lighting before generation, remapped colors and corrected the eyes. | [exp-024 to 026, U1 test 2](FIGURINE_FULFILLMENT_SUPPLY_CHAIN.md#2026-11-24---first-physical-u1-four-color-test-started) |
| Meshy Creative Lab + Cartoon | 75 mm female Chibi, Aug–Nov 2026 | **B** | The owner liked the colors, but the sword broke during support removal and the cape lacked blue. The print was too small. | [exp-021 and 022, U1 test 1](FIGURINE_FULFILLMENT_SUPPLY_CHAIN.md#2026-11-24---first-physical-u1-four-color-test-started) |
| Meshy `latest` (documented as 7.1, version unpinned) | Chibi image-to-3D, Oct 28, 2026 | **B** | Removing five stray triangles left a watertight 150 mm model. Both exports sliced. No physical sample from this run. | [Blender integration test](#2026-10-28-evaluation-meshy-mcp-for-blender) |
| Tripo 3.1 | Image-to-3D, Jul 8, 2026 | Ungraded | 3D AI Studio returned a valid GLB for 60 credits. No recorded likeness or print review. | [Provider test](#2026-07-08-update-hi3d-hitem3d-v21-replaces-meshy-for-direct-multi-image-to-3d), `3daistudio/spike-001` |
| Hi3D / Hitem3D Portrait 2.1 | Heroic face likeness, Jul 2026 | **B** | Won the six-run face comparison. A later close crop preserved identity better but lost the legs. Combining that head with a full body required Blender. | [July tests](../CHANGELOG.md#unreleased---2026-07-08), `hi3d/face-diagnostic/NOTES.md` |
| Hi3D / Hitem3D General 2.1 | Heroic face likeness, Jul 2026 | **C** | Produced a full figure, but the face looked generic on the full-body 4K input. Portrait was preferred. | [July tests](../CHANGELOG.md#unreleased---2026-07-08), `hi3d/face-diagnostic/NOTES.md` |
| Meshy 6 direct | Faithful figure detail, Jul 2026 | **B** | Good detail with a single 2K front view. Repeat runs had similar polygon counts. The style fell short of the launch standard. | [exp-014, 018a/b and 019a](MESHY_SERVICE_IMPLEMENTATION_PLAN.md#experiments-011-019-style-cycle-direct-3d-modes-and-identity-bake-off-2026-07-03) |

### Color and part processing

These tests measure a separate step. A model can produce a good body yet lose eye detail during four-color conversion.

| Tool | Task and date | Grade | Finding | Evidence |
| --- | --- | --- | --- | --- |
| Meshy Cartoon vs Realistic | Four-color conversion, Oct 2026 | **B** Cartoon, Realistic ungraded | Both produced painted 3MFs. Cartoon is our baseline for color boundaries. It simplified the eyes and dropped lip color. | [exp-022](FIGURINE_FULFILLMENT_SUPPLY_CHAIN.md#2026-10-21---snapmaker-u1-and-meshy-color-experiment) |
| Hi3D Multicolor | Same female GLB, Oct 2026 | **C** | Improved mesh closure, but lost facial detail or left jagged eye edges compared with Cartoon. | [exp-023 and 023b](FIGURINE_FULFILLMENT_SUPPLY_CHAIN.md#2026-10-21---live-hi3d-multicolor-comparison) |
| Meshy Auto Split on Meshy 6 | Reduce time and filament for a 152 mm cape figure, Nov 2026 | **C** | The upright split added 32.68 g and nearly three hours. No physical fit test. | [exp-027](FIGURINE_FULFILLMENT_SUPPLY_CHAIN.md#2026-11-26-cape-auto-split-experiment-exp-027) |

### Versions without a recorded figurine test

The two charts from [ByteDance's December 14 Seed3D 3.0 release](https://seed.bytedance.com/en/seed3d_3_0) report evaluator preference for Seed3D, counting half credit for ties. Texture generation and part decomposition measure different capabilities. Neither measures our printed likeness, durability or cost. Our Tripo 3.1 and Meshy `latest` runs above did not test PartGen.

| Model | Our grade | Comparison to run |
| --- | --- | --- |
| ByteDance Seed3D 3.0 | — | First candidate. Compare the same Chibi concept with our Meshy baseline. Check face, sword and cape before testing part separation. |
| Hitem 3.0 / Hi3D v3.0 (chart labels) | — | Repeat the 2.1 face test with the full figure in frame. Record the exact endpoint and preset. |
| Meshy 7.5 | — | Compare texture and eye detail with the October Blender result. |
| Tripo 3.5 | — | Compare with the saved 3.1 GLB using the same input. |
| Rodin 2.5 | — | Review body detail and cape separation independently. |
| Hunyuan3D v3.6 | — | Compare texture fidelity on the Chibi face and costume. |
| Hunyuan3D v3.1 | — | Check part separation and reassembly on the cape. |

### Recording a result

Use one row per version, task and materially different outcome. Record the date, exact model or alias, input and experiment ID, grade, reason and evidence. Local evidence paths above are relative to `.tmp/experiments/`. Keep the result in this file even if a provider download expires.

For head-to-head tests, reuse the same approved body-only concept, views, scale and slicer profile. Record likeness, geometry, color detail, cleanup minutes, generation time, credits and physical defects when available. Distinguish a generated file, a successful slice and an inspected print. Preserve the owner's verdict separately from inferred grades. See [provider evaluation criteria](#provider-evaluation-criteria).

## 2026-10-28 Evaluation: Meshy MCP For Blender

Status: installed and integration-tested locally; useful studio-tool candidate. Physical print quality and operator time savings remain unverified.

Source: Meshy announcement email shared by Elliot on 2026-10-28, titled "Your Meshy API key now works in MCP for Blender", followed by the owner's authorization to install and test. Official references: [Meshy's Blender MCP guide](https://www.meshy.ai/tutorials/blender-mcp-guide), [the integration's Meshy documentation](https://www.mcp-for-blender.com/docs/integrations/meshy), and [Meshy API pricing](https://docs.meshy.ai/en/api/pricing).

Verified in this evaluation:

- Installed the community `mcp-for-blender` package 2.2.6, bundled add-on 1.8 / protocol 15, on Blender 5.1.1. Registered it for Codex with a 600-second tool timeout; preserved the older Blender Lab registration disabled to avoid the shared-port conflict. Telemetry is disabled.
- Imported the existing exp-021 Chibi model with its 4K color texture, set exact 150 mm height, and exported GLB/STL through actual stdio MCP tool calls. The existing STL is one watertight component.
- Generated one new model through the integration's `generate_3d` tool from exp-021's body-only concept, using `latest` (currently documented as Meshy 7.1). Task `01a1830b-5a08-7209-8ca3-d8260cab9484` completed and imported automatically with color, normal, and metallic/roughness textures. Credit balances reconciled to exactly 30 credits consumed; no second generation was submitted.
- The integration's automatic size was 1.7 m tall, so explicit product scaling was still needed. The 150 mm export measures approximately 117.32 x 70.25 x 150 mm. Saved front, three-quarter, and back inspection renders.
- Raw output had 721,815 triangles, including five isolated single-triangle fragments. The main body was watertight. Removed only those five verified fragments through Blender MCP; independently checked the cleaned STL as one watertight, consistently wound component with 721,810 triangles. The cleaned GLB retains all three PBR texture maps.
- Original and cleaned STL both sliced successfully in portable OrcaSlicer 2.4.0 using the stock U1 / 0.20 mm / SnapSpeed PLA profiles. Supports were disabled in that compatibility test; this is not a manufacturing recipe or physical print validation. No printer upload or start occurred.
- Restarted Blender, reopened the saved review scene, and reconnected through MCP successfully. Meshy remained enabled; credentials were loaded from the existing local secret source into process memory, and the scene's API-key field stayed empty. Exact machine setup and artifact paths are in the ignored local startup runbook.

Evidence and review artifacts: `.tmp/experiments/meshy/blender-mcp-2026-10-28/`. This is a one-off external integration evaluation, not another Meshy experiment runner; accompanying product/API experiments should continue through the standard runner.

Assessment: promising for conversational inspection, exact sizing, small cleanup operations, rendering, and export. Next validation is operator review of the saved scene and a properly supported physical sample, including sword/cape fragility and finish. One successful integration test does not establish production quality or measured time savings. No production provider, customer workflow, or launch-scope change has been decided.

## 2026-07-08 Update: Hi3D (Hitem3D v2.1) Replaces Meshy For Direct Multi-Image-to-3D

Elliot judged Hitem3D v2.1 the best current image-to-3D engine for figurine quality (validated manually on MakerWorld, then via API). Provider landscape verified 2026-07-08:

- **Hi3D official API** (`https://api.hitem3d.ai`, docs at `https://docs.hi3d.ai`) exposes General `hitem3dv1.5/2.0/2.1` and Portrait `scene-portraitv1.5/2.0/2.1`. v2.1 resolutions: `1536fast`/`1536pro` (General), `1536profast`/`1536pro` (Portrait). Output formats obj/glb/stl/fbx/usdz; image and multi-view (up to 4) input; multipart upload; Basic-auth token exchange; result URLs expire in 1 hour; 25 credits (~$0.50) and ~7 minutes per v2.1 generation (live-validated twice). This is now the production provider for direct Multi-Image-to-3D styles.
- **3D AI Studio** (aggregator, evaluated first) does NOT expose Hitem3D via API — only Hunyuan 3D, TRELLIS.2, Tripo v3.0/v3.1, and Tripo P1. Tripo v3.1 image-to-3D was live-validated there (60 credits, valid GLB); the account (~1140 credits) remains useful for its mesh tools (convert to STL/3MF at 10 credits, repair, optimize) and as a Tripo/TRELLIS fallback.
- **Hugging Face is not a path**: only Sparc3D research demos (the method behind Hitem3D); production weights are proprietary.
- Meshy is demoted to the Creative Lab workflow plus the selectable rollback provider for direct styles; the Meshy webhook receiver stays parked. Meshy print tooling (repair/remesh/analyze) still works on Hi3D GLBs because it takes a signed `model_url`, not a Meshy task id.

## Executive Decision

Customer acquisition and business-model proof are now the priority. The current poster-relief generator remains valuable R&D, but it should not block a customer-facing MVP while relief quality is still uncertain.

The near-term product should copy the winning shape of MakerWorld PrintU: upload a photo, choose a figurine style, choose posture, generate a 2D proof, generate or import a full 3D figurine, preview it, then collect purchase intent or checkout. If relief or 3D painting remains too hard, the business should use what AI 3D models already do well: standalone stylized figurines and character objects.

Meshy.ai is the first provider to evaluate seriously because it now offers a production API, Meshy-6 image-to-3D, STL/GLB/OBJ/FBX/USDZ/3MF output options, multicolor 3D-printing support, and a public MakerWorld/MakerLab integration.

The better-fit public domain for this pivot is `3dprintyou.com`. Keep `3dprintposters.com` available for the parked poster-relief product line or as a redirect later.

## What PrintU Proves

PrintU is important because it demonstrates a simple consumer mental model:

- A customer does not ask for a technical print file. They ask for "my figurine."
- The workflow is guided: upload image, pick style, pick posture, approve a 2D preview, then generate 3D.
- Styles seen in the user-provided screenshots include Bobblehead, Chibi, Cartoon, and Emoji.
- Posture choices seen in the user-provided screenshots include Natural pose, Image pose, and T-pose beta.
- Third-party coverage of PrintU describes support for JPG/PNG/WEBP/JPEG uploads up to 10 MB, a 2D preview before 3D generation, an integrated editor for bases/name tags/colors/poses, and export for printing.

Sources:

- [3Druck: Bambu Lab MakerLab PrintU](https://3druck.com/en/programs/bambu-lab-makerlab-printu-ki-tool-creates-3d-figures-from-photos-for-3d-printing-25152149/)
- [Stampare in 3D: Bambu Lab MakerLab PrintU](https://stamparein3d.it/bambu-lab-makerlab-printu/)

## Meshy Findings

Meshy is now directly relevant to a PrintU-like business model.

Current useful facts from official Meshy docs and announcements:

- Meshy Image to 3D API supports a `POST /openapi/v1/image-to-3d` task flow.
- Input can be an existing Meshy image-generation task id or an `image_url`; Meshy-6 is available through `ai_model: "meshy-6"` or `latest`.
- Output formats can be requested with `target_formats`; documented values include `glb`, `obj`, `fbx`, `stl`, `usdz`, and `3mf`. Meshy notes that `3mf` must be explicitly requested.
- Returned task objects include downloadable model URLs, thumbnails from multiple angles, texture URLs, status/progress, expiration, and consumed credits.
- Meshy-6 added cleaner geometry, more anatomically correct character/organic shapes, hard-surface improvements, low-poly mode, multi-color printing, and API upgrades.
- Meshy's API page says Pro and higher tiers can use the API, non-enterprise API assets are retained for 3 days, CORS is not supported, and API inputs/generated models are not used for training.
- API pricing on the Meshy API page lists Image to 3D at 20 credits without texture and 30 credits with texture for Meshy-6 models; other models are listed lower. Pricing can change, so verify before implementation.
- Meshy's March 17, 2026 announcement says Meshy Image-to-3D is integrated into MakerWorld MakerLab, can generate print-ready models from a single image in the browser, and can export STL, 3MF, and GLB. It also says Meshy's multicolor workflow maps textures into Bambu AMS-compatible color zones and exports 3MF.
- Local setup now includes `MESHY_API_KEY` in the ignored root `.env` for a paid monthly account. Do not print, copy, or commit the key.
- Meshy webhook setup is currently dashboard-based: official docs direct users to the Meshy API settings page, Webhooks section, and "Create Webhook" button. No documented REST endpoint was found for creating a webhook by API as of 2026-05-23.
- Meshy webhooks require HTTPS and send task status updates to each enabled webhook URL. The project receiver is deployed at `https://api.3dprintyou.com/webhooks/meshy`.
- A real Meshy delivery on 2026-05-23 confirmed Meshy sends `x-meshy-api-webhook-secret-key` and `x-meshy-api-webhook-user-id`; the Worker enforces the secret header and logs only sanitized metadata.
- Test task `019e562e-06ea-7e78-b3e6-98651023fae2` delivered real `PENDING` and `FAILED` webhook events, failed at 15% progress, and reported `0` consumed credits. This proves webhook delivery/security, not provider output quality.
- First successful Meshy Image to 3D task `019e5b9a-97a2-7788-8174-5cbc9913766f` ran on 2026-05-24 from `.tmp/Profile-Pic-HIMSS.jpg`, consumed 30 credits, returned GLB/STL/3MF/pre-remesh GLB plus texture maps, and was downloaded under `.tmp/print-files/meshy/2026-05-24T20-08-40-270Z-019e5b9a-97a2-7788-8174-5cbc9913766f`. The result validates API/download plumbing but not final product quality: Elliot confirmed the GLB opens in Blender, but the raw-photo output is not the intended style; the thumbnail is a bust/torso with truncated arms and no lower body, and basic `trimesh` inspection reported the mesh as not watertight.
- First proof-driven Emoji/avatar Natural pose Meshy task `019e5c65-7b2b-7641-abd6-ed04fb4e3d2e` ran on 2026-05-24 from a generated full-body concept, consumed 30 credits, returned GLB/STL/3MF/pre-remesh GLB plus texture maps, and was downloaded under `.tmp/experiments/meshy/emoji-natural-2026-05-24T23-50-06-305Z`. The result is visually much closer to the intended product because it preserved a complete stylized full body, but Meshy printability analysis task `019e5c69-3d55-76ec-aecf-7cd728e6ed38` returned `error`: not watertight, 125 non-manifold edges, 112 degenerate faces, and 0 holes.
- Local Cloudflare setup is partially sufficient: `CLOUDFLARE_API_TOKEN` verifies and can deploy Workers, but still returns `403` for DNS record and Worker route reads.

Sources:

- [Meshy Image to 3D API docs](https://docs.meshy.ai/en/api/image-to-3d)
- [Meshy API platform and pricing](https://www.meshy.ai/api)
- [Meshy-6 launch](https://www.meshy.ai/blog/meshy-6-launch)
- [Meshy x MakerWorld announcement via PRNewswire](https://www.prnewswire.com/news-releases/how-to-turn-any-image-into-a-full-color-3d-print-in-one-click--meshys-multi-color-printing-powered-by-meshy-6-is-now-live-on-makerworld-302714800.html)
- [Meshy API changelog](https://docs.meshy.ai/en/api/changelog)
- [Meshy webhooks docs](https://docs.meshy.ai/en/api/webhooks)
- [Meshy asset retention docs](https://docs.meshy.ai/en/api/asset-retention)

## Product Strategy Shift

Old near-term strategy:

- Generate controlled poster art.
- Convert approved proof into a 5x7 bas-relief.
- Keep tuning heightmaps, surface intent, and print-file generation until the relief looks product-ready.

New near-term strategy:

- Prove whether customers want personalized AI figurines enough to upload photos and pay.
- Build the customer-facing PrintU-like UI first.
- Use existing AI 3D providers for the hard geometry step instead of making the in-house relief generator the blocker.
- Treat Meshy as the first integration candidate, with MakerWorld/PrintU as the product UX reference.
- Keep relief as a later or alternate product line once the business has demand proof.

## Recommended MVP Flow

1. User signs in or continues as guest.
2. User uploads one source photo.
3. User chooses figurine style: Bobblehead, Chibi, Cartoon, Emoji, or similar.
4. User chooses posture: Natural pose, Image pose, T-pose, or provider-supported equivalent.
5. Backend generates a 2D proof using the current Vertex/Gemini adapter or a provider-specific image-prep route.
6. User approves the 2D proof.
7. Backend sends the approved proof or source image to the selected 3D provider, starting with Meshy.
8. Backend stores provider artifacts such as `model.glb`, `model.stl`, optional `model.3mf`, thumbnails, provider audit, cost, and warnings under user/job scoped Storage paths.
9. Job page shows the generated 3D figurine GLB and readiness/warning state.
10. Checkout collects payment only after the user sees a plausible 3D preview, or the MVP collects lead/preorder intent if fulfillment is still manual.

## Provider Evaluation Criteria

Evaluate Meshy and any alternative provider against:

- Recognizable likeness from one photo or approved stylized proof.
- Strength on stylized figurines, especially bobblehead/chibi/cartoon outputs.
- Pose control or compatibility with natural pose, image pose, and T-pose.
- Downloadable formats: GLB for preview, STL for single-color/manual print validation, and 3MF for multicolor/Bambu workflows.
- Printability after slicing: watertightness, supports, scale, fragile parts, color/material handling, and failed-slice rate.
- Cost per accepted customer preview.
- Latency and retry behavior.
- Commercial-use terms, likeness/privacy constraints, acceptable-use policy, and data retention.
- Whether assets can be retained long enough by downloading them into our Storage immediately.
- Whether provider output is good enough without manual Blender cleanup for the first paid product.

## Verified Webhook State

- Payload URL: `https://api.3dprintyou.com/webhooks/meshy`.
- Hosting: Cloudflare Workers custom domain on `api.3dprintyou.com`; the default `workers.dev` trigger is disabled.
- Authentication: Meshy sends `x-meshy-api-webhook-secret-key`; the Worker compares it with encrypted `MESHY_WEBHOOK_SECRET` and rejects unauthenticated POSTs with `401`.
- Observability: the Worker logs sanitized task summaries and signature-header presence only. It must not log secret values, provider asset URLs, or account/user identifiers.
- Current limitation: the receiver only acknowledges and logs events. It does not yet update Firestore jobs or download Meshy assets into Storage.

## Important Reinterpretation Of Earlier Research

The May 2026 TripoSR/Tripo experiment was rejected for poster relief because full image-to-3D reconstruction created standalone objects instead of image-plane bas-relief depth. That result now becomes a signal in the opposite direction: standalone object reconstruction is exactly the class of model to test for a figurine product.

Do not let older docs that say "image-to-3D is rejected" be read globally. It is rejected for 5x7 poster relief. It is now a candidate path for personalized figurines.

## Risks And Human Decisions

- Product positioning: 3DPrintPosters may need a figurine-first landing page, sub-brand, or renamed offer if "poster" confuses customers.
- Provider dependency: a Meshy-first MVP should keep provider routing server-side so Meshy can be swapped or compared later.
- Legal/privacy: use explicit consent for customer likeness, avoid celebrity/IP/fan-art commercial use, and keep moderation before provider submission.
- Fulfillment: provider output still needs real slicing and physical print validation before paid fulfillment is automated.
- Pricing: credits and subscriptions may change; verify exact economics before committing public price points.
- Customer promise: market the first version as personalized stylized figurines, not exact anatomical or CAD-grade replicas.

## Next Actions

1. Inspect the first successful Meshy GLB/STL/3MF output in Bambu Studio, OrcaSlicer, or equivalent for scale, supports, fragile parts, color handling, repair warnings, and print-time/material estimates.
2. Run additional Meshy or MakerWorld PrintU-style generations with fuller body inputs or approved figurine-friendly 2D proofs, then classify output quality as promising, weak, or not viable.
3. Decide which style/posture options belong in the first customer-facing UI based on actual Meshy/PrintU outputs, not only provider marketing.
4. Create the backend services required by the PrintU-like workflow: figurine job orchestration, source-image validation, 2D concept history/approval, 3D model generation history, readiness, editor configuration, and checkout/preorder eligibility.
5. Add a customer-facing figurine creation UI: style selector, posture selector, 2D proof generation, proof approval, and 3D preview state.
6. Add a server-side generated-3D provider abstraction, with Meshy as the first implementation only if output quality, terms, and economics are accepted.
7. Extend the Cloudflare/Firebase webhook path so accepted Meshy events update Firestore jobs and download provider assets into user/job-scoped Storage before Meshy retention expires.
8. Add an asset-ingestion/readiness path that stores GLB/STL/optional 3MF, thumbnails, provider warnings, and printability status under each job before checkout is allowed.
9. Decide whether launch should be a paid preorder/manual fulfillment path, lead capture, or fully automated checkout.
10. Expand the Cloudflare token permissions enough for DNS record and Worker route reads, or document that dashboard/Wrangler deploy is the supported route-management path.
