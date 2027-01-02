import { initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";

// Sets public visibility in adminConfig/figurineWorkflow to the approved
// Chibi launch styles while preserving all other styles (Super Hero, Heroic
// fantasy, Emoji, etc.) intact as disabled/hidden so admins can keep or
// re-enable them later without losing prompts, providers, or reference images.
// Add a style here when the owner approves it for production, or rerunning
// this script will hide it again.

const publicLaunchStyleIds = new Set([
  "chibi_figure",
  "chibi_female",
  "chibi_photo_male",
  "chibi_photo_female",
  "chibi_police",
]);

// Styles built for owner review stay public in dev only. They are never made
// public in production by this script; the owner releases a style there by
// adding it to publicLaunchStyleIds.
const devReviewStyleIds = new Set([
  "chibi_navy_enlisted",
  "chibi_navy_officer",
  "chibi_air_force_enlisted",
  "chibi_air_force_officer",
  "chibi_marine_enlisted",
]);

function hasFlag(name) {
  return process.argv.includes(name);
}

function applyVisibility(config, projectId) {
  const isProduction = projectId === "app-3dprintyou";
  const styles = Array.isArray(config.styles) ? config.styles : [];
  if (styles.length === 0) {
    throw new Error(
      "adminConfig/figurineWorkflow has no styles; refusing to overwrite an empty config.",
    );
  }

  const nextStyles = styles.map((style) => ({
    ...style,
    enabled:
      publicLaunchStyleIds.has(style?.id) ||
      (!isProduction && devReviewStyleIds.has(style?.id)),
  }));

  const publicCount = nextStyles.filter((style) => style.enabled).length;
  if (publicCount === 0) {
    throw new Error(
      "None of the Chibi launch style IDs were found in adminConfig/figurineWorkflow.",
    );
  }

  return {
    ...config,
    visibleStyleCount: publicCount,
    styles: nextStyles,
  };
}

async function main() {
  const dryRun = hasFlag("--dry-run");
  const projectId = process.env.GCLOUD_PROJECT ?? "app-3dprintyou-dev";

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
  const nextConfig = applyVisibility(currentConfig, projectId);

  console.log(
    JSON.stringify(
      {
        dryRun,
        projectId,
        previousVisibleStyleCount: currentConfig.visibleStyleCount ?? null,
        visibleStyleCount: nextConfig.visibleStyleCount,
        styles: nextConfig.styles.map((style) => ({
          id: style.id,
          label: style.label,
          previousEnabled:
            currentConfig.styles?.find((item) => item?.id === style.id)
              ?.enabled ?? null,
          enabled: style.enabled,
          referenceImageCount: Array.isArray(style.referenceImages)
            ? style.referenceImages.length
            : 0,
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
      updatedByUid: "seed-chibi-launch-visibility",
    },
    { merge: true },
  );

  const verified = await docRef.get();
  const verifiedData = verified.data() ?? {};
  console.log(
    JSON.stringify(
      {
        saved: true,
        projectId,
        verifiedVisibleStyleCount: verifiedData.visibleStyleCount,
        verifiedPublicStyles: (verifiedData.styles ?? [])
          .filter((style) => style.enabled)
          .map((style) => ({ id: style.id, label: style.label })),
        verifiedHiddenStyles: (verifiedData.styles ?? [])
          .filter((style) => !style.enabled)
          .map((style) => ({ id: style.id, label: style.label })),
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
