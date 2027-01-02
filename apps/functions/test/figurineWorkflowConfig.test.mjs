import assert from "node:assert/strict";
import test from "node:test";

import {
  approvedChibiAirForceEnlistedStyle,
  approvedChibiAirForceOfficerStyle,
  approvedChibiMarineEnlistedStyle,
  approvedChibiNavyEnlistedStyle,
  approvedChibiNavyOfficerStyle,
  approvedChibiPoliceStyle,
  chibiAirForceEnlistedOutfitPrompt,
  chibiAirForceOfficerOutfitPrompt,
  chibiMarineEnlistedOutfitPrompt,
  chibiNavyEnlistedOutfitPrompt,
  chibiNavyOfficerOutfitPrompt,
  chibiPoliceOutfitPrompt,
  maxWorkflowStyleReferenceImages,
  normalizeDirectMultiImageProviderSelection,
  normalizeFigurineWorkflowConfig,
  publicFigurineWorkflowConfig,
  templateFaceSwapFemaleCollectiblePrompt,
  validateFigurineWorkflowConfigInput,
  visibleWorkflowStyles,
} from "../lib/figurineWorkflowConfig.js";

function styleWithReferenceImages(referenceImages) {
  return {
    label: "Creative Lab Figure",
    id: "creative_lab_figure",
    productType: "figurine",
    prompt: "Smooth toy figure proof.",
    enabled: true,
    referenceImages,
  };
}

test("workflow config keeps old styles valid without reference images", () => {
  const config = normalizeFigurineWorkflowConfig({
    styles: [
      {
        label: "Creative Lab Figure",
        id: "creative_lab_figure",
        prompt: "Smooth toy figure proof.",
      },
    ],
  });

  assert.deepEqual(config.styles[0].referenceImages, []);
});

test("workflow config keeps up to four valid per-style reference images", () => {
  const referenceImages = Array.from({ length: 5 }, (_value, index) => ({
    id: `reference-${index + 1}`,
    label: `Reference ${index + 1}`,
    storagePath: `admin/workflow-style-references/creative_lab_figure/reference-${index + 1}.png`,
    mimeType: "image/png",
    enabled: index !== 1,
  }));
  const config = normalizeFigurineWorkflowConfig({
    styles: [styleWithReferenceImages(referenceImages)],
  });

  assert.equal(
    config.styles[0].referenceImages.length,
    maxWorkflowStyleReferenceImages,
  );
  assert.equal(config.styles[0].referenceImages[0].id, "reference-1");
  assert.equal(config.styles[0].referenceImages[1].enabled, false);
});

test("workflow config drops invalid reference image paths and MIME types", () => {
  const config = normalizeFigurineWorkflowConfig({
    styles: [
      styleWithReferenceImages([
        {
          id: "valid",
          label: "Valid",
          storagePath:
            "admin/workflow-style-references/creative_lab_figure/valid-ref.png",
          mimeType: "image/png",
        },
        {
          id: "bad-path",
          label: "Bad path",
          storagePath: "uploads/user/job/source.png",
          mimeType: "image/png",
        },
        {
          id: "bad-mime",
          label: "Bad MIME",
          storagePath:
            "admin/workflow-style-references/creative_lab_figure/bad-mime.webp",
          mimeType: "image/webp",
        },
      ]),
    ],
  });

  assert.deepEqual(
    config.styles[0].referenceImages.map((image) => image.id),
    ["valid"],
  );
});

test("default workflow config exposes only the approved Chibi public styles", () => {
  const config = normalizeFigurineWorkflowConfig({});
  const visibleIds = visibleWorkflowStyles(config).map((style) => style.id);

  assert.deepEqual(visibleIds, [
    "chibi_figure",
    "chibi_female",
    "chibi_photo_male",
    "chibi_photo_female",
  ]);
  assert.equal(config.visibleStyleCount, 4);
  assert.equal(
    config.styles.find((style) => style.id === "creative_lab_figure")?.enabled,
    false,
  );
  assert.equal(
    config.styles.find((style) => style.id === "chibi_female")
      ?.generationWorkflow,
    "creative_lab_figure",
  );
  assert.equal(
    config.styles.find((style) => style.id === "chibi_female")?.proofMode,
    "template_face_swap",
  );
  assert.equal(
    config.styles.find((style) => style.id === "chibi_female")?.prompt,
    templateFaceSwapFemaleCollectiblePrompt,
  );
  assert.match(
    templateFaceSwapFemaleCollectiblePrompt,
    /royal-blue cape/,
  );
  assert.match(
    templateFaceSwapFemaleCollectiblePrompt,
    /plain blue diamond-shaped chest emblem/,
  );
  assert.match(
    templateFaceSwapFemaleCollectiblePrompt,
    /plain white skirt with no gold vertical lines or decorative striping/,
  );
  assert.match(
    templateFaceSwapFemaleCollectiblePrompt,
    /swept crescent-like gold guard, blue diamond accent, blue grip, and subtle blade engraving/,
  );
  assert.match(
    templateFaceSwapFemaleCollectiblePrompt,
    /smooth vinyl-toy materials/,
  );
  assert.match(
    templateFaceSwapFemaleCollectiblePrompt,
    /Do not add a base, pedestal/,
  );
  assert.equal(
    config.styles.find((style) => style.id === "chibi_photo_male")
      ?.proofRendering,
    "realistic_person",
  );
  assert.equal(
    config.styles.find((style) => style.id === "chibi_photo_female")
      ?.proofRendering,
    "realistic_person",
  );
  assert.equal(
    config.styles.find((style) => style.id === "heroic_fantasy_male")
      ?.generationWorkflow,
    "direct_multi_image_to_3d",
  );
  assert.equal(
    config.styles.find((style) => style.id === "heroic_fantasy_male")?.enabled,
    false,
  );
  assert.equal(
    config.styles.find((style) => style.id === "heroic_fantasy_female")
      ?.generationWorkflow,
    "direct_multi_image_to_3d",
  );
  assert.equal(
    config.styles.find((style) => style.id === "heroic_fantasy_female")
      ?.proofMode,
    "template_face_swap",
  );
  assert.equal(
    config.styles.find((style) => style.id === "heroic_fantasy_female")
      ?.enabled,
    false,
  );
  assert.equal(
    config.styles.find((style) => style.id === "emoji_avatar")?.enabled,
    false,
  );
  assert.equal(
    config.styles.find((style) => style.id === "bobblehead")?.enabled,
    false,
  );
  assert.equal(
    config.styles.find((style) => style.id === "cartoon_figure")?.enabled,
    false,
  );
});

