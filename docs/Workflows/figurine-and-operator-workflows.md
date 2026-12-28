# Figurine And Operator Workflows

Status: current implementation map with launch-scope overlay as of 2026-08-26.

This document explains the current app workflows in plain language. It focuses on what the customer sees, where proof generation happens, how the style choices change the backend path, which Vertex/Gemini and generated-3D provider calls are used, and what the operator/admin consoles control.

Rendering note: these are live Mermaid diagrams. VS Code 1.121 and newer can render them with the built-in Markdown preview, without a Mermaid extension. Exact routes, Storage paths, callable names, and endpoint names are kept in the text around each diagram.

Local studio printing is a separate operator workflow documented in
[Snapmaker U1 Connection And Printing](../SNAPMAKER_U1_OPERATIONS.md). As of
2026-10-24, local slicing/upload/start has been exercised for an accessory
plate; the app does not automatically dispatch orders to the U1. This does not
establish figurine print readiness or change customer checkout eligibility.

## Quick Answer

Proof generation is the 2D image/concept stage. It happens before any paid provider 3D build. In the funded-build flow, figurine 3D asset generation runs after Stripe payment unless the job is on the manual studio-review fallback path, where an operator must release a reviewed concept before the existing build queue starts.

In the generic generated-options figurine path without a Creative Lab concept gate:

1. Customer uses `/start`.
2. Customer creates or signs into an email/password account.
3. Customer uploads a JPG/PNG source photo.
4. Customer chooses a visible style from the workflow config.
5. The browser uploads the source photo to Firebase Storage under `uploads/{uid}/{jobId}/source.{jpg|png}`.
6. The browser calls the Firebase callable `createGenerationJob`.
7. `createGenerationJob` records `generationState`, reads the admin workflow config, builds the proof prompt, attaches the customer image and any enabled style reference images, and calls Vertex/Gemini through `apps/functions/src/aiProvider.ts`.
8. Vertex/Gemini writes one to four 2D proof images under `generated/{uid}/{jobId}/`.
9. Customer lands on `/jobs/{jobId}` and reviews proof cards.
10. Customer approves a proof/concept.
11. The browser calls `approveGeneratedImage`.
12. `approveGeneratedImage` records the approved concept for figurines; it does not call Meshy or Hi3D.
13. Customer continues to the page-4 claim/checkout surface.
14. Stripe `checkout.session.completed` stamps `figurineBuild: queued` for normal paid figurine jobs, and `onFigurineBuildQueued` runs the selected provider path behind the server-side adapter.
15. Operator/support surfaces handle the generated 3D package, print readiness, and fulfillment state.

The style-specific concept contracts now live in one compact matrix: [Figurine Style Workflow Contracts](./figurine-style-workflow-contracts.md). Use that document for current style IDs, labels, proof modes, providers, and which image the customer reviews.

Current funded-build note: for chibi styles, approval claims the reviewed concept. The paid build later continues from the stored prototype task through the guarded post-payment build queue.

Generation recovery path:

- `createGenerationJob` updates `generationState.state`, `stage`, `startedAt`, `lastProgressAt`, `completedAt`, `failureCode`, and a customer-safe `publicMessage`.
- `reconcileStaleGenerationJobs` moves abandoned figurine generations into a terminal personal-studio-review state after the documented runtime plus grace period.
- `/jobs/{jobId}/manual-checkout` calls `createFallbackFigurineCheckoutSession` only for server-confirmed terminal figurine jobs owned by the signed-in customer.
- Fallback orders use `fulfillmentMode: "manual_proof_required"`. Stripe payment opens support/operator work and does not queue `figurineBuild`.
- Operators release a reviewed concept through `operatorUpdateFulfillment` action `release_manual_proof`; that stamps `approvedImagePath` and queues the existing guarded figurine build once.

The important split:

- Vertex/Gemini creates 2D customer-reviewable proof images or internal cleanup renders, depending on the selected workflow.
- Meshy Creative Lab or the selected direct generated-3D provider creates 3D model artifacts after payment, or after an operator releases a reviewed concept for manual studio-review orders.
- The print-file generator assembles deterministic product parts such as the reusable base and customer name sign.

