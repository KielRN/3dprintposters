import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { z } from "zod";

export type WorkflowProductType = "poster" | "figurine";

// "generated_options": Vertex generates N proof options from the customer
// photo (legacy flow). "template_face_swap": the style's first enabled
// reference image is a fixed template; Vertex swaps the customer's face into
// it and the single swapped image feeds the 3D provider directly.
export type WorkflowProofMode = "generated_options" | "template_face_swap";

// How generated_options proofs are rendered. "stylized" (default) asks Vertex
// for a decisively stylized figurine concept. "realistic_person" asks Vertex
// for a clean realistic full-body person (identity + own clothing, gray
// studio background) and leaves all character stylization to the downstream
// 3D provider (e.g. Meshy Creative Lab's prototype phase).
export type WorkflowProofRendering = "stylized" | "realistic_person";
export type WorkflowGenerationWorkflow =
  | "creative_lab_figure"
  | "direct_multi_image_to_3d";

// 3D providers selectable for the direct Multi-Image-to-3D workflow. Creative
// Lab styles always run on Meshy's Creative Lab API and carry no provider
// fields. Hi3D is the decided production path for direct styles (Hitem3D v2.1,
// validated 2026-07-08); Meshy remains selectable as the rollback lever.
export type WorkflowFigurineProvider = "meshy" | "hi3d";

export type FigurineProviderModelInfo = {
  label: string;
  // Read-only config indicator shown in the admin UI. Runtime request
  // parameters live with each provider implementation, not here.
  summary: string;
};

export const directMultiImageProviderCatalog: Record<
  WorkflowFigurineProvider,
  {
    label: string;
    defaultModel: string;
    models: Record<string, FigurineProviderModelInfo>;
  }
> = {
  meshy: {
    label: "Meshy",
    defaultModel: "meshy-6",
    models: {
      "meshy-6": {
        label: "Meshy 6",
        summary:
          "Multi-Image-to-3D · texture on, PBR off · remesh to 100k faces · GLB+STL+3MF · Meshy credits",
      },
    },
  },
  hi3d: {
    label: "Hi3D (Hitem3D)",
    defaultModel: "hitem3dv2.1",
    // Labels and resolution names mirror the Hi3D console usage table
    // (platform.hi3d.ai). Portrait @ 1536³ Pro Fast won Elliot's 2026-07-08
    // face-quality comparison; admins select it per style.
    models: {
      "hitem3dv2.1": {
        label: "hitem3d v2.1",
        summary:
          "1536³ Fast · Geometry + Texture · no PBR · GLB · 25 credits (~$0.50) · ~7 min",
      },
      "scene-portraitv2.1": {
        label: "scene-portrait v2.1",
        summary:
          "1536³ Pro Fast · Geometry + Texture · no PBR · GLB · 25 credits (~$0.50) · ~7 min",
      },
    },
  },
};

export const defaultDirectMultiImageProvider: WorkflowFigurineProvider = "hi3d";

export function normalizeDirectMultiImageProviderSelection(input: {
  provider?: unknown;
  providerModel?: unknown;
}): { provider: WorkflowFigurineProvider; providerModel: string } {
  const provider =
    input.provider === "meshy" || input.provider === "hi3d"
      ? input.provider
      : defaultDirectMultiImageProvider;
  const catalogEntry = directMultiImageProviderCatalog[provider];
  const providerModel =
    typeof input.providerModel === "string" &&
    input.providerModel in catalogEntry.models
      ? input.providerModel
      : catalogEntry.defaultModel;
  return { provider, providerModel };
}

// In template_face_swap mode the style prompt is sent to Vertex VERBATIM as
// the entire edit instruction — nothing is added or hidden. This is the
// default text the admin UI prefills so admins can see and adjust exactly
// what the model receives. Image order: template first, customer photo second.
export const defaultTemplateFaceSwapPrompt = [
  "Face swap task. The first image is the approved style template character. The second image is the customer photo.",
  "Edit the first image so the character's facial identity becomes the person from the second image: face, head shape, skin tone, hair or baldness, facial hair, glasses, and expression cues come from the customer photo while staying rendered in the template's art style.",
  "Preserve everything else in the template exactly: pose, body proportions, costume, props with their exact grip and angle, colors, materials, lighting, background treatment, and framing.",
  "Preserve every costume and surface detail at full sharpness; do not soften, simplify, or repaint anything outside the swapped face and head.",
  "The result must read as the same stylized character artwork with a new identity, never as a photorealistic person.",
  "Output only the edited image.",
].join("\n");

export const templateFaceSwapFemaleCollectiblePrompt = [
  "Template face swap for one Chibi heroic fantasy female concept. The first image is the approved V3 style template character. The second image is the customer photo.",
  "Change only the character's facial identity to the person in the customer photo: preserve recognizable facial features, head shape, skin tone, glasses or facial hair if present, and expression cues, all rendered in the template's friendly chibi toy style. Keep the approved heroine's hairstyle silhouette and styling.",
  "Preserve the approved V3 design exactly: royal-blue cape; plain blue diamond-shaped chest emblem; plain white skirt with no gold vertical lines or decorative striping; and only the gold belt around the skirt.",
  "Preserve the upright sword and its exact design: swept crescent-like gold guard, blue diamond accent, blue grip, and subtle blade engraving. Keep the same hand grip, upright angle, pose, costume, boots, and accessories.",
  "Preserve the template's oversized-head chibi proportions, compact full body, large friendly eyes, smooth vinyl-toy materials, broad clean color regions, studio lighting, white background treatment, and full-body head-to-feet framing with clear margins.",
  "Do not add a base, pedestal, platform, stand, plaque, nameplate, sign, ground disk, scenery, freestanding text, or watermark. Do not redesign, simplify, recolor, or repaint anything outside the customer's facial identity.",
  "Output only the edited image.",
].join("\n");

export type WorkflowStyleReferenceImage = {
  id: string;
  label: string;
  storagePath: string;
  mimeType: "image/jpeg" | "image/png";
  enabled: boolean;
};