test("saved configs that predate the chibi approval get it back and visible", () => {
  const config = normalizeFigurineWorkflowConfig({
    visibleStyleCount: 1,
    styles: [
      {
        label: "Creative Lab Figure",
        id: "creative_lab_figure",
        prompt: "Smooth toy figure proof.",
      },
      {
        label: "Emoji Avatar",
        id: "emoji_avatar",
        prompt: "Emoji avatar proof.",
      },
    ],
  });

  assert.equal(config.styles[1].id, "chibi_figure");
  assert.equal(config.styles[2].id, "chibi_female");
  assert.equal(config.styles[3].id, "heroic_fantasy_male");
  assert.equal(config.styles[4].id, "heroic_fantasy_female");
  assert.equal(config.visibleStyleCount, 3);
  assert.deepEqual(
    visibleWorkflowStyles(config).map((style) => style.id),
    ["creative_lab_figure", "chibi_figure", "chibi_female"],
  );
  assert.equal(
    config.styles.find((style) => style.id === "heroic_fantasy_male")?.enabled,
    false,
  );
  assert.equal(
    config.styles.find((style) => style.id === "heroic_fantasy_female")
      ?.enabled,
    false,
  );
  assert.equal(
    config.styles.find((style) => style.id === "emoji_avatar")?.enabled,
    false,
  );
});

test("legacy configs with chibi buried outside the visible window move it into view", () => {
  // Mirrors the real adminConfig/figurineWorkflow doc saved 2026-06-19: all
  // five old default styles including chibi_figure, with visibleStyleCount 2.
  const config = normalizeFigurineWorkflowConfig({
    visibleStyleCount: 2,
    styles: [
      {
        label: "Creative Lab Figure",
        id: "creative_lab_figure",
        prompt: "Smooth toy figure proof.",
      },
      {
        label: "Emoji Avatar",
        id: "emoji_avatar",
        prompt: "Emoji avatar proof.",
      },
      {
        label: "Chibi Figure",
        id: "chibi_figure",
        prompt: "Chibi proof.",
      },
      {
        label: "Bobblehead",
        id: "bobblehead",
        prompt: "Bobblehead proof.",
      },
      {
        label: "Cartoon Figure",
        id: "cartoon_figure",
        prompt: "Cartoon proof.",
      },
    ],
  });

  assert.deepEqual(
    visibleWorkflowStyles(config).map((style) => style.id),
    ["creative_lab_figure", "chibi_figure", "chibi_female"],
  );
  assert.equal(config.visibleStyleCount, 3);
  assert.equal(config.styles.length, 8);
  assert.deepEqual(
    config.styles.map((style) => [style.id, style.enabled]),
    [
      ["creative_lab_figure", true],
      ["chibi_figure", true],
      ["chibi_female", true],
      ["heroic_fantasy_male", false],
      ["heroic_fantasy_female", false],
      ["emoji_avatar", false],
      ["bobblehead", false],
      ["cartoon_figure", false],
    ],
  );
});

test("an admin-disabled chibi style stays disabled and hidden", () => {
  const config = normalizeFigurineWorkflowConfig({
    visibleStyleCount: 1,
    styles: [
      {
        label: "Creative Lab Figure",
        id: "creative_lab_figure",
        prompt: "Smooth toy figure proof.",
      },
      {
        label: "Chibi",
        id: "chibi_figure",
        prompt: "Chibi proof.",
        enabled: false,
      },
    ],
  });

  assert.equal(config.visibleStyleCount, 2);
  assert.equal(
    config.styles.find((style) => style.id === "chibi_figure")?.enabled,
    false,
  );
  assert.deepEqual(
    visibleWorkflowStyles(config).map((style) => style.id),
    ["creative_lab_figure", "chibi_female"],
  );
});

