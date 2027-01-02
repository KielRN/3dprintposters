import assert from "node:assert/strict";
import test from "node:test";

import {
  buildFigurineProofPrompt,
  buildReferenceImageGenerationMetadata,
  buildVertexImageGenerationConfig,
  buildVertexUserParts,
  nearestSupportedAspectRatio,
  readImageDimensions,
  resolveTemplateFaceSwapPrompt,
} from "../lib/aiProvider.js";
import {
  approvedChibiAirForceEnlistedStyle,
  approvedChibiAirForceOfficerStyle,
  approvedChibiMarineEnlistedStyle,
  approvedChibiNavyEnlistedStyle,
  approvedChibiNavyOfficerStyle,
  approvedChibiPoliceStyle,
  defaultTemplateFaceSwapPrompt,
} from "../lib/figurineWorkflowConfig.js";

test("Vertex user parts append style references after source image", () => {
  const parts = buildVertexUserParts({
    promptText: "Generate a figurine proof.",
    sourceImageBuffer: Buffer.from("source-image"),
    sourceMimeType: "image/jpeg",
    referenceImages: [
      {
        id: "reference-1",
        mimeType: "image/png",
        imageBuffer: Buffer.from("style-reference"),
      },
    ],
  });

  assert.equal(parts.length, 3);
  assert.equal(parts[0].text, "Generate a figurine proof.");
  assert.equal(parts[1].inlineData.mimeType, "image/jpeg");
  assert.equal(
    parts[1].inlineData.data,
    Buffer.from("source-image").toString("base64"),
  );
  assert.equal(parts[2].inlineData.mimeType, "image/png");
  assert.equal(
    parts[2].inlineData.data,
    Buffer.from("style-reference").toString("base64"),
  );
});

test("reference image metadata stores counts and IDs without paths", () => {
  const metadata = buildReferenceImageGenerationMetadata([
    {
      id: "reference-1",
      label: "Round toy finish",
      storagePath:
        "admin/workflow-style-references/creative_lab_figure/reference-1.png",
      mimeType: "image/png",
      enabled: true,
    },
    {
      id: "reference-2",
      label: "Disabled",
      storagePath:
        "admin/workflow-style-references/creative_lab_figure/reference-2.png",
      mimeType: "image/png",
      enabled: false,
    },
  ]);

  assert.deepEqual(metadata, {
    referenceImageCount: 1,
    referenceImageIds: ["reference-1"],
  });
  assert.doesNotMatch(JSON.stringify(metadata), /admin\/workflow|https?:\/\//);
});

test("template face swap sends the style prompt verbatim, defaulting when blank", () => {
  assert.equal(
    resolveTemplateFaceSwapPrompt("My exact swap instruction."),
    "My exact swap instruction.",
  );
  assert.equal(
    resolveTemplateFaceSwapPrompt("   "),
    defaultTemplateFaceSwapPrompt,
  );
  assert.equal(
    resolveTemplateFaceSwapPrompt(undefined),
    defaultTemplateFaceSwapPrompt,
  );
  assert.match(
    defaultTemplateFaceSwapPrompt,
    /Preserve every costume and surface detail at full sharpness/,
  );
});

test("nearest supported aspect ratio matches the exp-011 template shape", () => {
  // 1122x1402 is the known-good exp-011 Creative Lab input.
  assert.equal(nearestSupportedAspectRatio(1122, 1402), "4:5");
  assert.equal(nearestSupportedAspectRatio(1000, 1000), "1:1");
  assert.equal(nearestSupportedAspectRatio(2100, 900), "21:9");
});

test("Vertex generateContent config stays on the original shape without imageConfig", () => {
  assert.deepEqual(buildVertexImageGenerationConfig(), {
    candidateCount: 1,
    responseModalities: ["TEXT", "IMAGE"],
  });
  assert.deepEqual(buildVertexImageGenerationConfig({}), {
    candidateCount: 1,
    responseModalities: ["TEXT", "IMAGE"],
  });
});

test("Vertex generateContent config carries imageConfig with 2K JPEG output", () => {
  assert.deepEqual(
    buildVertexImageGenerationConfig({ aspectRatio: "4:5", imageSize: "2K" }),
    {
      candidateCount: 1,
      responseModalities: ["TEXT", "IMAGE"],
      imageConfig: {
        aspectRatio: "4:5",
        imageSize: "2K",
        imageOutputOptions: { mimeType: "image/jpeg" },
      },
    },
  );
});

test("image dimensions parse from PNG and JPEG headers", () => {
  const pngWidth = Buffer.alloc(4);
  pngWidth.writeUInt32BE(1122, 0);
  const pngHeight = Buffer.alloc(4);
  pngHeight.writeUInt32BE(1402, 0);
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.from([0, 0, 0, 13]),
    Buffer.from("IHDR"),
    pngWidth,
    pngHeight,
    Buffer.alloc(5),
  ]);
  assert.deepEqual(readImageDimensions(png, "image/png"), {
    width: 1122,
    height: 1402,
  });

  const jpeg = Buffer.from([
    0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x05, 0x7a, 0x04, 0x62, 0x03,
    0x00, 0x00, 0x00, 0x00,
  ]);
  assert.deepEqual(readImageDimensions(jpeg, "image/jpeg"), {
    width: 1122,
    height: 1402,
  });

  assert.equal(readImageDimensions(Buffer.from("not an image"), "image/png"), null);
});