export type WorkflowStyleConfig = {
  id: string;
  label: string;
  productType: WorkflowProductType;
  proofMode: WorkflowProofMode;
  // Only meaningful for proofMode "generated_options"; absent means "stylized".
  proofRendering?: WorkflowProofRendering;
  // Only meaningful for proofRendering "realistic_person". When set, the
  // Vertex person render dresses the customer in this outfit instead of
  // keeping their own clothing (e.g. Chibi police). Absent keeps the
  // customer's clothing and leaves the prompt byte-identical.
  proofOutfit?: string;
  generationWorkflow: WorkflowGenerationWorkflow;
  // Set only when generationWorkflow is "direct_multi_image_to_3d"; validated
  // against directMultiImageProviderCatalog during normalization.
  provider?: WorkflowFigurineProvider;
  providerModel?: string;
  prompt: string;
  enabled: boolean;
  referenceImages: WorkflowStyleReferenceImage[];
};

export type WorkflowRoleGateConfig = {
  enabled: boolean;
  requiredRole: string;
  note: string;
};

export type FigurineWorkflowConfig = {
  proofGenerationCount: number;
  baseProofPrompt: string;
  visibleStyleCount: number;
  styles: WorkflowStyleConfig[];
  roleGate: WorkflowRoleGateConfig;
};

export const figurineWorkflowConfigCollection = "adminConfig";
export const figurineWorkflowConfigDocId = "figurineWorkflow";

const maxProofGenerationCount = 4;
// The style line adds a style per run, so leave room well past the current
// count. A saved config over the cap fails the schema, and normalize then
// falls back to the checked-in defaults for every style.
const maxWorkflowStyles = 32;
export const maxWorkflowStyleReferenceImages = 4;
export const maxWorkflowStyleReferenceImageBytes = 5 * 1024 * 1024;
const referenceImageStoragePathPattern =
  /^admin\/workflow-style-references\/[a-z0-9_]{1,80}\/[a-zA-Z0-9_-]{8,80}\.(?:jpe?g|png)$/;

const defaultBaseProofPrompt = [
  "Create a clean full-body 2D concept image for a personalized 3D printed figurine.",
  "Use the uploaded photo as the identity and outfit reference. Preserve recognizable facial likeness, broad head shape, glasses or facial hair if present, and the main clothing color impression.",
  "The result should feel like a product-ready figurine proof that can guide a later 3D model generation step.",
].join("\n");

// User-approved product style (2026-07-03, Experiment 011): Creative Lab builds
// its best chibi figures from a decisively stylized 2D proof, so this prompt
// must force a fully stylized illustration rather than a photorealistic render.
export const approvedChibiStyle: WorkflowStyleConfig = {
  id: "chibi_figure",
  label: "Chibi Heroic Fantasy Male",
  productType: "figurine",
  proofMode: "generated_options",
  generationWorkflow: "creative_lab_figure",
  prompt:
    "Fully stylized chibi character, never photorealistic: oversized head about one third of the total height, compact rounded body, large expressive eyes, a simplified friendly face that keeps the subject clearly recognizable, chunky simplified hands and shoes, smooth vinyl-toy surfaces, and broad clean color regions. The proof must read as a finished stylized character illustration, not a photo of a person.",
  enabled: true,
  referenceImages: [],
};

export const approvedHeroicFantasyMaleStyle: WorkflowStyleConfig = {
  id: "heroic_fantasy_male",
  label: "Heroic Fantasy Male",
  productType: "figurine",
  proofMode: "template_face_swap",
  generationWorkflow: "direct_multi_image_to_3d",
  provider: "hi3d",
  providerModel: "hitem3dv2.1",
  prompt: defaultTemplateFaceSwapPrompt,
  enabled: false,
  referenceImages: [],
};

export const approvedHeroicFantasyFemaleStyle: WorkflowStyleConfig = {
  id: "heroic_fantasy_female",
  label: "Heroic Fantasy Female",
  productType: "figurine",
  proofMode: "template_face_swap",
  generationWorkflow: "direct_multi_image_to_3d",
  provider: "hi3d",
  providerModel: "hitem3dv2.1",
  prompt: defaultTemplateFaceSwapPrompt,
  enabled: false,
  referenceImages: [],
};

export const approvedChibiFemaleStyle: WorkflowStyleConfig = {
  id: "chibi_female",
  label: "Chibi Heroic Fantasy Female",
  productType: "figurine",
  proofMode: "template_face_swap",
  generationWorkflow: "creative_lab_figure",
  prompt: templateFaceSwapFemaleCollectiblePrompt,
  enabled: true,
  referenceImages: [],
};

export const approvedChibiPhotoMaleStyle: WorkflowStyleConfig = {
  id: "chibi_photo_male",
  label: "Chibi Male",
  productType: "figurine",
  proofMode: "generated_options",
  proofRendering: "realistic_person",
  generationWorkflow: "creative_lab_figure",
  prompt:
    "The subject is male; preserve his facial hair (beard, mustache, stubble, or clean-shaven) exactly as in the photo.",
  enabled: true,
  referenceImages: [],
};

export const approvedChibiPhotoFemaleStyle: WorkflowStyleConfig = {
  id: "chibi_photo_female",
  label: "Chibi Female",
  productType: "figurine",
  proofMode: "generated_options",
  proofRendering: "realistic_person",
  generationWorkflow: "creative_lab_figure",
  prompt:
    "The subject is female; preserve her hairstyle and hair length exactly as in the photo.",
  enabled: true,
  referenceImages: [],
};

// Chibi police mirrors the Chibi male realistic_person + Creative Lab path;
// only the outfit changes. No words, numbers, or real agency insignia: raised
// text prints poorly and the figurine must not claim a real department.
export const chibiPoliceOutfitPrompt = [
  "a classic navy-blue police officer uniform: a long-sleeve navy uniform shirt neatly tucked in, with shoulder epaulets, two buttoned chest pockets, and a plain polished gold shield badge on the left chest;",
  "a plain navy shoulder patch with no lettering; a navy tie;",
  "navy uniform trousers with a sharp crease;",
  "a black duty belt with a silver buckle, a few simple closed pouches, and a handcuff case, with no firearm;",
  "a small black radio clipped to one shoulder;",
  "polished black uniform shoes;",
  "and a navy peaked police cap with a glossy black visor and a plain gold cap badge, sitting high enough that the full face and hairline stay visible.",
  "The person's own hairstyle and hair length stay exactly as in the photo and are worn the same way: hair that is down in the photo stays down and visible below the cap, never tucked up, tied back, or shortened.",
  "The uniform carries no words, letters, numbers, department names, or real agency insignia.",
].join(" ");

