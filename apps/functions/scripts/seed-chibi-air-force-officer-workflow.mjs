import { initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import {
  approvedChibiAirForceOfficerStyle,
  normalizeFigurineWorkflowConfig,
} from "../lib/figurineWorkflowConfig.js";

// Upserts the "Chibi US Air Force Officer" style into adminConfig/figurineWorkflow.
// It mirrors the Chibi US Air Force Enlisted and Chibi Police pattern: the Chibi
// male workflow (generated_options + realistic_person + Meshy Creative Lab, no
// reference template) plus proofOutfit, so the Vertex person render wears the
// Air Force officer service dress coat and peaked service cap. Men only.
// Pricing is per finish, so it matches Chibi male automatically.
//
// Defaults to app-3dprintyou-dev. Production needs --allow-production.
// Run `npm --workspace apps/functions run build` first (the script imports
// the compiled style constant so it never drifts from the source).

// Functions that read a saved config with more styles than their cap reject
// it and fall back to the checked-in defaults. The cap rose from 12 to 32 in
// source on 2026-12-29. Dev runs the config-reading Functions locally from
// source (the only deployed dev Function, stripeWebhook, never reads the
// workflow config), so dev takes 32. Production keeps 12 until Functions with
// the raised cap are deployed there.
function deployedStyleCapFor(projectId) {
  return projectId === "app-3dprintyou" ? 12 : 32;
}

function hasFlag(name) {
  return process.argv.includes(name);
}

function applyChanges(config, deployedStyleCap) {
  const styles = Array.isArray(config.styles) ? [...config.styles] : [];
  if (styles.length === 0) {
    throw new Error(
      "adminConfig/figurineWorkflow has no styles; refusing to seed into an empty config.",
    );
  }

  const airForceStyle = { ...approvedChibiAirForceOfficerStyle, enabled: true };
  const existingIndex = styles.findIndex(
    (style) => style?.id === airForceStyle.id,
  );

  if (existingIndex >= 0) {
    styles[existingIndex] = { ...styles[existingIndex], ...airForceStyle };
  } else {
    // Keep it after the Air Force Enlisted, the Navy pair, Chibi Police and the Chibi pair.
    const anchorIndex = ["chibi_air_force_enlisted", "chibi_navy_officer", "chibi_navy_enlisted", "chibi_police", "chibi_photo_female", "chibi_photo_male"]
      .map((id) => styles.findIndex((style) => style?.id === id))
      .find((index) => index >= 0);
    styles.splice(
      anchorIndex === undefined ? styles.length : anchorIndex + 1,
      0,
      airForceStyle,
    );
  }

  if (styles.length > deployedStyleCap) {
    throw new Error(
      `Saving ${styles.length} styles would exceed the deployed Functions cap of ${deployedStyleCap}. Deploy Functions with the raised cap first, then raise deployedStyleCapFor.`,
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
  const nextConfig = applyChanges(currentConfig, deployedStyleCapFor(projectId));

  // Prove the saved shape survives the runtime normalizer before writing.
  const normalized = normalizeFigurineWorkflowConfig(nextConfig);
  const normalizedAirForce = normalized.styles.find(
    (style) => style.id === approvedChibiAirForceOfficerStyle.id,
  );
  if (
    !normalizedAirForce?.enabled ||
    normalizedAirForce.proofRendering !== "realistic_person" ||
    !normalizedAirForce.proofOutfit
  ) {
    throw new Error(
      "Chibi US Air Force Officer did not survive normalizeFigurineWorkflowConfig as an enabled realistic_person style with an outfit.",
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
      updatedByUid: "seed-chibi-air-force-officer-workflow",
    },
    { merge: true },
  );

  const verified = normalizeFigurineWorkflowConfig((await docRef.get()).data());
  const verifiedAirForce = verified.styles.find(
    (style) => style.id === approvedChibiAirForceOfficerStyle.id,
  );
  console.log(
    JSON.stringify(
      {
        saved: true,
        projectId,
        verifiedPublicStyles: verified.styles
          .filter((style) => style.enabled)
          .map((style) => ({ id: style.id, label: style.label })),
        chibiAirForceOfficer: verifiedAirForce
          ? {
              enabled: verifiedAirForce.enabled,
              proofMode: verifiedAirForce.proofMode,
              proofRendering: verifiedAirForce.proofRendering,
              generationWorkflow: verifiedAirForce.generationWorkflow,
              hasOutfit: Boolean(verifiedAirForce.proofOutfit),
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