## Workflow 1: Workflow Controls Configure The Public Flow

The `/admin` page is titled `Operator console`, but it has two tabs:

- `Support jobs`: admin/support triage.
- `Workflow controls`: public style and proof-generation settings.

Workflow controls save the config at `adminConfig/figurineWorkflow`. The public `/start` page reads that config through `getFigurineWorkflowConfig`.

```mermaid
%%{init: {"flowchart": {"htmlLabels": false}} }%%
graph LR
  A["Admin opens admin page"] --> B["Workflow controls tab"]
  B --> C["Set proof count and base prompt"]
  B --> D["Edit styles and reference images"]
  D --> E["Choose proof mode"]
  D --> F["Choose 3D workflow"]
  C --> G["Save workflow config"]
  E --> G
  F --> G
  G --> H["Customer start page uses visible styles"]
```

Plain meaning:

- `Proof options` controls how many 2D proof images Vertex/Gemini should try to make. Current max is 4.
- `Base proof prompt` is the common instruction for generated figurine proofs.
- Each style has its own prompt and can be public or hidden.
- Each style chooses a proof mode and a 3D workflow.
- Reference images are admin-owned style/template images. They are not customer uploads.

Important current limitation:

- Posture is not exposed as a public picker yet. Current figurine jobs are stored as `postureMode: "natural"`, and the Vertex figurine prompt asks for a natural standing pose.

## Workflow 2: Customer Upload And Proof Generation

This is where "proof generation" comes in.

```mermaid
%%{init: {"flowchart": {"htmlLabels": false}} }%%
graph LR
  A["Customer opens start gallery"] --> B["Chooses style"]
  B --> C["Project page uploads source image"]
  C --> D["Create generation function runs"]
  D --> E["Prompt plus images sent to Vertex Gemini"]
  E --> F["2D proof images are saved"]
  F --> G["Customer job page shows proof cards"]
```

Plain meaning:

- `/start` is the style gallery.
- `/start/{styleId}` is the project page where the customer signs in, uploads the source image, and starts generation.
- `createGenerationJob` always owns the pre-payment concept path. Direct/generic generated-options paths store Vertex/Gemini proof images for review; Creative Lab concept-gate styles also call Meshy prototype before the customer reviews the final concept.
- The customer sees the reviewable concept on `/jobs/{jobId}`.

Vertex/Gemini details:

- Provider route: `vertex-gemini-direct` by default.
- Default image model in code: `gemini-3-pro-image`.
- Runtime override: `VERTEX_IMAGE_MODEL`.
- Endpoint shape: Vertex Express `:generateContent` under `https://aiplatform.googleapis.com/v1`, with the `VERTEX_API_KEY` API key. The host is fixed in code. Every image call uses Vertex AI and records route `direct-gcp-vertex-gemini-express`. Nothing calls the Gemini Developer API (`generativelanguage.googleapis.com`, AI Studio Prepay). See `DECISIONS.md`.
- Request parts: prompt text, the customer source image, then any enabled admin reference images.
- Output size: callers that pass `imageConfig` (template face swap with `imageSize: "2K"` plus the template aspect, and flat lighting with an aspect only) send it as `generationConfig.imageConfig` with JPEG output. 4:5 at 2K returns 1856x2304. Calls without `imageConfig` keep the original request body.
- Response expected: image output plus optional text/model metadata. `gemini-3-pro-image` first returns interim draft images (`thought: true`, about 1K). `extractGeneratedImage` takes the last non-thought image, which is the final render.

Proof image storage:

- Single proof: `generated/{uid}/{jobId}/preview.{ext}`
- Multiple proofs: `generated/{uid}/{jobId}/preview-1.{ext}`, `preview-2.{ext}`, etc.

## Workflow 3: Style-Specific Concept Paths

The current style matrix is [Figurine Style Workflow Contracts](./figurine-style-workflow-contracts.md). This overview only records the shared shape.

