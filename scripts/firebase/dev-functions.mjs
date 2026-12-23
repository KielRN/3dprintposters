import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { getFirestore } from "firebase-admin/firestore";

const projectId = "app-3dprintyou-dev";
const storageBucket = projectId + ".firebasestorage.app";
const local = parseEnv(readFileSync("apps/functions/.secret.local", "utf8"));
const web = parseEnv(readFileSync("apps/web/.env.local", "utf8"));
const testKey = parseEnv(readFileSync(".env", "utf8")).STRIPE_SECRET_KEY;
if (web.NEXT_PUBLIC_FIREBASE_PROJECT_ID !== projectId ||
    web.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET !== storageBucket ||
    local.APP_STORAGE_BUCKET !== storageBucket ||
    local.PUBLIC_APP_URL !== "http://localhost:3000" ||
    local.PRINT_FILE_GENERATOR_URL !== "http://127.0.0.1:8089" ||
    local.GHL_API_TOKEN || !testKey?.startsWith("sk_test_") ||
    process.env.FIRESTORE_EMULATOR_HOST || process.env.FIREBASE_STORAGE_EMULATOR_HOST) {
  throw new Error("Check dev Firebase, localhost URLs, disabled GHL and Stripe test configuration.");
}

const env = {
  ...process.env,
  GCLOUD_PROJECT: projectId,
  GOOGLE_CLOUD_PROJECT: projectId,
  DEV_STRIPE_TEST_KEY: testKey,
};
const emulator = spawn("firebase", ["emulators:start", "--only", "functions", "--project", projectId], {
  env, stdio: "inherit", shell: process.platform === "win32", windowsHide: true,
});

// A Functions-only emulator receives no events from cloud Firestore.
// Run the same handlers on this desktop so provider credentials stay local.
Object.assign(process.env, local, {
  GCLOUD_PROJECT: projectId, GOOGLE_CLOUD_PROJECT: projectId,
  FIREBASE_CONFIG: JSON.stringify({ projectId, storageBucket }),
  FUNCTIONS_EMULATOR: "true",
});
const { onJobConceptReadyRenderScenes, onFigurineBuildQueued } =
  await import("../../apps/functions/lib/index.js");
const db = getFirestore();
if (db.projectId !== projectId) throw new Error("Invalid Firestore project");

let initial = true;
const previous = new Map();
const unsubscribe = db.collection("jobs").onSnapshot((snapshot) => {
  for (const { type, doc } of snapshot.docChanges()) {
    const before = previous.get(doc.id) ?? { exists: false, data: () => undefined };
    if (type === "removed") {
      previous.delete(doc.id);
      continue;
    }
    previous.set(doc.id, doc);
    const event = { params: { jobId: doc.id }, data: { before, after: doc } };
    // Recover queued builds after a restart. Never regenerate historical scenes.
    const work = [onFigurineBuildQueued.run(event)];
    if (!initial) work.push(onJobConceptReadyRenderScenes.run(event));
    Promise.all(work).catch((error) =>
      console.error("Dev job handler failed", doc.id, error.code ?? error.name));
  }
  if (initial) console.log("Watching cloud jobs in", projectId);
  initial = false;
}, (error) => {
  console.error("Dev job listener stopped", error.code);
  emulator.kill();
  process.exitCode = 1;
});
emulator.on("exit", (code) => {
  unsubscribe();
  process.exitCode ||= code ?? 0;
});
