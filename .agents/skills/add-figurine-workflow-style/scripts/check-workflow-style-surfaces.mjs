#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import process from "node:process";

function usage() {
  return [
    "Usage:",
    "  node .agents/skills/add-figurine-workflow-style/scripts/check-workflow-style-surfaces.mjs --style-id <id> [--label <label>] [--public]",
    "",
    "Checks that a figurine workflow style appears in the mirrored Functions/Web config surfaces and every hardcoded style list, and warns about card art, seed, and docs gaps.",
    "--public also checks the production surfaces: the launch visibility seed and the landing gallery.",
  ].join("\n");
}

function readArg(name) {
  const equalsPrefix = `${name}=`;
  const equalsValue = process.argv.find((arg) => arg.startsWith(equalsPrefix));
  if (equalsValue) {
    return equalsValue.slice(equalsPrefix.length);
  }
  const index = process.argv.indexOf(name);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : null;
}

function findRepoRoot(startDir) {
  let current = path.resolve(startDir);
  while (current !== path.dirname(current)) {
    const packagePath = path.join(current, "package.json");
    if (fs.existsSync(packagePath)) {
      try {
        const pkg = JSON.parse(fs.readFileSync(packagePath, "utf8"));
        if (pkg.name === "3d-print-posters") {
          return current;
        }
      } catch {
        // Keep walking.
      }
    }
    current = path.dirname(current);
  }
  throw new Error("Could not find 3DPrintPosters repo root.");
}

function readRequired(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Missing required file: ${filePath}`);
  }
  return fs.readFileSync(filePath, "utf8");
}

// Returns the index just past the brace that closes the one at `start`,
// skipping string and template literals so prompt text cannot unbalance it.
function matchBrace(source, start) {
  let depth = 0;
  for (let i = start; i < source.length; i += 1) {
    const char = source[i];
    if (char === '"' || char === "'" || char === "`") {
      for (i += 1; i < source.length && source[i] !== char; i += 1) {
        if (source[i] === "\\") {
          i += 1;
        }
      }
      continue;
    }
    if (char === "{") {
      depth += 1;
    } else if (char === "}") {
      depth -= 1;
      if (depth === 0) {
        return i + 1;
      }
    }
  }
  return -1;
}

function findStyleBlock(source, styleId) {
  const needle = `id: "${styleId}"`;
  const index = source.indexOf(needle);
  if (index < 0) {
    return null;
  }
  const start = Math.max(0, source.lastIndexOf("{", index));
  const end = matchBrace(source, start);
  return source.slice(start, end > index ? end : index + 1600);
}

function findFunctionBody(source, name) {
  const index = source.indexOf(`function ${name}(`);
  if (index < 0) {
    return null;
  }
  // Skip the parameter list, then any return type, to the body's opening brace.
  let depth = 0;
  let i = index + `function ${name}`.length;
  for (; i < source.length; i += 1) {
    if (source[i] === "(") {
      depth += 1;
    } else if (source[i] === ")") {
      depth -= 1;
      if (depth === 0) {
        break;
      }
    }
  }
  const start = source.indexOf("{", i);
  if (start < 0) {
    return null;
  }
  const end = matchBrace(source, start);
  return end > start ? source.slice(start, end) : null;
}

function extractQuotedField(block, fieldName) {
  const match = block.match(
    new RegExp(`${fieldName}\\s*:\\s*"([^"]+)"`, "m"),
  );
  return match ? match[1] : null;
}

function listMarkdownFiles(dir) {
  if (!fs.existsSync(dir)) {
    return [];
  }
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  return entries.flatMap((entry) => {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return listMarkdownFiles(fullPath);
    }
    return entry.isFile() && entry.name.endsWith(".md") ? [fullPath] : [];
  });
}

const styleId = readArg("--style-id") ?? process.argv.slice(2).find((arg) => !arg.startsWith("-"));
const label = readArg("--label");
const isPublic = process.argv.includes("--public");

if (!styleId) {
  console.error(usage());
  process.exit(2);
}

const root = findRepoRoot(process.cwd());
const files = {
  functionsConfig: path.join(
    root,
    "apps/functions/src/figurineWorkflowConfig.ts",
  ),
  webConfig: path.join(root, "apps/web/lib/figurineWorkflowConfig.ts"),
  admin: path.join(root, "apps/web/components/AdminWorkflowConfig.tsx"),
  figurineWorkflow: path.join(root, "apps/functions/src/figurineWorkflow.ts"),
  jobDetail: path.join(root, "apps/web/components/JobDetail.tsx"),
  styleCards: path.join(
    root,
    "apps/web/components/storyfront/styleCardContent.ts",
  ),
  styleCardsTest: path.join(
    root,
    "apps/web/components/storyfront/styleCardContent.test.ts",
  ),
  storyfrontManifest: path.join(
    root,
    "apps/web/public/storyfront/manifest.json",
  ),
  launchVisibilitySeed: path.join(
    root,
    "apps/functions/scripts/seed-chibi-launch-visibility.mjs",
  ),
  landing: path.join(root, "apps/web/components/LandingSections.tsx"),
};
const sources = Object.fromEntries(
  Object.entries(files).map(([key, filePath]) => [key, readRequired(filePath)]),
);

