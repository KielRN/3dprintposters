import { initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import {
  approvedChibiPoliceStyle,
  normalizeFigurineWorkflowConfig,
} from "../lib/figurineWorkflowConfig.js";

// Upserts the dev-only "Chibi police" style into adminConfig/figurineWorkflow.
// It mirrors the Chibi male workflow (generated_options + realistic_person +
// Meshy Creative Lab, no reference template) and adds proofOutfit so the
// Vertex person render wears a police uniform. Pricing is per finish, so it
// matches Chibi male automatically.
//
// Defaults to app-3dprintyou-dev. Production needs --allow-production.
// Run `npm --workspace apps/functions run build` first (the script imports
// the compiled style constant so it never drifts from the source).

function hasFlag(name) {
  return process.argv.includes(name);
}

function applyChanges(config) {
  const styles = Array.isArray(config.styles) ? [...config.styles] : [];
  if (styles.length === 0) {
    throw new Error(
      "adminConfig/figurineWorkflow has no styles; refusing to seed into an empty config.",
    );
  }

  const policeStyle = { ...approvedChibiPoliceStyle, enabled: true };
  const existingIndex = styles.findIndex(
    (style) => style?.id === policeStyle.id,
  );

  if (existingIndex >= 0) {
    styles[existingIndex] = { ...styles[existingIndex], ...policeStyle };
  } else {
    // Keep it beside the photo-driven Chibi pair it mirrors.
    const anchorIndex = ["chibi_photo_female", "chibi_photo_male"]
      .map((id) => styles.findIndex((style) => style?.id === id))
      .find((index) => index >= 0);
    styles.splice(
      anchorIndex === undefined ? styles.length : anchorIndex + 1,
      0,
      policeStyle,
    );
  }

  // visibleStyleCount must cover every enabled style, or the legacy visible
  // window would quietly hide the newly enabled one.
  return {
    ...config,
    visibleStyleCount: styles.filter((style) => style?.enabled !== false)
      .length,
    styles,
  };
}

async function main() {
  const dryRun = hasFlag("--dry-run");
  const projectId = process.env.GCLOUD_PROJECT ?? "app-3dprintyou-dev";
  if (projectId === "app-3dprintyou" && !hasFlag("--allow-production")) {
    throw new Error(
      "Chibi police is dev-only. Pass --allow-production to seed app-3dprintyou.",
    );
  }

  initializeApp({ projectId });

  const db = getFirestore();
  const docRef = db.collection("adminConfig").doc("figurineWorkflow");
  const snapshot = await docRef.get();
  if (!snapshot.exists) {
    throw new Error(
      `adminConfig/figurineWorkflow does not exist in project ${projectId}.`,
    );
  }

  const currentConfig = snapshot.data() ?? {};
  const nextConfig = applyChanges(currentConfig);

  // Prove the saved shape survives the runtime normalizer before writing.
  const normalized = normalizeFigurineWorkflowConfig(nextConfig);
  const normalizedPolice = normalized.styles.find(
    (style) => style.id === approvedChibiPoliceStyle.id,
  );
  if (
    !normalizedPolice?.enabled ||
    normalizedPolice.proofRendering !== "realistic_person" ||
    !normalizedPolice.proofOutfit
  ) {
    throw new Error(
      "Chibi police did not survive normalizeFigurineWorkflowConfig as an enabled realistic_person style with an outfit.",
    );
  }

  console.log(
    JSON.stringify(
      {
        dryRun,
        projectId,
        previousVisibleStyleCount: currentConfig.visibleStyleCount ?? null,
        visibleStyleCount: nextConfig.visibleStyleCount,
        normalizedPublicStyles: normalized.styles
          .filter((style) => style.enabled)
          .map((style) => style.id),
        styles: nextConfig.styles.map((style) => ({
          id: style.id,
          label: style.label,
          enabled: style.enabled,
        })),
      },
      null,
      2,
    ),
  );

  if (dryRun) {
    console.log("Dry run only. Re-run without --dry-run to save.");
    return;
  }

  await docRef.set(
    {
      ...nextConfig,
      updatedAt: FieldValue.serverTimestamp(),
      updatedByUid: "seed-chibi-police-workflow",
    },
    { merge: true },
  );

  const verified = normalizeFigurineWorkflowConfig((await docRef.get()).data());
  const verifiedPolice = verified.styles.find(
    (style) => style.id === approvedChibiPoliceStyle.id,
  );
  console.log(
    JSON.stringify(
      {
        saved: true,
        projectId,
        verifiedPublicStyles: verified.styles
          .filter((style) => style.enabled)
          .map((style) => ({ id: style.id, label: style.label })),
        chibiPolice: verifiedPolice
          ? {
              enabled: verifiedPolice.enabled,
              proofMode: verifiedPolice.proofMode,
              proofRendering: verifiedPolice.proofRendering,
              generationWorkflow: verifiedPolice.generationWorkflow,
              hasOutfit: Boolean(verifiedPolice.proofOutfit),
            }
          : null,
      },
      null,
      2,
    ),
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