// Ships disabled in checked-in defaults; seed-chibi-police-workflow.mjs
// enables it in Firestore (dev, and production since 2026-12-28).
export const approvedChibiPoliceStyle: WorkflowStyleConfig = {
  id: "chibi_police",
  label: "Chibi Police",
  productType: "figurine",
  proofMode: "generated_options",
  proofRendering: "realistic_person",
  proofOutfit: chibiPoliceOutfitPrompt,
  generationWorkflow: "creative_lab_figure",
  prompt:
    "The subject is a proud police officer; preserve their facial hair (beard, mustache, stubble, or clean-shaven), hairstyle, and hair length exactly as in the photo.",
  enabled: false,
  referenceImages: [],
};

// Chibi US Navy Enlisted mirrors the Chibi Police pattern (Chibi male
// realistic_person + Creative Lab path with a proofOutfit). Men only: the
// enlisted (E-6 and below) Service Dress Blue jumper and white hat. Generic
// stand-ins replace rank and ribbons; DoD/branch insignia need trademark
// licensing and raised text prints poorly.
// Ships disabled; seed-chibi-navy-enlisted-workflow.mjs enables it in dev.
export const chibiNavyEnlistedOutfitPrompt = [
  "the U.S. Navy enlisted Service Dress Blue uniform, worn by a man: a dark navy-blue wool pullover jumper with long sleeves and a V-neck, worn outside the trousers so its hem covers the waistband, and a large square sailor collar (a flat flap that lies over the shoulders and hangs square across the upper back) trimmed with three thin white stripes along its edges and a small plain white star in each front corner;",
  "a black neckerchief rolled diagonally, passed under the collar, and tied in a neat square knot at the bottom of the V-neck, with a white crew-neck undershirt just visible inside the V;",
  "three thin white stripes around each cuff; unlike a real Navy jumper, this one has no rating badge or sleeve patch at all, so both upper sleeves are bare, plain navy fabric from shoulder to cuff;",
  "a short row of three small plain solid-color ribbon bars above the left chest;",
  "dark navy-blue broadfall dress trousers with a smooth flap front, straight wide legs, and a sharp crease;",
  "polished black dress shoes;",
  "and the classic round white canvas sailor's hat (the white \"Dixie cup\" hat) with its brim turned up evenly all the way around, worn squarely on the head and sitting high enough that the full face, eyebrows, and hairline stay visible.",
  "The man's own hairstyle and hair length stay exactly as in the photo and show naturally below the hat, never tucked up or shortened.",
  "The uniform carries no words, letters, numbers, or name tapes, and no official seals, branch emblems, anchors, eagles, or other real military insignia; the ribbons are plain generic stand-ins. No weapons.",
].join(" ");

export const approvedChibiNavyEnlistedStyle: WorkflowStyleConfig = {
  id: "chibi_navy_enlisted",
  label: "Chibi US Navy Enlisted",
  productType: "figurine",
  proofMode: "generated_options",
  proofRendering: "realistic_person",
  proofOutfit: chibiNavyEnlistedOutfitPrompt,
  generationWorkflow: "creative_lab_figure",
  prompt:
    "The subject is male; preserve his facial hair (beard, mustache, stubble, or clean-shaven) exactly as in the photo.",
  enabled: false,
  referenceImages: [],
};

// Chibi US Navy Officer mirrors Chibi US Navy Enlisted (Chibi male
// realistic_person + Creative Lab with a proofOutfit). Men only: the officer
// Service Dress Blue double-breasted coat and white-topped combination cap.
// Generic stand-ins replace the cap device, sleeve rank, and ribbons; DoD/branch
// insignia need trademark licensing and raised text prints poorly.
// Ships disabled; seed-chibi-navy-officer-workflow.mjs enables it in dev.
export const chibiNavyOfficerOutfitPrompt = [
  "the U.S. Navy officer Service Dress Blue uniform, worn by a man: a dark navy-blue wool double-breasted suit coat with peaked lapels and six smooth, plain domed gold-colored buttons with no design stamped on them, in two vertical rows of three, buttoned closed, with no shoulder boards;",
  "a crisp white long-sleeved dress shirt with a turndown collar and a black four-in-hand necktie;",
  "two plain thin gold stripes around each sleeve just above the cuff; unlike a real Navy officer's coat, there is no star or any other device above the stripes, so the sleeve above them is bare, plain navy fabric;",
  "a short row of three small plain solid-color ribbon bars above the left breast;",
  "matching dark navy-blue dress trousers with a sharp crease and no side stripe;",
  "polished black dress shoes;",
  "and a white-topped officer's combination cap (a peaked service cap) with a glossy black visor, a black band, and a thin plain gold chin strap; unlike a real Navy officer's cap, its front carries no eagle, shield, anchor, or crest at all, only one small, completely plain, smooth round gold disc; the cap is worn squarely and set back high on the crown so the whole forehead, eyebrows, and hairline stay visible.",
  "The man's own hairstyle and hair length stay exactly as in the photo and show naturally below the cap, never tucked up or shortened.",
  "The uniform carries no words, letters, numbers, or name tapes, and no official seals, branch emblems, anchors, eagles, stars, shields, or other real military insignia; the cap badge, sleeve stripes, and ribbons are plain generic stand-ins. No weapons and no sword.",
].join(" ");

export const approvedChibiNavyOfficerStyle: WorkflowStyleConfig = {
  id: "chibi_navy_officer",
  label: "Chibi US Navy Officer",
  productType: "figurine",
  proofMode: "generated_options",
  proofRendering: "realistic_person",
  proofOutfit: chibiNavyOfficerOutfitPrompt,
  generationWorkflow: "creative_lab_figure",
  prompt:
    "The subject is male; preserve his facial hair (beard, mustache, stubble, or clean-shaven) exactly as in the photo.",
  enabled: false,
  referenceImages: [],
};

