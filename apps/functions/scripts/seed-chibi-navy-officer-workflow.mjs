import { initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import {
  approvedChibiNavyOfficerStyle,
  normalizeFigurineWorkflowConfig,
} from "../lib/figurineWorkflowConfig.js";

// Upserts the "Chibi US Navy Officer" style into adminConfig/figurineWorkflow.
// It mirrors the Chibi US Navy Enlisted and Chibi Police pattern: the Chibi male workflow
// (generated_options + realistic_person + Meshy Creative Lab, no reference
// template) plus proofOutfit, so the Vertex person render wears the Navy
// officer Service Dress Blue coat and white-topped combination cap. Men only.
// Pricing is per finish, so it matches Chibi male automatically.
//
// Defaults to app-3dprintyou-dev. Production needs --allow-production.
// Run `npm --workspace apps/functions run build` first (the script imports
// the compiled style constant so it never drifts from the source).

// The deployed Functions reject a saved config with more styles than their
// cap and fall back to the checked-in defaults. The cap rose from 12 to 32 in
// source on 2026-12-29; raise this to 32 once Functions with that change are
// deployed to the target project.
const deployedStyleCap = 12;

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

  const navyStyle = { ...approvedChibiNavyOfficerStyle, enabled: true };
  const existingIndex = styles.findIndex(
    (style) => style?.id === navyStyle.id,
  );

  if (existingIndex >= 0) {
    styles[existingIndex] = { ...styles[existingIndex], ...navyStyle };
  } else {
    // Keep it beside Chibi US Navy Enlisted, Chibi Police and the Chibi pair.
    const anchorIndex = ["chibi_navy_enlisted", "chibi_police", "chibi_photo_female", "chibi_photo_male"]
      .map((id) => styles.findIndex((style) => style?.id === id))
      .find((index) => index >= 0);
    styles.splice(
      anchorIndex === undefined ? styles.length : anchorIndex + 1,
      0,
      navyStyle,
    );
  }

  if (styles.length > deployedStyleCap) {
    throw new Error(
      `Saving ${styles.length} styles would exceed the deployed Functions cap of ${deployedStyleCap}. Deploy Functions with the raised cap first, then raise deployedStyleCap.`,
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
      "Pass --allow-production to seed app-3dprintyou.",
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
  const normalizedNavy = normalized.styles.find(
    (style) => style.id === approvedChibiNavyOfficerStyle.id,
  );
  if (
    !normalizedNavy?.enabled ||
    normalizedNavy.proofRendering !== "realistic_person" ||
    !normalizedNavy.proofOutfit
  ) {
    throw new Error(
      "Chibi US Navy Officer did not survive normalizeFigurineWorkflowConfig as an enabled realistic_person style with an outfit.",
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
      updatedByUid: "seed-chibi-navy-officer-workflow",
    },
    { merge: true },
  );

  const verified = normalizeFigurineWorkflowConfig((await docRef.get()).data());
  const verifiedNavy = verified.styles.find(
    (style) => style.id === approvedChibiNavyOfficerStyle.id,
  );
  console.log(
    JSON.stringify(
      {
        saved: true,
        projectId,
        verifiedPublicStyles: verified.styles
          .filter((style) => style.enabled)
          .map((style) => ({ id: style.id, label: style.label })),
        chibiNavyOfficer: verifiedNavy
          ? {
              enabled: verifiedNavy.enabled,
              proofMode: verifiedNavy.proofMode,
              proofRendering: verifiedNavy.proofRendering,
              generationWorkflow: verifiedNavy.generationWorkflow,
              hasOutfit: Boolean(verifiedNavy.proofOutfit),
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