```mermaid
%%{init: {"flowchart": {"htmlLabels": false}} }%%
graph LR
  A["Customer uploads photo"] --> B["createGenerationJob"]
  B --> C["Vertex/Gemini concept input"]
  C --> D["Creative Lab prototype concept"]
  C --> E["Direct-3D input concept"]
  D --> F["Customer approves concept"]
  E --> F
  F --> G["Checkout eligible"]
  G --> H["Stripe payment"]
  H --> I["onFigurineBuildQueued"]
  I --> J["Operator-only provider GLB and fulfillment state"]
```

Plain meaning:

- `template_face_swap` means Vertex/Gemini edits the first enabled admin template image with the customer's identity.
- The `chibi_female` template-face-swap path uses the approved V3 blue-cape, plain-diamond, unstriped-skirt, upright-sword template and keeps its existing Meshy Creative Lab concept/build route.
- `generated_options` with `proofRendering: realistic_person` means Vertex/Gemini creates one internal realistic-person cleanup render before Meshy Creative Lab. The customer does not review that internal render.
- `creative_lab_figure` means Meshy Creative Lab prototype creates the customer-reviewed concept, and the paid build later continues from the stored prototype task.
- `direct_multi_image_to_3d` means the customer-reviewed swapped image is the later direct provider input. Hi3D remains the runtime provider for deferred admin/R&D direct styles, with Meshy `meshy-6` still available as the admin rollback provider; direct styles are excluded from the 2026-08-26 launch catalog.
- Customers see the 2D concept and the page-4 scene/claim surface. Provider GLBs and print-readiness stay operator-only.
- `template_face_swap` styles require at least one enabled admin reference image. If a style has no enabled template image, proof generation fails before Meshy or Hi3D is called.

## Workflow 5: Named Base And Body/Base Assembly

This is the deterministic product-package path. Under the funded-build inversion, customer sign text can be saved and the named-base artifact can be generated before payment, but body/base assembly waits until a provider body GLB exists after the paid build.

```mermaid
%%{init: {"flowchart": {"htmlLabels": false}} }%%
graph LR
  A["Customer enters sign text"] --> B["Print-file generator creates named base"]
  B --> C["Customer approves concept and pays"]
  C --> D["Provider body GLB is built"]
  D --> E["Generator assembles body and base"]
  E --> F["Operator reviews print readiness"]
```

Plain meaning:

- Meshy or Hi3D is responsible for the body/figurine model, depending on the style contract.
- The reusable base, customer name, and body/base placement are deterministic print-file-generator work.
- Assembly is an operator/fulfillment concern and does not gate customer checkout by itself.

Current print-file generator endpoints:

- `/v1/figurine/named-base`
- `/v1/figurine/assemble`

Assembly output path:

`print-files/{uid}/{jobId}/figurine/assembled/{assemblyId}/`

## Workflow 6: Print-Readiness Tooling Review

This is the operator/review surface for generated print-tooling artifacts.

The page is `/jobs/{jobId}/print-readiness`. Operators usually reach it from `/operator` with `?operator=1`.

```mermaid
%%{init: {"flowchart": {"htmlLabels": false}} }%%
graph LR
  A["Operator opens print readiness page"] --> B["Operator reviews assembly"]
  B --> C["Run print tooling"]
  C --> D["Meshy analyze repair remesh analyze"]
  D --> E["Tooling results are saved"]
  E --> F["Human review remains required"]
```

Plain meaning:

- Print tooling is not the same as the customer preview.
- Operator review uses the original/generated provider assets. The customer storyfront surface does not display provider GLBs.
- Repair/remesh outputs are for operator review, Blender/slicer checks, and future fulfillment decisions.
- The current UI shows assembled original, repaired GLB, remeshed GLB, remeshed STL status, warnings, and approximate provider cost.

Meshy print-tooling endpoints:

- `/print/analyze`
- `/print/repair`
- `/remesh`

Current review rule:

- These fields do not gate customer checkout by themselves. `figurinePreview.printReadiness` remains `needs_review` until a later explicit fulfillment decision changes the operator review rule.

### Production changes requested on 2026-11-26

The owner accepted the four-inch U1 sample and selected a 152 mm upright body (about six inches) with the base adding height. The following changes are required for supplier release.