// Chibi US Air Force Enlisted mirrors Chibi US Navy Enlisted (Chibi male
// realistic_person + Creative Lab with a proofOutfit). Men only: the Air Force
// enlisted service dress coat, sleeve chevrons, and the plain flight cap
// (the required headgear for formations; the peaked service cap is optional).
// Generic stand-ins replace rank, the "U.S." lapel pins, and ribbons; DoD/branch
// insignia need trademark licensing and raised text prints poorly.
// Ships disabled; seed-chibi-air-force-enlisted-workflow.mjs enables it in dev.
export const chibiAirForceEnlistedOutfitPrompt = [
  "the U.S. Air Force enlisted service dress uniform, worn by a man: an Air Force blue (a medium-dark blue-gray) wool single-breasted suit coat with notched lapels and three smooth, plain domed silver-colored buttons with no design stamped on them, buttoned closed, with one small welt pocket on the upper left chest, two flapped pockets on the lower front, and no shoulder epaulets;",
  "a light blue long-sleeved dress shirt with a turndown collar and an Air Force blue four-in-hand necktie;",
  "on each upper sleeve, halfway between the shoulder and the elbow, a plain enlisted rank chevron of only three simple silver-gray V-shaped stripes pointing up, sewn straight onto the sleeve with no backing patch and no rockers below; unlike real Air Force chevrons, there is no star, circle, or any other design in the center or between the stripes;",
  "both lapels are completely bare, plain blue fabric: unlike a real Air Force coat, there are no lapel pins, discs, or letters on them;",
  "a clearly visible short row of three small plain solid-color ribbon bars (red, blue, and green) just above the left chest pocket;",
  "matching Air Force blue dress trousers with a sharp crease and no side stripe;",
  "polished black dress shoes;",
  "and an Air Force blue enlisted flight cap (a soft folding garrison cap with no visor and no piping), completely plain with no badge, pin, or rank on it, tilted slightly to the right and set back high on the crown so the whole forehead, eyebrows, and hairline stay visible.",
  "The man's own hairstyle and hair length stay exactly as in the photo and show naturally below the cap, never tucked up or shortened.",
  "The uniform carries no words, letters, numbers, or name tapes, and no official seals, branch emblems, wings, eagles, stars, shields, or other real military insignia; the chevrons and ribbons are plain generic stand-ins. No weapons.",
].join(" ");

export const approvedChibiAirForceEnlistedStyle: WorkflowStyleConfig = {
  id: "chibi_air_force_enlisted",
  label: "Chibi US Air Force Enlisted",
  productType: "figurine",
  proofMode: "generated_options",
  proofRendering: "realistic_person",
  proofOutfit: chibiAirForceEnlistedOutfitPrompt,
  generationWorkflow: "creative_lab_figure",
  prompt:
    "The subject is male; preserve his facial hair (beard, mustache, stubble, or clean-shaven) exactly as in the photo.",
  enabled: false,
  referenceImages: [],
};

// Chibi US Air Force Officer mirrors Chibi US Air Force Enlisted (Chibi male
// realistic_person + Creative Lab with a proofOutfit). Men only: the Air Force
// officer service dress coat (same three-button coat, plus shoulder epaulets
// for rank and the thin blue sleeve braid above each cuff) and the peaked
// officer service cap. Generic stand-ins replace the rank, the "U.S." lapel
// insignia, the eagle cap badge, and ribbons; DoD/branch insignia need
// trademark licensing and raised text prints poorly.
// Ships disabled; seed-chibi-air-force-officer-workflow.mjs enables it in dev.
export const chibiAirForceOfficerOutfitPrompt = [
  "the U.S. Air Force officer service dress uniform, worn by a man: an Air Force blue wool single-breasted suit coat (a medium blue-gray, clearly grayer and lighter than navy) with notched lapels and three smooth, plain domed silver-colored buttons with no design stamped on them, buttoned closed, with one small welt pocket on the upper left chest, two flapped pockets on the lower front, and a narrow shoulder epaulet on each shoulder;",
  "a light blue long-sleeved dress shirt with a turndown collar and an Air Force blue four-in-hand necktie;",
  "on each epaulet, near the outer end, a plain rank stand-in of two small smooth parallel silver bars;",
  "around each sleeve, about three inches above the cuff, one thin flat band of slightly darker blue braid, and no chevrons or patches above it;",
  "both lapels are completely bare, plain blue fabric with no lapel pins, discs, or letters;",
  "a short row of exactly three small ribbon bars, each one solid color (red, blue, green) with no stripes, just above the left chest pocket;",
  "matching blue-gray dress trousers with a sharp crease and no side stripe;",
  "polished black dress shoes;",
  "and a blue-gray officer's service cap (a peaked cap) with a plain glossy black visor with no embroidery, a blue band, and a thin plain silver chin strap; unlike a real Air Force officer's cap, its front carries no eagle, shield, stars, clouds, or crest at all, only one small, completely plain, smooth round silver disc; the cap is worn squarely and set back high on the crown so the whole forehead, eyebrows, and hairline stay visible.",
  "The man's own hairstyle and hair length stay exactly as in the photo and show naturally below the cap, never tucked up or shortened.",
  "The uniform carries no words, letters, numbers, or name tapes, and no official seals, branch emblems, wings, eagles, stars, shields, or other real military insignia; the rank bars, cap badge, and ribbons are plain generic stand-ins. No weapons and no sword.",
].join(" ");

export const approvedChibiAirForceOfficerStyle: WorkflowStyleConfig = {
  id: "chibi_air_force_officer",
  label: "Chibi US Air Force Officer",
  productType: "figurine",
  proofMode: "generated_options",
  proofRendering: "realistic_person",
  proofOutfit: chibiAirForceOfficerOutfitPrompt,
  generationWorkflow: "creative_lab_figure",
  prompt:
    "The subject is male; preserve his facial hair (beard, mustache, stubble, or clean-shaven) exactly as in the photo.",
  enabled: false,
  referenceImages: [],
};