test("an admin-disabled heroic style stays disabled and hidden", () => {
  const config = normalizeFigurineWorkflowConfig({
    visibleStyleCount: 2,
    styles: [
      {
        label: "Creative Lab Figure",
        id: "creative_lab_figure",
        prompt: "Smooth toy figure proof.",
      },
      {
        label: "Chibi",
        id: "chibi_figure",
        prompt: "Chibi proof.",
      },
      {
        label: "Heroic Fantasy Male",
        id: "heroic_fantasy_male",
        prompt: "Heroic proof.",
        proofMode: "template_face_swap",
        generationWorkflow: "direct_multi_image_to_3d",
        enabled: false,
      },
    ],
  });

  assert.equal(config.visibleStyleCount, 3);
  assert.equal(
    config.styles.find((style) => style.id === "heroic_fantasy_male")?.enabled,
    false,
  );
  assert.deepEqual(
    visibleWorkflowStyles(config).map((style) => style.id),
    ["creative_lab_figure", "chibi_figure", "chibi_female"],
  );
});

test("an admin-disabled heroic female style stays disabled and hidden", () => {
  const config = normalizeFigurineWorkflowConfig({
    visibleStyleCount: 4,
    styles: [
      {
        label: "Creative Lab Figure",
        id: "creative_lab_figure",
        prompt: "Smooth toy figure proof.",
      },
      {
        label: "Chibi",
        id: "chibi_figure",
        prompt: "Chibi proof.",
      },
      {
        label: "Heroic Fantasy Male",
        id: "heroic_fantasy_male",
        prompt: "Heroic proof.",
        proofMode: "template_face_swap",
        generationWorkflow: "direct_multi_image_to_3d",
      },
      {
        label: "Heroic Fantasy Female",
        id: "heroic_fantasy_female",
        prompt: "Heroic female proof.",
        proofMode: "template_face_swap",
        generationWorkflow: "direct_multi_image_to_3d",
        enabled: false,
      },
    ],
  });

  assert.equal(config.visibleStyleCount, 4);
  assert.equal(
    config.styles.find((style) => style.id === "heroic_fantasy_female")
      ?.enabled,
    false,
  );
  assert.deepEqual(
    visibleWorkflowStyles(config).map((style) => style.id),
    [
      "creative_lab_figure",
      "chibi_figure",
      "chibi_female",
      "heroic_fantasy_male",
    ],
  );
});

test("an admin-disabled chibi female style stays disabled and hidden", () => {
  const config = normalizeFigurineWorkflowConfig({
    visibleStyleCount: 3,
    styles: [
      {
        label: "Creative Lab Figure",
        id: "creative_lab_figure",
        prompt: "Smooth toy figure proof.",
      },
      {
        label: "Chibi",
        id: "chibi_figure",
        prompt: "Chibi proof.",
      },
      {
        label: "Chibi Female",
        id: "chibi_female",
        prompt: "Chibi female proof.",
        proofMode: "template_face_swap",
        generationWorkflow: "creative_lab_figure",
        enabled: false,
      },
      {
        label: "Heroic Fantasy Male",
        id: "heroic_fantasy_male",
        prompt: "Heroic proof.",
        proofMode: "template_face_swap",
        generationWorkflow: "direct_multi_image_to_3d",
      },
    ],
  });

  assert.equal(config.visibleStyleCount, 3);
  assert.equal(
    config.styles.find((style) => style.id === "chibi_female")?.enabled,
    false,
  );
  assert.deepEqual(
    visibleWorkflowStyles(config).map((style) => style.id),
    ["creative_lab_figure", "chibi_figure", "heroic_fantasy_male"],
  );
});

test("style proof mode round-trips and defaults to generated_options", () => {
  const config = normalizeFigurineWorkflowConfig({
    styles: [
      {
        label: "Creative Lab Figure",
        id: "creative_lab_figure",
        prompt: "Smooth toy figure proof.",
      },
      {
        label: "Chibi",
        id: "chibi_figure",
        prompt: "Chibi proof.",
        proofMode: "template_face_swap",
      },
    ],
  });

  assert.equal(config.styles[0].proofMode, "generated_options");
  assert.equal(
    config.styles.find((style) => style.id === "chibi_figure")?.proofMode,
    "template_face_swap",
  );

  const publicConfig = publicFigurineWorkflowConfig(config);
  assert.equal(
    publicConfig.styles.find((style) => style.id === "chibi_figure")?.proofMode,
    "template_face_swap",
  );
});

test("save-path validation rejects invalid payloads instead of defaulting", () => {
  // A style with an empty prompt fails the schema; before this check, the
  // save path silently replaced such payloads with the full defaults.
  const invalidResult = validateFigurineWorkflowConfigInput({
    styles: [{ label: "Chibi", id: "chibi_figure", prompt: "" }],
  });
  assert.ok(typeof invalidResult === "string" && invalidResult.length > 0);

  const validResult = validateFigurineWorkflowConfigInput({
    visibleStyleCount: 2,
    styles: [
      {
        label: "Chibi",
        id: "chibi_figure",
        prompt: "Chibi proof.",
        proofMode: "template_face_swap",
      },
    ],
  });
  assert.equal(validResult, null);
});