test("realistic_person proof rendering replaces the stylized figurine scaffold", () => {
  const baseInput = {
    jobId: "job-1",
    uid: "uid-1",
    sourceImagePath: "uploads/uid-1/job-1/source.jpg",
    selectedStyle: "chibi_photo_male",
    selectedStyleLabel: "Chibi Male",
    baseProofPrompt: "Create a clean full-body 2D concept image.",
    stylePrompt: "The subject is male; preserve his facial hair exactly.",
  };

  const realistic = buildFigurineProofPrompt({
    ...baseInput,
    proofRendering: "realistic_person",
  });
  assert.match(realistic, /realistic full-body studio portrait/);
  assert.match(realistic, /neutral gray studio background/);
  assert.match(realistic, /Style prompt: The subject is male/);
  assert.doesNotMatch(realistic, /figurine concept image/);
  assert.doesNotMatch(realistic, /Create a clean full-body 2D concept image/);

  const stylized = buildFigurineProofPrompt(baseInput);
  assert.match(stylized, /figurine concept image/);
  assert.match(stylized, /plain white studio background/);
  assert.doesNotMatch(stylized, /realistic full-body studio portrait/);
});

test("realistic_person proofOutfit replaces the customer's clothing lines only", () => {
  const baseInput = {
    jobId: "job-1",
    uid: "uid-1",
    sourceImagePath: "uploads/uid-1/job-1/source.jpg",
    proofRendering: "realistic_person",
  };
  const ownClothes = buildFigurineProofPrompt({
    ...baseInput,
    selectedStyle: "chibi_photo_male",
    selectedStyleLabel: "Chibi Male",
    stylePrompt: "The subject is male.",
  });
  const police = buildFigurineProofPrompt({
    ...baseInput,
    selectedStyle: approvedChibiPoliceStyle.id,
    selectedStyleLabel: approvedChibiPoliceStyle.label,
    stylePrompt: approvedChibiPoliceStyle.prompt,
    proofOutfit: approvedChibiPoliceStyle.proofOutfit,
  });

  assert.match(ownClothes, /body build, and their actual clothing\./);
  assert.match(ownClothes, /If parts of the outfit are not visible/);
  assert.doesNotMatch(ownClothes, /^Outfit:/m);

  assert.match(
    police,
    /^Outfit: replace the person's own clothing entirely, head to toe, with a classic navy-blue police officer uniform/m,
  );
  assert.match(police, /glasses if present, and body build\./);
  assert.doesNotMatch(police, /their actual clothing/);
  assert.doesNotMatch(police, /If parts of the outfit are not visible/);
  assert.match(police, /Selected figurine style: Chibi Police\./);
  assert.match(police, /neutral gray studio background/);
  // Everything after the clothing lines is shared with the no-outfit prompt.
  assert.equal(
    police.split("\n").slice(-5).join("\n"),
    ownClothes.split("\n").slice(-5).join("\n"),
  );
});

test("Chibi US Navy Enlisted proof dresses the man in dress blues and keeps his facial hair", () => {
  const navy = buildFigurineProofPrompt({
    jobId: "job-1",
    uid: "uid-1",
    sourceImagePath: "uploads/uid-1/job-1/source.jpg",
    proofRendering: approvedChibiNavyEnlistedStyle.proofRendering,
    selectedStyle: approvedChibiNavyEnlistedStyle.id,
    selectedStyleLabel: approvedChibiNavyEnlistedStyle.label,
    stylePrompt: approvedChibiNavyEnlistedStyle.prompt,
    proofOutfit: approvedChibiNavyEnlistedStyle.proofOutfit,
  });

  assert.match(
    navy,
    /^Outfit: replace the person's own clothing entirely, head to toe, with the U\.S\. Navy enlisted Service Dress Blue uniform, worn by a man/m,
  );
  assert.match(
    navy,
    /Style prompt: The subject is male; preserve his facial hair \(beard, mustache, stubble, or clean-shaven\) exactly as in the photo\./,
  );
  assert.match(navy, /Selected figurine style: Chibi US Navy Enlisted\./);
  assert.doesNotMatch(navy, /their actual clothing/);
});