// Chibi US Marine Enlisted mirrors Chibi US Air Force Enlisted (Chibi male
// realistic_person + Creative Lab with a proofOutfit). Men only: the Marine
// Corps enlisted Blue Dress uniform (midnight blue standing-collar coat with
// red piping and seven gold buttons, white web belt, sky blue trousers with
// the scarlet NCO stripe, white frame cap), shown at sergeant rank. Generic
// stand-ins replace the eagle, globe, and anchor on the collar, cap, buttons
// and waist plate, the chevrons' crossed rifles, and ribbons; DoD/branch
// insignia need trademark licensing and raised text prints poorly.
// Ships disabled; seed-chibi-marine-enlisted-workflow.mjs enables it in dev.
export const chibiMarineEnlistedOutfitPrompt = [
  "the U.S. Marine Corps enlisted Blue Dress uniform, worn by a man: a midnight blue (nearly black) wool single-breasted dress coat with a high standing collar that closes at the throat, no lapels, a smooth front with no pockets, seven smooth, plain domed gold-colored buttons with nothing stamped on them down the center, and thin red piping along the edges of the collar, down the front opening, and around the pointed cuffs;",
  "the collar is plain dark fabric with no collar emblems, pins, or badges, nothing at all on it;",
  "a white web belt over the coat with a plain smooth rectangular gold buckle plate with no emblem;",
  "on each upper sleeve, a plain sergeant's rank chevron of only three simple gold V-shaped stripes pointing up on a red backing; the red patch below the stripes is empty, with no crossed rifles, rockers, or any other design;",
  "a short row of exactly three small ribbon bars, each one solid color (red, blue, green) with no stripes, on the upper left chest;",
  "light sky blue dress trousers (a pale powder blue, much lighter than the coat) with a sharp crease and one scarlet red stripe down the outer seam of each leg;",
  "polished black dress shoes and bare hands with no gloves;",
  "and the white Marine frame cap (a white-topped peaked barracks cover) with a plain glossy black visor and a plain black chin strap; its white front is completely blank, with no eagle, globe, anchor, badge, or crest; the cap is tipped back and set high on the crown so the whole forehead, eyebrows, and hairline stay visible.",
  "The man's own hairstyle and hair length stay exactly as in the photo and show naturally below the cap, never tucked up or shortened.",
  "The uniform carries no words, letters, numbers, or name tapes, and no official seals, branch emblems, eagles, globes, anchors, stars, shields, or other real military insignia; the chevrons, buckle, and ribbons are plain generic stand-ins. No weapons and no sword.",
].join(" ");

export const approvedChibiMarineEnlistedStyle: WorkflowStyleConfig = {
  id: "chibi_marine_enlisted",
  label: "Chibi US Marine Enlisted",
  productType: "figurine",
  proofMode: "generated_options",
  proofRendering: "realistic_person",
  proofOutfit: chibiMarineEnlistedOutfitPrompt,
  generationWorkflow: "creative_lab_figure",
  prompt:
    "The subject is male; preserve his facial hair (beard, mustache, stubble, or clean-shaven) exactly as in the photo.",
  enabled: false,
  referenceImages: [],
};

const defaultStyles: WorkflowStyleConfig[] = [
  {
    id: "creative_lab_figure",
    label: "Creative Lab Figure",
    productType: "figurine",
    proofMode: "generated_options",
    generationWorkflow: "creative_lab_figure",
    prompt:
      "Smooth chibi or emoji/avatar vinyl toy character, simplified expressive face, friendly proportions, clean silhouette, and broad color regions.",
    enabled: false,
    referenceImages: [],
  },
  approvedChibiStyle,
  approvedChibiFemaleStyle,
  approvedChibiPhotoMaleStyle,
  approvedChibiPhotoFemaleStyle,
  approvedChibiPoliceStyle,
  approvedChibiNavyEnlistedStyle,
  approvedChibiNavyOfficerStyle,
  approvedChibiAirForceEnlistedStyle,
  approvedChibiAirForceOfficerStyle,
  approvedChibiMarineEnlistedStyle,
  approvedHeroicFantasyMaleStyle,
  approvedHeroicFantasyFemaleStyle,
  {
    id: "emoji_avatar",
    label: "Emoji Avatar",
    productType: "figurine",
    proofMode: "generated_options",
    generationWorkflow: "creative_lab_figure",
    prompt:
      "Bright emoji-avatar character with a rounded head, expressive simple face, toy-like body, clean clothing shapes, and a friendly natural standing pose.",
    enabled: false,
    referenceImages: [],
  },
  {
    id: "bobblehead",
    label: "Bobblehead",
    productType: "figurine",
    proofMode: "generated_options",
    generationWorkflow: "creative_lab_figure",
    prompt:
      "Bobblehead-inspired proof with an oversized expressive head, smaller sturdy body, clear facial likeness, and feet placed flat for later base assembly.",
    enabled: false,
    referenceImages: [],
  },
  {
    id: "cartoon_figure",
    label: "Cartoon Figure",
    productType: "figurine",
    proofMode: "generated_options",
    generationWorkflow: "creative_lab_figure",
    prompt:
      "Polished cartoon figurine with smooth simplified shapes, readable outfit colors, friendly expression, and a clean manufacturable silhouette.",
    enabled: false,
    referenceImages: [],
  },
];

export const defaultFigurineWorkflowConfig: FigurineWorkflowConfig = {
  proofGenerationCount: 4,
  baseProofPrompt: defaultBaseProofPrompt,
  visibleStyleCount: 4,
  styles: defaultStyles,
  roleGate: {
    enabled: true,
    requiredRole: "admin",
    note: "Admin workflow controls require the admin custom claim. Customer upload and checkout require a non-anonymous account.",
  },
};

const rawStyleSchema = z.object({
  id: z.string().trim().min(1).max(80).optional(),
  label: z.string().trim().min(1).max(80),
  productType: z.enum(["poster", "figurine"]).optional(),
  proofMode: z.enum(["generated_options", "template_face_swap"]).optional(),
  proofRendering: z.enum(["stylized", "realistic_person"]).optional(),
  proofOutfit: z.string().trim().max(2000).optional(),
  generationWorkflow: z
    .enum(["creative_lab_figure", "direct_multi_image_to_3d"])
    .optional(),
  provider: z.string().trim().max(40).optional(),
  providerModel: z.string().trim().max(80).optional(),
  prompt: z.string().trim().min(1).max(4000),
  enabled: z.boolean().optional(),
  referenceImages: z
    .array(
      z.object({
        id: z.string().trim().min(1).max(80).optional(),
        label: z.string().trim().max(80).optional(),
        storagePath: z.string().trim().min(1).max(500),
        mimeType: z.string().trim().min(1).max(120),
        enabled: z.boolean().optional(),
      }),
    )
    .optional(),
});

const rawRoleGateSchema = z.object({
  enabled: z.boolean().optional(),
  requiredRole: z.string().trim().min(1).max(60).optional(),
  note: z.string().trim().max(240).optional(),
});