1. **Review each Meshy return.** Persist each returned image, model variant, texture and painted print file in job-scoped storage. Record its provider task, role, immutable file revision and upstream revision. Show the operator all files on the print-readiness page alongside the approved concept. Record approval or rejection, operator, time and any correction notes per file. A retry that returns identical bytes preserves the decision. A replacement file starts a new review and invalidates dependent releases.
2. **Make approval actionable.** A rejected file goes back for correction. A pending or rejected revision cannot be used for the next manufacturing step. The operator selects the approved model and color assets for the order. Keep the customer's existing concept approval and funded checkout flow.
3. **Measure the actual delivery file.** The current Python assembly scales the body to 150 mm and creates an editable clearance above the base. Set the production body target to 152 mm, keep the base at its designed dimensions and account for the intended contact position when measuring finished height. Preserve colors and re-open the exported package with its units and scene transforms applied. Record the target, measured body and overall XYZ dimensions, units and checksum. Regenerate an old or incorrectly sized export before handoff.
4. **Release one unambiguous supplier package.** The current operator acceptance builds a ZIP that can include source models and review previews. Build the supplier download from the approved production revision. Include the color assets required by the chosen process, dimensioned job sheet and instruction to import at 100% scale. Enforce matching review, size and revision on the server at bundle creation, download and production start. Review originals stay available in the studio.
5. **Carry the tested process into the right manufacturing route.** For four-filament jobs, integrate the flat-lighting pass and cartoon Multi-Color Print conversion into the server-side Chibi workflow. Have the operator review color boundaries, eyes, filament assignments and support placement for each figure. For full-color resin services, package the approved textured model in the supplier's accepted format. On the customer size display, identify the 152 mm body and explain that the base adds height.

Acceptance test: exercise the normal paid job in the Print Console, reject a bad color return, approve its corrected revision, then unpack the supplier ZIP and independently measure the 152 mm upright body and the larger overall assembly. Check the textures or painted regions after re-import and compare the supplier's size readback with the job sheet. Attempt release with a historical 100 mm file and again after replacing an approved file. Both attempts should be blocked until the current revision passes.

Implemented locally on 2026-11-27:

- Print readiness exposes immutable `manufacturingArtifacts` revisions, SHA-256-bound approve/reject decisions and review history. Required source images/textures must be approved; rejected unused variants may remain in the studio. Operators can upload corrected body GLBs or paint-only 3MF revisions; replacements require review and invalidate dependent release.
- The assembly service exports a separate textured `supplierGlb`, uses a 152 mm body with no review gap, and reopens the actual file to measure body/overall dimensions. Supplier GLB is meter/Y-up; manufacturing dimensions are mm/Z-up. The base retains its designed size.
- The U1 action starts a 10-credit Meshy cartoon/four-color conversion; further checks poll the same task. Unknown submissions require support reconciliation, never automatic resubmission. Normalization compares the reopened painted 3MF geometry to its approved supplier reference and measures the matched/classified body faces. Surface-preserving retessellation is supported by a full symmetric adaptive 0.25 mm surface bound; body height must remain within 0.05 mm of 152 mm. Changed shape/body proportions require a new reviewed body assembly. Raw returned files remain reviewable/correctable when normalization fails.
- The supplier ZIP contains one selected production file and its dimensioned job sheet. Download tickets expire after 60 seconds, are single-use, and recheck live reviews; production start uses the same gate. Studio originals are separate. Accepting a figurine no longer builds the old mixed ZIP. Legacy repair/remesh actions are retired; historical files remain reviewable.
- New Chibi builds run flat lighting before a fresh Meshy prototype/build. A prototype generated from different pixels is not reused for that build. Existing completed models are not silently regenerated.
- If flat lighting fails (a Vertex error, for example), the paid build does not fail. It continues from the original approved image, and from the stored prototype when there is one, the same path builds took before flat lighting existed. The job records `figurineGeneration.flatLighting.status: "fallback_original_image"` with the error, and Functions logs show `outcome: "fallback_original_image"`. The operator should check four-color conversion more carefully on those jobs.

Deployment and owner browser/visual validation remain separate from local implementation. For U1 review, inspect eyes, color boundaries, actual filament assignments and support placement in the slicer before approving the painted file; package release does not start the physical printer.