test("Chibi US Navy Officer proof dresses the man in officer dress blues and keeps his facial hair", () => {
  const officer = buildFigurineProofPrompt({
    jobId: "job-1",
    uid: "uid-1",
    sourceImagePath: "uploads/uid-1/job-1/source.jpg",
    proofRendering: approvedChibiNavyOfficerStyle.proofRendering,
    selectedStyle: approvedChibiNavyOfficerStyle.id,
    selectedStyleLabel: approvedChibiNavyOfficerStyle.label,
    stylePrompt: approvedChibiNavyOfficerStyle.prompt,
    proofOutfit: approvedChibiNavyOfficerStyle.proofOutfit,
  });

  assert.match(
    officer,
    /^Outfit: replace the person's own clothing entirely, head to toe, with the U\.S\. Navy officer Service Dress Blue uniform, worn by a man/m,
  );
  assert.match(
    officer,
    /Style prompt: The subject is male; preserve his facial hair \(beard, mustache, stubble, or clean-shaven\) exactly as in the photo\./,
  );
  assert.match(officer, /Selected figurine style: Chibi US Navy Officer\./);
  assert.doesNotMatch(officer, /their actual clothing/);
});

test("Chibi US Air Force Enlisted proof dresses the man in service dress and keeps his facial hair", () => {
  const airman = buildFigurineProofPrompt({
    jobId: "job-1",
    uid: "uid-1",
    sourceImagePath: "uploads/uid-1/job-1/source.jpg",
    proofRendering: approvedChibiAirForceEnlistedStyle.proofRendering,
    selectedStyle: approvedChibiAirForceEnlistedStyle.id,
    selectedStyleLabel: approvedChibiAirForceEnlistedStyle.label,
    stylePrompt: approvedChibiAirForceEnlistedStyle.prompt,
    proofOutfit: approvedChibiAirForceEnlistedStyle.proofOutfit,
  });

  assert.match(
    airman,
    /^Outfit: replace the person's own clothing entirely, head to toe, with the U\.S\. Air Force enlisted service dress uniform, worn by a man/m,
  );
  assert.match(
    airman,
    /Style prompt: The subject is male; preserve his facial hair \(beard, mustache, stubble, or clean-shaven\) exactly as in the photo\./,
  );
  assert.match(airman, /Selected figurine style: Chibi US Air Force Enlisted\./);
  assert.doesNotMatch(airman, /their actual clothing/);
});

test("Chibi US Air Force Officer proof dresses the man in officer service dress and keeps his facial hair", () => {
  const officer = buildFigurineProofPrompt({
    jobId: "job-1",
    uid: "uid-1",
    sourceImagePath: "uploads/uid-1/job-1/source.jpg",
    proofRendering: approvedChibiAirForceOfficerStyle.proofRendering,
    selectedStyle: approvedChibiAirForceOfficerStyle.id,
    selectedStyleLabel: approvedChibiAirForceOfficerStyle.label,
    stylePrompt: approvedChibiAirForceOfficerStyle.prompt,
    proofOutfit: approvedChibiAirForceOfficerStyle.proofOutfit,
  });

  assert.match(
    officer,
    /^Outfit: replace the person's own clothing entirely, head to toe, with the U\.S\. Air Force officer service dress uniform, worn by a man/m,
  );
  assert.match(
    officer,
    /Style prompt: The subject is male; preserve his facial hair \(beard, mustache, stubble, or clean-shaven\) exactly as in the photo\./,
  );
  assert.match(officer, /Selected figurine style: Chibi US Air Force Officer\./);
  assert.doesNotMatch(officer, /their actual clothing/);
});

test("Chibi US Marine Enlisted proof dresses the man in Blue Dress and keeps his facial hair", () => {
  const marine = buildFigurineProofPrompt({
    jobId: "job-1",
    uid: "uid-1",
    sourceImagePath: "uploads/uid-1/job-1/source.jpg",
    proofRendering: approvedChibiMarineEnlistedStyle.proofRendering,
    selectedStyle: approvedChibiMarineEnlistedStyle.id,
    selectedStyleLabel: approvedChibiMarineEnlistedStyle.label,
    stylePrompt: approvedChibiMarineEnlistedStyle.prompt,
    proofOutfit: approvedChibiMarineEnlistedStyle.proofOutfit,
  });

  assert.match(
    marine,
    /^Outfit: replace the person's own clothing entirely, head to toe, with the U\.S\. Marine Corps enlisted Blue Dress uniform, worn by a man/m,
  );
  assert.match(
    marine,
    /Style prompt: The subject is male; preserve his facial hair \(beard, mustache, stubble, or clean-shaven\) exactly as in the photo\./,
  );
  assert.match(marine, /Selected figurine style: Chibi US Marine Enlisted\./);
  assert.doesNotMatch(marine, /their actual clothing/);
});