const rawWorkflowConfigSchema = z.object({
  proofGenerationCount: z.coerce.number().int().optional(),
  baseProofPrompt: z.string().trim().min(20).max(5000).optional(),
  visibleStyleCount: z.coerce.number().int().optional(),
  styles: z.array(rawStyleSchema).min(1).max(maxWorkflowStyles).optional(),
  roleGate: rawRoleGateSchema.optional(),
});

// The save path must NOT inherit normalize's lenient defaults-fallback: a
// payload that fails validation would silently overwrite the saved config
// with defaults. Returns a short issue summary, or null when valid.
export function validateFigurineWorkflowConfigInput(
  rawConfig: unknown,
): string | null {
  const parsed = rawWorkflowConfigSchema.safeParse(rawConfig ?? {});
  if (!parsed.success) {
    return parsed.error.issues
      .slice(0, 3)
      .map((issue) => `${issue.path.join(".") || "config"}: ${issue.message}`)
      .join("; ");
  }

  const config = normalizeFigurineWorkflowConfig(parsed.data);
  if (visibleWorkflowStyles(config).length === 0) {
    return "styles: At least one style must be shown publicly.";
  }

  return null;
}

export function normalizeFigurineWorkflowConfig(
  rawConfig: unknown,
): FigurineWorkflowConfig {
  const parsed = rawWorkflowConfigSchema.safeParse(rawConfig ?? {});
  const source = parsed.success ? parsed.data : {};
  const sourceRoleGate = source.roleGate ?? {};
  const styles = (source.styles ?? defaultFigurineWorkflowConfig.styles)
    .map(normalizeWorkflowStyle)
    .filter((style): style is WorkflowStyleConfig => Boolean(style))
    .slice(0, maxWorkflowStyles);
  const normalizedStyles =
    styles.length > 0 ? styles : defaultFigurineWorkflowConfig.styles;
  const chibiSafeConfig = ensureApprovedChibiStyle(
    normalizedStyles,
    clampInteger(
      source.visibleStyleCount,
      1,
      normalizedStyles.length,
      defaultFigurineWorkflowConfig.visibleStyleCount,
    ),
  );
  const chibiFemaleSafeConfig = ensureApprovedChibiFemaleStyle(
    chibiSafeConfig.styles,
    chibiSafeConfig.visibleStyleCount,
  );
  const { styles: approvedStyles, visibleStyleCount } =
    ensureApprovedHeroicFantasyMaleStyle(
      chibiFemaleSafeConfig.styles,
      chibiFemaleSafeConfig.visibleStyleCount,
    );
  const heroicFemaleSafeConfig = ensureApprovedHeroicFantasyFemaleStyle(
    approvedStyles,
    visibleStyleCount,
  );
  const safeStyles = applyLegacyVisibleStyleWindow(
    heroicFemaleSafeConfig.styles,
    heroicFemaleSafeConfig.visibleStyleCount,
  );

  return {
    proofGenerationCount: clampInteger(
      source.proofGenerationCount,
      1,
      maxProofGenerationCount,
      defaultFigurineWorkflowConfig.proofGenerationCount,
    ),
    baseProofPrompt:
      source.baseProofPrompt ?? defaultFigurineWorkflowConfig.baseProofPrompt,
    visibleStyleCount: publicStyleCount(safeStyles),
    styles: safeStyles,
    roleGate: {
      enabled:
        sourceRoleGate.enabled ??
        defaultFigurineWorkflowConfig.roleGate.enabled,
      requiredRole:
        sourceRoleGate.requiredRole ??
        defaultFigurineWorkflowConfig.roleGate.requiredRole,
      note: sourceRoleGate.note ?? defaultFigurineWorkflowConfig.roleGate.note,
    },
  };
}

export async function readFigurineWorkflowConfig(
  db: Firestore,
): Promise<FigurineWorkflowConfig> {
  const snapshot = await db
    .collection(figurineWorkflowConfigCollection)
    .doc(figurineWorkflowConfigDocId)
    .get();

  return normalizeFigurineWorkflowConfig(snapshot.data());
}

export async function saveFigurineWorkflowConfig(input: {
  db: Firestore;
  config: unknown;
  uid: string;
}): Promise<FigurineWorkflowConfig> {
  const config = normalizeFigurineWorkflowConfig(input.config);

  await input.db
    .collection(figurineWorkflowConfigCollection)
    .doc(figurineWorkflowConfigDocId)
    .set(
      {
        ...config,
        updatedAt: FieldValue.serverTimestamp(),
        updatedByUid: input.uid,
      },
      { merge: true },
    );

  return config;
}

export function visibleWorkflowStyles(
  config: FigurineWorkflowConfig,
): WorkflowStyleConfig[] {
  return config.styles.filter((style) => style.enabled);
}

export function enabledWorkflowStyleReferenceImages(
  style: WorkflowStyleConfig,
): WorkflowStyleReferenceImage[] {
  return style.referenceImages
    .filter((image) => image.enabled)
    .slice(0, maxWorkflowStyleReferenceImages);
}

export function publicFigurineWorkflowConfig(
  config: FigurineWorkflowConfig,
): FigurineWorkflowConfig {
  return {
    ...config,
    baseProofPrompt: "Server-managed proof prompt.",
    styles: config.styles.map((style) => ({
      id: style.id,
      label: style.label,
      productType: style.productType,
      proofMode: style.proofMode,
      // The storefront shows one concept for realistic_person styles. The
      // outfit text stays server-managed like the prompts.
      ...(style.proofRendering ? { proofRendering: style.proofRendering } : {}),
      generationWorkflow: style.generationWorkflow,
      prompt: "Server-managed style prompt.",
      enabled: style.enabled,
      referenceImages: [],
    })),
  };
}

export function resolveVisibleWorkflowStyle(
  config: FigurineWorkflowConfig,
  selectedStyle: string,
): WorkflowStyleConfig | null {
  const normalizedStyle = normalizeStyleId(selectedStyle);
  return (
    visibleWorkflowStyles(config).find(
      (style) => normalizeStyleId(style.id) === normalizedStyle,
    ) ?? null
  );
}