Local verification on 2026-11-27: 129 backend unit tests, two Firestore/Storage emulator integration tests, 26 web tests and 93 Python tests passed; one Python quality-gate test was skipped. Browser smoke used a synthetic job and an emulator-only operator account to exercise rejection/approval, supplier release, ZIP download and revocation/disabled production controls. No paid browser action or physical print was invoked. The historical Meshy body-only 809,424-face conversion also passed full geometry proof at 152.0 mm; the new body-plus-base live conversion, visual quality and supplier readback remain owner release checks.

## Workflow 7: Operator Fulfillment Console

The `/operator` page is the print console for paid jobs and production movement.

```mermaid
%%{init: {"flowchart": {"htmlLabels": false}} }%%
graph LR
  A["Operator opens operator page"] --> B["Job list loads"]
  B --> C["Operator selects job"]
  C --> D["Accept paid job"]
  D --> E["Download bundle and start production"]
  E --> F["Print paint or ship"]
  C --> G["Reject for printing"]
  G --> H["Support note opens"]
```

Plain meaning:

- `/operator` is not where proof prompts are edited.
- It is where paid/production jobs move through fulfillment.
- It also links to the customer-style preview page and the print-readiness review page.
- Opening the console authorizes through `listOperatorJobs` and returns the first 50 server-ordered rows in the same request. Tabs retain their loaded rows while refreshing, and additional rows use a cursor-backed `Load more` request.

Current operator actions:

- Accept job.
- Download or inspect print bundle/files.
- Start production.
- Toggle painted jobs between printing and painting.
- Mark shipped with carrier and tracking number.
- Reject for printing, which also opens a support note.

## Current Style Matrix

Use [Figurine Style Workflow Contracts](./figurine-style-workflow-contracts.md) for the current runtime style matrix. Keep style IDs, labels, proof modes, providers, and reference-image counts there so this overview does not become a second stale copy.

## Prompt And Endpoint Summary

### Vertex/Gemini

Where: `apps/functions/src/aiProvider.ts`

Used for:

- 2D proof generation.
- Template face-swap proof generation.

Current model behavior:

- Code default: `gemini-3-pro-image`.
- Runtime override: `VERTEX_IMAGE_MODEL`.
- Route metadata: `direct-gcp-vertex-gemini-express`.

Generated-options prompt ingredients:

- Base proof prompt from Workflow controls.
- Selected style label.
- Selected style prompt.
- Customer source image.
- Enabled admin style reference images, if any.
- Natural standing pose and body-only/no-base constraints for figurines.

Template-face-swap prompt ingredients:

- The selected style prompt only, sent as the full Vertex instruction.
- First enabled reference image is the style template.
- Customer photo is attached as the reference identity image.

### Meshy

Where: `apps/functions/src/meshyFigurineProvider.ts` and `apps/functions/src/meshyPrintTooling.ts`

Used for:

- Post-payment 3D asset generation for Creative Lab and direct provider workflows.
- Provider printability analysis, repair, and remesh.

Current app Meshy behavior:

- Creative Lab Figure is image-driven: `image_url` plus `name`; no text prompt field is sent by the app.
- Direct Multi-Image-to-3D is image-driven: `image_urls` plus model/settings fields; no text prompt field is sent by the app.
- Older experiment runners may contain Meshy text-prompt experiments, but the current app workflow controls style through Vertex proof/template images first.

Generation endpoints:

- `/creative-lab/figure/v1/prototype`
- `/creative-lab/figure/v1/build`
- `/multi-image-to-3d`

Print-tooling endpoints:

- `/print/analyze`
- `/print/repair`
- `/remesh`

## What Each Page Is For