test("style generation workflow round-trips and defaults to Creative Lab", () => {
  const config = normalizeFigurineWorkflowConfig({
    styles: [
      {
        label: "Creative Lab Figure",
        id: "creative_lab_figure",
        prompt: "Smooth toy figure proof.",
      },
      {
        label: "Heroic Fantasy Male",
        id: "heroic_fantasy_male",
        prompt: "Heroic proof.",
        generationWorkflow: "direct_multi_image_to_3d",
      },
      {
        label: "Heroic Fantasy Female",
        id: "heroic_fantasy_female",
        prompt: "Heroic female proof.",
        generationWorkflow: "direct_multi_image_to_3d",
      },
    ],
  });

  assert.equal(config.styles[0].generationWorkflow, "creative_lab_figure");
  assert.equal(
    config.styles.find((style) => style.id === "heroic_fantasy_male")
      ?.generationWorkflow,
    "direct_multi_image_to_3d",
  );
  assert.equal(
    config.styles.find((style) => style.id === "heroic_fantasy_female")
      ?.generationWorkflow,
    "direct_multi_image_to_3d",
  );

  const publicConfig = publicFigurineWorkflowConfig(config);
  assert.equal(
    publicConfig.styles.find((style) => style.id === "heroic_fantasy_male")
      ?.generationWorkflow,
    "direct_multi_image_to_3d",
  );
  assert.equal(
    publicConfig.styles.find((style) => style.id === "heroic_fantasy_female")
      ?.generationWorkflow,
    "direct_multi_image_to_3d",
  );
});

test("save-path validation rejects configs with no public styles", () => {
  const result = validateFigurineWorkflowConfigInput({
    visibleStyleCount: 2,
    styles: [
      {
        label: "Creative Lab Figure",
        id: "creative_lab_figure",
        prompt: "Smooth toy figure proof.",
        enabled: false,
      },
      {
        label: "Chibi",
        id: "chibi_figure",
        prompt: "Chibi proof.",
        enabled: false,
      },
      {
        label: "Chibi Female",
        id: "chibi_female",
        prompt: "Chibi female proof.",
        enabled: false,
        proofMode: "template_face_swap",
        generationWorkflow: "creative_lab_figure",
      },
      {
        label: "Heroic Fantasy Male",
        id: "heroic_fantasy_male",
        prompt: "Heroic proof.",
        enabled: false,
        generationWorkflow: "direct_multi_image_to_3d",
      },
      {
        label: "Heroic Fantasy Female",
        id: "heroic_fantasy_female",
        prompt: "Heroic female proof.",
        enabled: false,
        generationWorkflow: "direct_multi_image_to_3d",
      },
    ],
  });

  assert.match(result ?? "", /At least one style/);
});

test("public workflow config strips prompt references and storage paths", () => {
  const config = normalizeFigurineWorkflowConfig({
    baseProofPrompt:
      "Create a figurine proof from the customer source photo with admin-only direction.",
    styles: [
      styleWithReferenceImages([
        {
          id: "valid",
          label: "Valid",
          storagePath:
            "admin/workflow-style-references/creative_lab_figure/valid-ref.png",
          mimeType: "image/png",
        },
      ]),
    ],
  });
  const publicConfig = publicFigurineWorkflowConfig(config);

  assert.equal(publicConfig.baseProofPrompt, "Server-managed proof prompt.");
  assert.equal(publicConfig.styles[0].prompt, "Server-managed style prompt.");
  assert.deepEqual(publicConfig.styles[0].referenceImages, []);
});

test("public workflow config keeps proofRendering but never the outfit prompt", () => {
  const config = normalizeFigurineWorkflowConfig({
    styles: [
      {
        label: "Chibi Police",
        id: "chibi_police",
        prompt: "Police proof.",
        proofRendering: "realistic_person",
        proofOutfit: "a navy police uniform.",
      },
      {
        label: "Chibi",
        id: "chibi_figure",
        prompt: "Chibi proof.",
        proofMode: "template_face_swap",
      },
    ],
  });
  const publicConfig = publicFigurineWorkflowConfig(config);
  const police = publicConfig.styles.find((style) => style.id === "chibi_police");
  const chibi = publicConfig.styles.find((style) => style.id === "chibi_figure");

  // The storefront shows one concept for realistic_person styles.
  assert.equal(police?.proofRendering, "realistic_person");
  assert.equal("proofOutfit" in (police ?? {}), false);
  assert.equal("proofRendering" in (chibi ?? {}), false);
});

test("direct styles default to the Hi3D provider with its default model", () => {
  const config = normalizeFigurineWorkflowConfig({
    styles: [
      {
        id: "heroic_fantasy_male",
        label: "Heroic Fantasy Male",
        proofMode: "template_face_swap",
        generationWorkflow: "direct_multi_image_to_3d",
        prompt: "Face swap task prompt.",
      },
    ],
  });
  const heroic = config.styles.find(
    (style) => style.id === "heroic_fantasy_male",
  );

  assert.equal(heroic.provider, "hi3d");
  assert.equal(heroic.providerModel, "hitem3dv2.1");
});

test("direct styles keep an explicit Meshy provider selection", () => {
  const config = normalizeFigurineWorkflowConfig({
    styles: [
      {
        id: "heroic_fantasy_male",
        label: "Heroic Fantasy Male",
        proofMode: "template_face_swap",
        generationWorkflow: "direct_multi_image_to_3d",
        provider: "meshy",
        providerModel: "meshy-6",
        prompt: "Face swap task prompt.",
      },
    ],
  });
  const heroic = config.styles.find(
    (style) => style.id === "heroic_fantasy_male",
  );

  assert.equal(heroic.provider, "meshy");
  assert.equal(heroic.providerModel, "meshy-6");
});