// Chibi is a user-approved product style (2026-07-03), so saved configs must
// keep offering it: a missing style is reinserted, and an enabled style buried
// outside a legacy visibleStyleCount window is moved right after the lead style.
// Admins hide it through the style's `enabled` flag, not by deleting it.
function ensureApprovedChibiStyle(
  styles: WorkflowStyleConfig[],
  visibleStyleCount: number,
): { styles: WorkflowStyleConfig[]; visibleStyleCount: number } {
  const chibi = styles.find((style) => style.id === approvedChibiStyle.id);

  if (!chibi) {
    const withChibi = [
      ...styles.slice(0, 1),
      approvedChibiStyle,
      ...styles.slice(1),
    ].slice(0, maxWorkflowStyles);
    return {
      styles: withChibi,
      visibleStyleCount: Math.max(
        visibleStyleCount,
        Math.min(2, withChibi.length),
      ),
    };
  }

  const chibiVisibleIndex = styles
    .filter((style) => style.enabled)
    .findIndex((style) => style.id === approvedChibiStyle.id);
  if (!chibi.enabled || chibiVisibleIndex < visibleStyleCount) {
    return { styles, visibleStyleCount };
  }

  const withoutChibi = styles.filter(
    (style) => style.id !== approvedChibiStyle.id,
  );
  return {
    styles: [...withoutChibi.slice(0, 1), chibi, ...withoutChibi.slice(1)],
    visibleStyleCount: Math.max(visibleStyleCount, 2),
  };
}

// Chibi female is the female Creative Lab face-swap counterpart to the Chibi
// path. Saved configs keep it near the base Chibi style unless an admin has
// explicitly disabled an existing style with this id.
function ensureApprovedChibiFemaleStyle(
  styles: WorkflowStyleConfig[],
  visibleStyleCount: number,
): { styles: WorkflowStyleConfig[]; visibleStyleCount: number } {
  const chibiFemale = styles.find(
    (style) => style.id === approvedChibiFemaleStyle.id,
  );

  if (!chibiFemale) {
    const chibiIndex = styles.findIndex(
      (style) => style.id === approvedChibiStyle.id,
    );
    const insertIndex =
      chibiIndex >= 0 ? chibiIndex + 1 : Math.min(2, styles.length);
    const withChibiFemale = [
      ...styles.slice(0, insertIndex),
      approvedChibiFemaleStyle,
      ...styles.slice(insertIndex),
    ].slice(0, maxWorkflowStyles);
    return {
      styles: withChibiFemale,
      visibleStyleCount: Math.max(
        visibleStyleCount,
        Math.min(insertIndex + 1, withChibiFemale.length),
      ),
    };
  }

  const chibiFemaleVisibleIndex = styles
    .filter((style) => style.enabled)
    .findIndex((style) => style.id === approvedChibiFemaleStyle.id);
  if (!chibiFemale.enabled || chibiFemaleVisibleIndex < visibleStyleCount) {
    return { styles, visibleStyleCount };
  }

  const withoutChibiFemale = styles.filter(
    (style) => style.id !== approvedChibiFemaleStyle.id,
  );
  const chibiIndex = withoutChibiFemale.findIndex(
    (style) => style.id === approvedChibiStyle.id,
  );
  const insertIndex =
    chibiIndex >= 0 ? chibiIndex + 1 : Math.min(2, withoutChibiFemale.length);

  return {
    styles: [
      ...withoutChibiFemale.slice(0, insertIndex),
      chibiFemale,
      ...withoutChibiFemale.slice(insertIndex),
    ],
    visibleStyleCount: Math.max(visibleStyleCount, insertIndex + 1),
  };
}

// Heroic fantasy male is the first approved direct Multi-Image-to-3D style.
// Saved configs should gain it automatically unless an admin has explicitly
// disabled an existing style with this id.
function ensureApprovedHeroicFantasyMaleStyle(
  styles: WorkflowStyleConfig[],
  visibleStyleCount: number,
): { styles: WorkflowStyleConfig[]; visibleStyleCount: number } {
  const heroic = styles.find(
    (style) => style.id === approvedHeroicFantasyMaleStyle.id,
  );

  if (!heroic) {
    const chibiFemaleIndex = styles.findIndex(
      (style) => style.id === approvedChibiFemaleStyle.id,
    );
    const chibiIndex = styles.findIndex(
      (style) => style.id === approvedChibiStyle.id,
    );
    const insertIndex =
      chibiFemaleIndex >= 0
        ? chibiFemaleIndex + 1
        : chibiIndex >= 0
          ? chibiIndex + 1
          : Math.min(2, styles.length);
    const withHeroic = [
      ...styles.slice(0, insertIndex),
      approvedHeroicFantasyMaleStyle,
      ...styles.slice(insertIndex),
    ].slice(0, maxWorkflowStyles);
    return {
      styles: withHeroic,
      visibleStyleCount,
    };
  }

  const heroicVisibleIndex = styles
    .filter((style) => style.enabled)
    .findIndex((style) => style.id === approvedHeroicFantasyMaleStyle.id);
  if (!heroic.enabled || heroicVisibleIndex < visibleStyleCount) {
    return { styles, visibleStyleCount };
  }

  const withoutHeroic = styles.filter(
    (style) => style.id !== approvedHeroicFantasyMaleStyle.id,
  );
  const chibiFemaleIndex = withoutHeroic.findIndex(
    (style) => style.id === approvedChibiFemaleStyle.id,
  );
  const chibiIndex = withoutHeroic.findIndex(
    (style) => style.id === approvedChibiStyle.id,
  );
  const insertIndex =
    chibiFemaleIndex >= 0
      ? chibiFemaleIndex + 1
      : chibiIndex >= 0
        ? chibiIndex + 1
        : Math.min(2, withoutHeroic.length);

  return {
    styles: [
      ...withoutHeroic.slice(0, insertIndex),
      heroic,
      ...withoutHeroic.slice(insertIndex),
    ],
    visibleStyleCount: Math.max(visibleStyleCount, insertIndex + 1),
  };
}