| Page | Human purpose | Main component | Main backend calls |
| --- | --- | --- | --- |
| `/start` | Customer browses public styles. | `StartPage`, storyfront style cards | `getFigurineWorkflowConfig` |
| `/start/{styleId}` | Customer signs in, uploads a photo, enters sign text, and starts generation. | `ProjectPageView`, `AuthPanel`, `UploadPanel` | Firebase Storage upload, `createGenerationJob` |
| `/jobs/{jobId}` | Customer reviews the 2D concept. Operator mode can inspect richer job state. | `JobDetail` | Firestore snapshot, `approveGeneratedImage`, stale-generation reconciliation |
| `/jobs/{jobId}/home` | Customer scene/claim/checkout page after concept approval. | `HomeClaimView` | `generateScenePreview`, `createCheckoutSession` |
| `/jobs/{jobId}/manual-checkout` | Manual studio-review fallback checkout for server-confirmed terminal generation. | `ManualCheckoutPage` | `createFallbackFigurineCheckoutSession` |
| `/jobs/{jobId}?operator=1` | Operator-safe view of the same job page with signed asset URLs. | `JobDetail` | `getAdminJobPreview` |
| `/jobs/{jobId}/print-readiness` | Review assembled and print-tooling artifacts. | `FigurinePrintReadinessReview` | Firestore snapshot, `runFigurinePrintTooling` |
| `/jobs/{jobId}/print-readiness?operator=1` | Operator-safe print-readiness page with signed asset URLs. | `FigurinePrintReadinessReview` | `getAdminJobPreview`, `runFigurinePrintTooling` |
| `/admin` | Admin/support console and workflow controls. | `AdminDashboard`, `AdminWorkflowConfig` | `getAdminFigurineWorkflowConfig`, `saveFigurineWorkflowConfig`, support callables |
| `/operator` | Production/fulfillment print console. | `OperatorConsole` | `listOperatorJobs`, `getOperatorJob`, `operatorAcceptJob`, `operatorUpdateFulfillment` |

## Source Map

| Area | Files |
| --- | --- |
| Customer style gallery | `apps/web/app/start/page.tsx`, `apps/web/components/storyfront/StyleCardGrid.tsx` |
| Customer upload and style project page | `apps/web/app/start/[styleId]/page.tsx`, `apps/web/components/storyfront/ProjectPageView.tsx`, `apps/web/components/UploadPanel.tsx` |
| Customer concept page | `apps/web/app/jobs/[jobId]/page.tsx`, `apps/web/components/JobDetail.tsx` |
| Customer scene/claim/checkout page | `apps/web/app/jobs/[jobId]/home/page.tsx`, `apps/web/components/storyfront/HomeClaimView.tsx` |
| Workflow controls UI | `apps/web/components/AdminWorkflowConfig.tsx`, `apps/web/lib/figurineWorkflowConfig.ts` |
| Workflow config backend | `apps/functions/src/figurineWorkflowConfig.ts`, `apps/functions/src/index.ts` |
| Vertex/Gemini proof generation | `apps/functions/src/aiProvider.ts` |
| Runtime style contracts | `docs/Workflows/figurine-style-workflow-contracts.md` |
| Post-payment figurine build trigger | `apps/functions/src/figurineBuild.ts` |
| Meshy 3D provider | `apps/functions/src/meshyFigurineProvider.ts` |
| Hi3D direct provider | `apps/functions/src/hi3dFigurineProvider.ts` |
| Figurine preview warnings and style detection | `apps/functions/src/figurineWorkflow.ts` |
| Named base and assembly orchestration | `apps/functions/src/index.ts`, `services/print-file-generator/app/main.py` |
| Print-readiness page and Meshy tooling | `apps/web/components/FigurinePrintReadinessReview.tsx`, `apps/functions/src/meshyPrintTooling.ts` |
| Operator fulfillment console | `apps/web/components/OperatorConsole.tsx`, `apps/functions/src/index.ts`, `apps/web/lib/pipeline.ts` |
| Durable workflow docs | `docs/Workflows/figurine-and-operator-workflows.md`, `docs/Workflows/figurine-style-workflow-contracts.md`, `docs/PRINT_FILE_GENERATION_WORKFLOW.md`, `research/MESHY_SERVICE_IMPLEMENTATION_PLAN.md` |
| Agent workflow helper skills | `.agents/skills/edit-figurine-workflow-prompts/`, `.agents/skills/debug-figurine-workflow/`, `.agents/skills/add-figurine-workflow-style/` |