test("direct styles coerce unknown providers and models to valid defaults", () => {
  const config = normalizeFigurineWorkflowConfig({
    styles: [
      {
        id: "heroic_fantasy_male",
        label: "Heroic Fantasy Male",
        proofMode: "template_face_swap",
        generationWorkflow: "direct_multi_image_to_3d",
        provider: "tripo",
        providerModel: "tripo-v3.1",
        prompt: "Face swap task prompt.",
      },
      {
        id: "heroic_fantasy_female",
        label: "Heroic Fantasy Female",
        proofMode: "template_face_swap",
        generationWorkflow: "direct_multi_image_to_3d",
        provider: "hi3d",
        providerModel: "not-a-model",
        prompt: "Face swap task prompt.",
      },
    ],
  });
  const male = config.styles.find(
    (style) => style.id === "heroic_fantasy_male",
  );
  const female = config.styles.find(
    (style) => style.id === "heroic_fantasy_female",
  );

  assert.equal(male.provider, "hi3d");
  assert.equal(male.providerModel, "hitem3dv2.1");
  assert.equal(female.provider, "hi3d");
  assert.equal(female.providerModel, "hitem3dv2.1");
});

test("creative lab styles carry no provider fields", () => {
  const config = normalizeFigurineWorkflowConfig({
    styles: [
      {
        id: "chibi_figure",
        label: "Chibi",
        generationWorkflow: "creative_lab_figure",
        provider: "hi3d",
        providerModel: "hitem3dv2.1",
        prompt: "Chibi prompt.",
      },
    ],
  });
  const chibi = config.styles.find((style) => style.id === "chibi_figure");

  assert.equal(chibi.provider, undefined);
  assert.equal(chibi.providerModel, undefined);
});

test("normalizeDirectMultiImageProviderSelection resets model on provider switch", () => {
  assert.deepEqual(
    normalizeDirectMultiImageProviderSelection({ provider: "meshy" }),
    { provider: "meshy", providerModel: "meshy-6" },
  );
  assert.deepEqual(
    normalizeDirectMultiImageProviderSelection({
      provider: "hi3d",
      providerModel: "scene-portraitv2.1",
    }),
    { provider: "hi3d", providerModel: "scene-portraitv2.1" },
  );
  assert.deepEqual(normalizeDirectMultiImageProviderSelection({}), {
    provider: "hi3d",
    providerModel: "hitem3dv2.1",
  });
});

test("Chibi police mirrors Chibi male with an outfit and ships disabled by default", () => {
  const config = normalizeFigurineWorkflowConfig({});
  const police = config.styles.find((style) => style.id === "chibi_police");
  const chibiMale = config.styles.find(
    (style) => style.id === "chibi_photo_male",
  );

  assert.equal(police.label, "Chibi Police");
  assert.equal(police.enabled, false);
  assert.equal(police.proofMode, chibiMale.proofMode);
  assert.equal(police.proofRendering, chibiMale.proofRendering);
  assert.equal(police.generationWorkflow, chibiMale.generationWorkflow);
  assert.equal(police.provider, undefined);
  assert.deepEqual(police.referenceImages, []);
  assert.equal(police.proofOutfit, chibiPoliceOutfitPrompt);
  assert.match(chibiPoliceOutfitPrompt, /police officer uniform/);
  assert.match(chibiPoliceOutfitPrompt, /no words, letters, numbers/);
  assert.match(chibiPoliceOutfitPrompt, /no firearm/);
  assert.equal(chibiMale.proofOutfit, undefined);
  assert.ok(!visibleWorkflowStyles(config).some((s) => s.id === "chibi_police"));
});

test("Chibi US Navy Enlisted mirrors Chibi male with a dress-blues outfit and ships disabled", () => {
  const config = normalizeFigurineWorkflowConfig({});
  const navy = config.styles.find((style) => style.id === "chibi_navy_enlisted");
  const chibiMale = config.styles.find(
    (style) => style.id === "chibi_photo_male",
  );

  assert.equal(navy.label, "Chibi US Navy Enlisted");
  assert.equal(navy.enabled, false);
  assert.equal(navy.proofMode, chibiMale.proofMode);
  assert.equal(navy.proofRendering, chibiMale.proofRendering);
  assert.equal(navy.generationWorkflow, chibiMale.generationWorkflow);
  assert.equal(navy.provider, undefined);
  assert.deepEqual(navy.referenceImages, []);
  // Men only: same style prompt as Chibi male.
  assert.equal(navy.prompt, chibiMale.prompt);
  assert.equal(navy.proofOutfit, chibiNavyEnlistedOutfitPrompt);
  assert.match(chibiNavyEnlistedOutfitPrompt, /Service Dress Blue uniform, worn by a man/);
  assert.match(chibiNavyEnlistedOutfitPrompt, /square sailor collar/);
  assert.match(chibiNavyEnlistedOutfitPrompt, /black neckerchief/);
  assert.match(chibiNavyEnlistedOutfitPrompt, /white "Dixie cup" hat/);
  assert.match(chibiNavyEnlistedOutfitPrompt, /full face, eyebrows, and hairline stay visible/);
  assert.match(chibiNavyEnlistedOutfitPrompt, /no words, letters, numbers, or name tapes/);
  assert.match(chibiNavyEnlistedOutfitPrompt, /no official seals, branch emblems, anchors, eagles/);
  assert.ok(
    !visibleWorkflowStyles(config).some((s) => s.id === "chibi_navy_enlisted"),
  );

  const seeded = normalizeFigurineWorkflowConfig({
    styles: [{ ...approvedChibiNavyEnlistedStyle, enabled: true }],
  });
  assert.equal(seeded.styles[0].proofOutfit, chibiNavyEnlistedOutfitPrompt);
  assert.equal(
    "proofOutfit" in publicFigurineWorkflowConfig(seeded).styles[0],
    false,
  );
});