const issues = [];
const warnings = [];
const surfaces = {};

for (const [surface, source] of Object.entries({
  functionsConfig: sources.functionsConfig,
  webConfig: sources.webConfig,
})) {
  const block = findStyleBlock(source, styleId);
  if (!block) {
    issues.push(`${styleId} not found in ${surface}.`);
    surfaces[surface] = null;
    continue;
  }

  const summary = {
    label: extractQuotedField(block, "label"),
    proofMode: extractQuotedField(block, "proofMode"),
    generationWorkflow: extractQuotedField(block, "generationWorkflow"),
    provider: extractQuotedField(block, "provider"),
    providerModel: extractQuotedField(block, "providerModel"),
    enabled: /enabled\s*:\s*true/.test(block)
      ? true
      : /enabled\s*:\s*false/.test(block)
        ? false
        : null,
    hasReferenceImages: /referenceImages\s*:/.test(block),
    proofRendering: extractQuotedField(block, "proofRendering"),
    hasProofOutfit: /proofOutfit\s*:/.test(block),
  };
  surfaces[surface] = summary;

  for (const requiredField of [
    "label",
    "proofMode",
    "generationWorkflow",
    "enabled",
  ]) {
    if (summary[requiredField] === null) {
      issues.push(`${styleId} is missing ${requiredField} in ${surface}.`);
    }
  }

  if (!summary.hasReferenceImages) {
    issues.push(`${styleId} is missing referenceImages in ${surface}.`);
  }
}

if (surfaces.functionsConfig && surfaces.webConfig) {
  for (const field of [
    "label",
    "proofMode",
    "generationWorkflow",
    "provider",
    "providerModel",
    "enabled",
    "proofRendering",
    "hasProofOutfit",
  ]) {
    if (surfaces.functionsConfig[field] !== surfaces.webConfig[field]) {
      issues.push(
        `${styleId} ${field} differs: functions=${surfaces.functionsConfig[field]} web=${surfaces.webConfig[field]}`,
      );
    }
  }
}

if (label) {
  for (const [surface, summary] of Object.entries(surfaces)) {
    if (summary && summary.label !== label) {
      issues.push(`${surface} label is "${summary.label}", expected "${label}".`);
    }
  }
}

if (
  surfaces.functionsConfig?.generationWorkflow === "direct_multi_image_to_3d" &&
  (!surfaces.functionsConfig.provider || !surfaces.functionsConfig.providerModel)
) {
  issues.push(`${styleId} is direct Multi-Image-to-3D but lacks provider/model.`);
}

// Hardcoded style lists. A miss in any of them fails without an error.
const quotedId = `"${styleId}"`;
const listChecks = [
  {
    file: "figurineWorkflow",
    found: () => {
      const body = findFunctionBody(sources.figurineWorkflow, "isFigurineStyle");
      return body ? body.includes(quotedId) : false;
    },
    message: `${styleId} is missing from isFigurineStyle in apps/functions/src/figurineWorkflow.ts; its proof would take the non-figurine prompt path.`,
  },
  {
    file: "jobDetail",
    found: () => new RegExp(`\\b${styleId}\\s*:`).test(sources.jobDetail),
    message: `${styleId} is missing from styleLabels in apps/web/components/JobDetail.tsx.`,
  },
  {
    file: "styleCards",
    found: () => new RegExp(`\\b${styleId}\\s*:`).test(sources.styleCards),
    message: `${styleId} is missing from cards in apps/web/components/storyfront/styleCardContent.ts.`,
  },
];
for (const check of listChecks) {
  if (!check.found()) {
    issues.push(check.message);
  }
}
if (!sources.styleCardsTest.includes(quotedId)) {
  warnings.push(
    `${styleId} is not in the id list in apps/web/components/storyfront/styleCardContent.test.ts.`,
  );
}