// Heroic fantasy female mirrors the direct Multi-Image-to-3D Heroic male path
// with its own approved style template.
function ensureApprovedHeroicFantasyFemaleStyle(
  styles: WorkflowStyleConfig[],
  visibleStyleCount: number,
): { styles: WorkflowStyleConfig[]; visibleStyleCount: number } {
  const heroicFemale = styles.find(
    (style) => style.id === approvedHeroicFantasyFemaleStyle.id,
  );

  if (!heroicFemale) {
    const heroicMaleIndex = styles.findIndex(
      (style) => style.id === approvedHeroicFantasyMaleStyle.id,
    );
    const chibiFemaleIndex = styles.findIndex(
      (style) => style.id === approvedChibiFemaleStyle.id,
    );
    const chibiIndex = styles.findIndex(
      (style) => style.id === approvedChibiStyle.id,
    );
    const insertIndex =
      heroicMaleIndex >= 0
        ? heroicMaleIndex + 1
        : chibiFemaleIndex >= 0
          ? chibiFemaleIndex + 1
          : chibiIndex >= 0
            ? chibiIndex + 1
            : Math.min(2, styles.length);
    const withHeroicFemale = [
      ...styles.slice(0, insertIndex),
      approvedHeroicFantasyFemaleStyle,
      ...styles.slice(insertIndex),
    ].slice(0, maxWorkflowStyles);
    return {
      styles: withHeroicFemale,
      visibleStyleCount,
    };
  }

  const heroicFemaleVisibleIndex = styles
    .filter((style) => style.enabled)
    .findIndex((style) => style.id === approvedHeroicFantasyFemaleStyle.id);
  if (!heroicFemale.enabled || heroicFemaleVisibleIndex < visibleStyleCount) {
    return { styles, visibleStyleCount };
  }

  const withoutHeroicFemale = styles.filter(
    (style) => style.id !== approvedHeroicFantasyFemaleStyle.id,
  );
  const heroicMaleIndex = withoutHeroicFemale.findIndex(
    (style) => style.id === approvedHeroicFantasyMaleStyle.id,
  );
  const chibiFemaleIndex = withoutHeroicFemale.findIndex(
    (style) => style.id === approvedChibiFemaleStyle.id,
  );
  const chibiIndex = withoutHeroicFemale.findIndex(
    (style) => style.id === approvedChibiStyle.id,
  );
  const insertIndex =
    heroicMaleIndex >= 0
      ? heroicMaleIndex + 1
      : chibiFemaleIndex >= 0
        ? chibiFemaleIndex + 1
        : chibiIndex >= 0
          ? chibiIndex + 1
          : Math.min(2, withoutHeroicFemale.length);

  return {
    styles: [
      ...withoutHeroicFemale.slice(0, insertIndex),
      heroicFemale,
      ...withoutHeroicFemale.slice(insertIndex),
    ],
    visibleStyleCount: Math.max(visibleStyleCount, insertIndex + 1),
  };
}

function applyLegacyVisibleStyleWindow(
  styles: WorkflowStyleConfig[],
  visibleStyleCount: number,
): WorkflowStyleConfig[] {
  const enabledIndexes = styles
    .map((style, index) => (style.enabled ? index : -1))
    .filter((index) => index >= 0);

  if (enabledIndexes.length <= visibleStyleCount) {
    return styles;
  }

  const publicIndexes = new Set(enabledIndexes.slice(0, visibleStyleCount));
  return styles.map((style, index) =>
    style.enabled && !publicIndexes.has(index)
      ? { ...style, enabled: false }
      : style,
  );
}

function publicStyleCount(styles: WorkflowStyleConfig[]): number {
  return styles.filter((style) => style.enabled).length;
}

function normalizeWorkflowStyle(
  rawStyle: z.infer<typeof rawStyleSchema>,
  index: number,
): WorkflowStyleConfig | null {
  const id = normalizeStyleId(rawStyle.id ?? rawStyle.label);
  const label = rawStyle.label.trim();
  const prompt = rawStyle.prompt.trim();

  if (!id || !label || !prompt) {
    return null;
  }

  const generationWorkflow =
    rawStyle.generationWorkflow ?? "creative_lab_figure";

  return {
    id: id || `style_${index + 1}`,
    label,
    productType: rawStyle.productType ?? "figurine",
    proofMode: rawStyle.proofMode ?? "generated_options",
    ...(rawStyle.proofRendering === "realistic_person"
      ? { proofRendering: "realistic_person" as const }
      : {}),
    ...(rawStyle.proofRendering === "realistic_person" && rawStyle.proofOutfit
      ? { proofOutfit: rawStyle.proofOutfit }
      : {}),
    generationWorkflow,
    ...(generationWorkflow === "direct_multi_image_to_3d"
      ? normalizeDirectMultiImageProviderSelection({
          provider: rawStyle.provider,
          providerModel: rawStyle.providerModel,
        })
      : {}),
    prompt,
    enabled: rawStyle.enabled ?? true,
    referenceImages: (rawStyle.referenceImages ?? [])
      .map(normalizeWorkflowStyleReferenceImage)
      .filter((image): image is WorkflowStyleReferenceImage => Boolean(image))
      .slice(0, maxWorkflowStyleReferenceImages),
  };
}

function normalizeWorkflowStyleReferenceImage(
  rawImage: NonNullable<
    z.infer<typeof rawStyleSchema>["referenceImages"]
  >[number],
  index: number,
): WorkflowStyleReferenceImage | null {
  const storagePath = rawImage.storagePath.trim();
  if (!referenceImageStoragePathPattern.test(storagePath)) {
    return null;
  }
  const mimeType = normalizeReferenceImageMimeType(rawImage.mimeType);
  if (!mimeType) {
    return null;
  }

  const id = normalizeReferenceImageId(rawImage.id ?? `reference_${index + 1}`);
  if (!id) {
    return null;
  }

  const label = rawImage.label?.trim() || `Reference ${index + 1}`;

  return {
    id,
    label,
    storagePath,
    mimeType,
    enabled: rawImage.enabled ?? true,
  };
}

function normalizeReferenceImageMimeType(
  value: string,
): WorkflowStyleReferenceImage["mimeType"] | null {
  if (value === "image/jpeg" || value === "image/png") {
    return value;
  }

  return null;
}

function normalizeStyleId(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replaceAll("-", "_")
    .replaceAll(/\s+/g, "_")
    .replaceAll(/[^a-z0-9_]/g, "")
    .slice(0, 80);
}

function normalizeReferenceImageId(value: string): string {
  return value
    .trim()
    .replaceAll(/\s+/g, "_")
    .replaceAll(/[^a-zA-Z0-9_-]/g, "")
    .slice(0, 80);
}

function clampInteger(
  value: number | undefined,
  min: number,
  max: number,
  fallback: number,
): number {
  if (!Number.isInteger(value)) {
    return Math.min(Math.max(fallback, min), max);
  }

  return Math.min(Math.max(value as number, min), max);
}