test("the style cap leaves room for the whole style line", () => {
  const defaults = normalizeFigurineWorkflowConfig({});
  // Every checked-in default survives; none is cut off by the cap.
  for (const id of ["chibi_navy_officer", "cartoon_figure", "bobblehead"]) {
    assert.ok(defaults.styles.some((style) => style.id === id), id);
  }

  // A saved config with more than the old 12-style cap still validates
  // and keeps every style, instead of falling back to the defaults.
  const extra = Array.from({ length: 6 }, (_, index) => ({
    ...approvedChibiNavyOfficerStyle,
    id: `cap_check_${index}`,
    label: `Cap Check ${index}`,
  }));
  const saved = { styles: [...defaults.styles, ...extra] };
  assert.ok(saved.styles.length > 12);
  assert.equal(validateFigurineWorkflowConfigInput(saved), null);
  const normalized = normalizeFigurineWorkflowConfig(saved);
  assert.ok(normalized.styles.some((style) => style.id === "cap_check_5"));
});

test("Chibi US Navy Officer mirrors Chibi male with an officer dress-blues outfit and ships disabled", () => {
  const config = normalizeFigurineWorkflowConfig({});
  const officer = config.styles.find((style) => style.id === "chibi_navy_officer");
  const chibiMale = config.styles.find(
    (style) => style.id === "chibi_photo_male",
  );

  assert.equal(officer.label, "Chibi US Navy Officer");
  assert.equal(officer.enabled, false);
  assert.equal(officer.proofMode, chibiMale.proofMode);
  assert.equal(officer.proofRendering, chibiMale.proofRendering);
  assert.equal(officer.generationWorkflow, chibiMale.generationWorkflow);
  assert.equal(officer.provider, undefined);
  assert.deepEqual(officer.referenceImages, []);
  // Men only: same style prompt as Chibi male.
  assert.equal(officer.prompt, chibiMale.prompt);
  assert.equal(officer.proofOutfit, chibiNavyOfficerOutfitPrompt);
  assert.notEqual(chibiNavyOfficerOutfitPrompt, chibiNavyEnlistedOutfitPrompt);
  assert.match(chibiNavyOfficerOutfitPrompt, /officer Service Dress Blue uniform, worn by a man/);
  assert.match(chibiNavyOfficerOutfitPrompt, /double-breasted suit coat/);
  assert.match(chibiNavyOfficerOutfitPrompt, /six smooth, plain domed gold-colored buttons/);
  assert.match(chibiNavyOfficerOutfitPrompt, /black four-in-hand necktie/);
  assert.match(chibiNavyOfficerOutfitPrompt, /white-topped officer's combination cap/);
  assert.match(chibiNavyOfficerOutfitPrompt, /whole forehead, eyebrows, and hairline stay visible/);
  assert.match(chibiNavyOfficerOutfitPrompt, /no words, letters, numbers, or name tapes/);
  assert.match(chibiNavyOfficerOutfitPrompt, /no official seals, branch emblems, anchors, eagles/);
  assert.ok(
    !visibleWorkflowStyles(config).some((s) => s.id === "chibi_navy_officer"),
  );

  const seeded = normalizeFigurineWorkflowConfig({
    styles: [{ ...approvedChibiNavyOfficerStyle, enabled: true }],
  });
  assert.equal(seeded.styles[0].proofOutfit, chibiNavyOfficerOutfitPrompt);
  assert.equal(
    "proofOutfit" in publicFigurineWorkflowConfig(seeded).styles[0],
    false,
  );
});

test("Chibi US Air Force Enlisted mirrors Chibi male with a service dress outfit and ships disabled", () => {
  const config = normalizeFigurineWorkflowConfig({});
  const airman = config.styles.find(
    (style) => style.id === "chibi_air_force_enlisted",
  );
  const chibiMale = config.styles.find(
    (style) => style.id === "chibi_photo_male",
  );

  assert.equal(airman.label, "Chibi US Air Force Enlisted");
  assert.equal(airman.enabled, false);
  assert.equal(airman.proofMode, chibiMale.proofMode);
  assert.equal(airman.proofRendering, chibiMale.proofRendering);
  assert.equal(airman.generationWorkflow, chibiMale.generationWorkflow);
  assert.equal(airman.provider, undefined);
  assert.deepEqual(airman.referenceImages, []);
  // Men only: same style prompt as Chibi male.
  assert.equal(airman.prompt, chibiMale.prompt);
  assert.equal(airman.proofOutfit, chibiAirForceEnlistedOutfitPrompt);
  assert.match(chibiAirForceEnlistedOutfitPrompt, /Air Force enlisted service dress uniform, worn by a man/);
  assert.match(chibiAirForceEnlistedOutfitPrompt, /single-breasted suit coat with notched lapels/);
  assert.match(chibiAirForceEnlistedOutfitPrompt, /three smooth, plain domed silver-colored buttons/);
  assert.match(chibiAirForceEnlistedOutfitPrompt, /light blue long-sleeved dress shirt/);
  assert.match(chibiAirForceEnlistedOutfitPrompt, /only three simple silver-gray V-shaped stripes/);
  assert.match(chibiAirForceEnlistedOutfitPrompt, /no lapel pins, discs, or letters/);
  assert.match(chibiAirForceEnlistedOutfitPrompt, /no star, circle, or any other design in the center/);
  assert.match(chibiAirForceEnlistedOutfitPrompt, /enlisted flight cap/);
  assert.match(chibiAirForceEnlistedOutfitPrompt, /whole forehead, eyebrows, and hairline stay visible/);
  assert.match(chibiAirForceEnlistedOutfitPrompt, /no words, letters, numbers, or name tapes/);
  assert.match(chibiAirForceEnlistedOutfitPrompt, /no official seals, branch emblems, wings, eagles/);
  for (const other of [chibiNavyEnlistedOutfitPrompt, chibiNavyOfficerOutfitPrompt]) {
    assert.notEqual(chibiAirForceEnlistedOutfitPrompt, other);
  }
  assert.ok(
    !visibleWorkflowStyles(config).some((s) => s.id === "chibi_air_force_enlisted"),
  );

  const seeded = normalizeFigurineWorkflowConfig({
    styles: [{ ...approvedChibiAirForceEnlistedStyle, enabled: true }],
  });
  assert.equal(seeded.styles[0].proofOutfit, chibiAirForceEnlistedOutfitPrompt);
  assert.equal(
    "proofOutfit" in publicFigurineWorkflowConfig(seeded).styles[0],
    false,
  );
});

test("Chibi US Air Force Officer mirrors Chibi male with an officer service dress outfit and ships disabled", () => {
  const config = normalizeFigurineWorkflowConfig({});
  const officer = config.styles.find(
    (style) => style.id === "chibi_air_force_officer",
  );
  const chibiMale = config.styles.find(
    (style) => style.id === "chibi_photo_male",
  );

  assert.equal(officer.label, "Chibi US Air Force Officer");
  assert.equal(officer.enabled, false);
  assert.equal(officer.proofMode, chibiMale.proofMode);
  assert.equal(officer.proofRendering, chibiMale.proofRendering);
  assert.equal(officer.generationWorkflow, chibiMale.generationWorkflow);
  assert.equal(officer.provider, undefined);
  assert.deepEqual(officer.referenceImages, []);
  // Men only: same style prompt as Chibi male.
  assert.equal(officer.prompt, chibiMale.prompt);
  assert.equal(officer.proofOutfit, chibiAirForceOfficerOutfitPrompt);
  assert.match(chibiAirForceOfficerOutfitPrompt, /Air Force officer service dress uniform, worn by a man/);
  assert.match(chibiAirForceOfficerOutfitPrompt, /single-breasted suit coat \(a medium blue-gray, clearly grayer and lighter than navy\) with notched lapels/);
  assert.match(chibiAirForceOfficerOutfitPrompt, /exactly three small ribbon bars, each one solid color/);
  assert.match(chibiAirForceOfficerOutfitPrompt, /three smooth, plain domed silver-colored buttons/);
  assert.match(chibiAirForceOfficerOutfitPrompt, /narrow shoulder epaulet on each shoulder/);
  assert.match(chibiAirForceOfficerOutfitPrompt, /two small smooth parallel silver bars/);
  assert.match(chibiAirForceOfficerOutfitPrompt, /thin flat band of slightly darker blue braid/);
  assert.match(chibiAirForceOfficerOutfitPrompt, /no lapel pins, discs, or letters/);
  assert.match(chibiAirForceOfficerOutfitPrompt, /officer's service cap/);
  assert.match(chibiAirForceOfficerOutfitPrompt, /no eagle, shield, stars, clouds, or crest/);
  assert.match(chibiAirForceOfficerOutfitPrompt, /whole forehead, eyebrows, and hairline stay visible/);
  assert.match(chibiAirForceOfficerOutfitPrompt, /no words, letters, numbers, or name tapes/);
  assert.match(chibiAirForceOfficerOutfitPrompt, /no official seals, branch emblems, wings, eagles/);
  assert.doesNotMatch(chibiAirForceOfficerOutfitPrompt, /flight cap/);
  assert.doesNotMatch(chibiAirForceOfficerOutfitPrompt, /chevron of/);
  for (const other of [
    chibiAirForceEnlistedOutfitPrompt,
    chibiNavyEnlistedOutfitPrompt,
    chibiNavyOfficerOutfitPrompt,
  ]) {
    assert.notEqual(chibiAirForceOfficerOutfitPrompt, other);
  }
  assert.ok(
    !visibleWorkflowStyles(config).some((s) => s.id === "chibi_air_force_officer"),
  );

  const seeded = normalizeFigurineWorkflowConfig({
    styles: [{ ...approvedChibiAirForceOfficerStyle, enabled: true }],
  });
  assert.equal(seeded.styles[0].proofOutfit, chibiAirForceOfficerOutfitPrompt);
  assert.equal(
    "proofOutfit" in publicFigurineWorkflowConfig(seeded).styles[0],
    false,
  );
});

test("Chibi US Marine Enlisted mirrors Chibi male with a Blue Dress outfit and ships disabled", () => {
  const config = normalizeFigurineWorkflowConfig({});
  const marine = config.styles.find(
    (style) => style.id === "chibi_marine_enlisted",
  );
  const chibiMale = config.styles.find(
    (style) => style.id === "chibi_photo_male",
  );

  assert.equal(marine.label, "Chibi US Marine Enlisted");
  assert.equal(marine.enabled, false);
  assert.equal(marine.proofMode, chibiMale.proofMode);
  assert.equal(marine.proofRendering, chibiMale.proofRendering);
  assert.equal(marine.generationWorkflow, chibiMale.generationWorkflow);
  assert.equal(marine.provider, undefined);
  assert.deepEqual(marine.referenceImages, []);
  // Men only: same style prompt as Chibi male.
  assert.equal(marine.prompt, chibiMale.prompt);
  assert.equal(marine.proofOutfit, chibiMarineEnlistedOutfitPrompt);
  assert.match(chibiMarineEnlistedOutfitPrompt, /Marine Corps enlisted Blue Dress uniform, worn by a man/);
  assert.match(chibiMarineEnlistedOutfitPrompt, /high standing collar that closes at the throat, no lapels/);
  assert.match(chibiMarineEnlistedOutfitPrompt, /seven smooth, plain domed gold-colored buttons/);
  assert.match(chibiMarineEnlistedOutfitPrompt, /thin red piping along the edges of the collar/);
  assert.match(chibiMarineEnlistedOutfitPrompt, /no collar emblems, pins, or badges/);
  assert.match(chibiMarineEnlistedOutfitPrompt, /white web belt/);
  assert.match(chibiMarineEnlistedOutfitPrompt, /three simple gold V-shaped stripes pointing up on a red backing/);
  assert.match(chibiMarineEnlistedOutfitPrompt, /no crossed rifles, rockers/);
  assert.match(chibiMarineEnlistedOutfitPrompt, /light sky blue dress trousers \(a pale powder blue/);
  assert.match(chibiMarineEnlistedOutfitPrompt, /a smooth front with no pockets/);
  assert.match(chibiMarineEnlistedOutfitPrompt, /scarlet red stripe down the outer seam of each leg/);
  assert.match(chibiMarineEnlistedOutfitPrompt, /white Marine frame cap/);
  assert.match(chibiMarineEnlistedOutfitPrompt, /white front is completely blank, with no eagle, globe, anchor, badge, or crest/);
  assert.match(chibiMarineEnlistedOutfitPrompt, /whole forehead, eyebrows, and hairline stay visible/);
  assert.match(chibiMarineEnlistedOutfitPrompt, /no words, letters, numbers, or name tapes/);
  assert.match(chibiMarineEnlistedOutfitPrompt, /no official seals, branch emblems, eagles, globes, anchors/);
  for (const other of [
    chibiAirForceEnlistedOutfitPrompt,
    chibiAirForceOfficerOutfitPrompt,
    chibiNavyEnlistedOutfitPrompt,
    chibiNavyOfficerOutfitPrompt,
  ]) {
    assert.notEqual(chibiMarineEnlistedOutfitPrompt, other);
  }
  assert.ok(
    !visibleWorkflowStyles(config).some((s) => s.id === "chibi_marine_enlisted"),
  );

  const seeded = normalizeFigurineWorkflowConfig({
    styles: [{ ...approvedChibiMarineEnlistedStyle, enabled: true }],
  });
  assert.equal(seeded.styles[0].proofOutfit, chibiMarineEnlistedOutfitPrompt);
  assert.equal(
    "proofOutfit" in publicFigurineWorkflowConfig(seeded).styles[0],
    false,
  );
});

test("proofOutfit survives normalization only on realistic_person styles", () => {
  const config = normalizeFigurineWorkflowConfig({
    visibleStyleCount: 3,
    styles: [
      { ...approvedChibiPoliceStyle, enabled: true },
      {
        id: "stylized_outfit",
        label: "Stylized outfit",
        proofMode: "generated_options",
        proofOutfit: "a chef coat",
        prompt: "Stylized prompt.",
      },
      {
        id: "blank_outfit",
        label: "Blank outfit",
        proofMode: "generated_options",
        proofRendering: "realistic_person",
        proofOutfit: "   ",
        prompt: "Realistic prompt.",
      },
    ],
  });
  const byId = Object.fromEntries(config.styles.map((s) => [s.id, s]));

  assert.equal(byId.chibi_police.proofOutfit, chibiPoliceOutfitPrompt);
  assert.equal(byId.chibi_police.enabled, true);
  assert.equal(byId.stylized_outfit.proofOutfit, undefined);
  assert.equal(byId.blank_outfit.proofOutfit, undefined);
  assert.equal(
    validateFigurineWorkflowConfigInput({
      styles: [{ ...approvedChibiPoliceStyle, enabled: true }],
    }),
    null,
  );
  assert.match(
    validateFigurineWorkflowConfigInput({
      styles: [
        {
          ...approvedChibiPoliceStyle,
          enabled: true,
          proofOutfit: "x".repeat(2001),
        },
      ],
    }),
    /proofOutfit/,
  );
});