const cardPath = `cards/${styleId}.webp`;
let manifest = {};
try {
  manifest = JSON.parse(sources.storyfrontManifest);
} catch {
  warnings.push("apps/web/public/storyfront/manifest.json does not parse.");
}
if (!manifest[cardPath]) {
  warnings.push(
    `${cardPath} has no entry in apps/web/public/storyfront/manifest.json. Make it with scripts/storyfront/generate-assets.mjs (generate, then convert --only card-${styleId}).`,
  );
}
if (!fs.existsSync(path.join(root, "apps/web/public/storyfront", cardPath))) {
  warnings.push(`apps/web/public/storyfront/${cardPath} does not exist.`);
}

// The storefront only receives the fields publicFigurineWorkflowConfig copies.
const publicConfigBody = findFunctionBody(
  sources.functionsConfig,
  "publicFigurineWorkflowConfig",
);
if (!publicConfigBody) {
  warnings.push("Could not find publicFigurineWorkflowConfig in the Functions config.");
} else {
  if (
    surfaces.functionsConfig?.proofRendering &&
    !publicConfigBody.includes("proofRendering")
  ) {
    issues.push(
      `${styleId} sets proofRendering, but publicFigurineWorkflowConfig drops it; the style page would show the wrong concept count.`,
    );
  }
  if (publicConfigBody.includes("proofOutfit")) {
    issues.push(
      "publicFigurineWorkflowConfig exposes proofOutfit; outfit prompts must stay server-managed.",
    );
  }
}

if (isPublic) {
  const launchBody = sources.launchVisibilitySeed.match(
    /publicLaunchStyleIds\s*=\s*new Set\(\[([\s\S]*?)\]\)/,
  );
  if (!launchBody || !launchBody[1].includes(quotedId)) {
    issues.push(
      `${styleId} is missing from publicLaunchStyleIds in apps/functions/scripts/seed-chibi-launch-visibility.mjs; rerunning that seed would hide it in production.`,
    );
  }
}

// Every style gets a landing card keyed by styleId; the page shows it only
// while the style is on in that site's live config, so dev styles need one too.
{
  const galleryBody = sources.landing.match(/const gallery = \[([\s\S]*?)\n\];/);
  const galleryEntry = galleryBody
    ? galleryBody[1]
        .split("\n")
        .find((line) => line.includes(`styleId: ${quotedId}`))
    : null;
  if (!galleryEntry) {
    issues.push(
      `No landing gallery card with styleId ${quotedId} in apps/web/components/LandingSections.tsx.`,
    );
  } else {
    if (/isPublic:/.test(galleryEntry)) {
      issues.push(`The landing gallery card for ${styleId} still has an isPublic flag; visibility comes from the live config.`);
    }
    const imageMatch = galleryEntry.match(/img:\s*"([^"]+)"/);
    if (
      imageMatch &&
      !fs.existsSync(path.join(root, "apps/web/public", imageMatch[1]))
    ) {
      issues.push(`Landing gallery image apps/web/public${imageMatch[1]} does not exist.`);
    }
  }
}

const docsDir = path.join(root, "docs/Workflows");
const matchingDocs = listMarkdownFiles(docsDir)
  .filter((filePath) => {
    const source = fs.readFileSync(filePath, "utf8");
    return source.includes(styleId) || (label ? source.includes(label) : false);
  })
  .map((filePath) => path.relative(root, filePath).replaceAll("\\", "/"));

if (matchingDocs.length === 0) {
  warnings.push(
    `${styleId} was not found in docs/Workflows. Add it to docs/Workflows/figurine-style-workflow-contracts.md if this is durable/public.`,
  );
}

const seedScriptsDir = path.join(root, "apps/functions/scripts");
const hyphenatedId = styleId.replaceAll("_", "-");
const seedScriptMatches = fs.existsSync(seedScriptsDir)
  ? fs
      .readdirSync(seedScriptsDir)
      .filter((name) => name.startsWith("seed-") && name.endsWith(".mjs"))
      .filter(
        (name) =>
          name.includes(hyphenatedId) ||
          fs.readFileSync(path.join(seedScriptsDir, name), "utf8").includes(quotedId),
      )
  : [];

if (seedScriptMatches.length === 0) {
  warnings.push(
    surfaces.functionsConfig?.proofMode === "template_face_swap"
      ? `${styleId} uses template_face_swap, but no seed script names it. Confirm a seed path uploads/enables its reference image.`
      : `No seed script names ${styleId}. Firestore adminConfig/figurineWorkflow needs one to enable it.`,
  );
}

const summary = {
  ok: issues.length === 0,
  styleId,
  surfaces,
  matchingDocs,
  seedScriptMatches,
  publicChecks: isPublic,
  adminHasDirectWorkflowSelector: sources.admin.includes(
    '"direct_multi_image_to_3d"',
  ),
  issues,
  warnings,
};

console.log(JSON.stringify(summary, null, 2));
if (issues.length > 0) {
  process.exitCode = 1;
}
