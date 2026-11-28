import { createHash } from "node:crypto";
import {
  FieldValue,
  type DocumentReference,
  type UpdateData,
  type DocumentData,
} from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { fingerprint, type ReviewFile } from "./figurineRelease.js";

type IdentityInput = {
  uid: string;
  jobId: string;
  group: string;
  taskId: string;
  parentRevision: string;
  role: string;
  sourcePath: string;
  bytes: Buffer;
};
export function manufacturingIdentity(input: IdentityInput) {
  const sha256 = createHash("sha256").update(input.bytes).digest("hex");
  const filename = input.sourcePath
    .split("/")
    .at(-1)!
    .replace(/[^\w.-]/g, "_");
  return {
    id: fingerprint([
      input.group,
      input.taskId,
      input.parentRevision,
      input.role,
      input.sourcePath,
      sha256,
    ]),
    sha256,
    storagePath: `print-files/${input.uid}/${input.jobId}/manufacturing/${sha256}/${filename}`,
  };
}

export type ManufacturingInput = { role: string; sourcePath: string };
// Copy mutable provider paths into immutable, content-addressed revisions. A
// byte-identical retry retains its review; a changed upstream starts fresh.
export async function recordManufacturingArtifacts(input: {
  jobRef: DocumentReference;
  uid: string;
  group: string;
  taskId: string;
  parentRevision: string;
  files: ManufacturingInput[];
  replaceId?: string;
  retireIds?: string[];
  guard?: { assemblyId: string | null; stages: string[]; colorSha256?: string };
  jobUpdate?: (records: ReviewFile[]) => UpdateData<DocumentData>;
}): Promise<ReviewFile[]> {
  const bucket = getStorage().bucket(process.env.APP_STORAGE_BUCKET);
  const records: (ReviewFile & { group: string; active: boolean })[] = [];
  for (const file of input.files) {
    if (
      !file.sourcePath.startsWith(
        `print-files/${input.uid}/${input.jobRef.id}/`,
      ) &&
      !file.sourcePath.startsWith(`generated/${input.uid}/${input.jobRef.id}/`)
    ) {
      throw new Error("Manufacturing artifacts must belong to this job.");
    }
    const source = bucket.file(file.sourcePath);
    const [[bytes], [metadata]] = await Promise.all([
      source.download(),
      source.getMetadata(),
    ]);
    const identity = manufacturingIdentity({
      ...input,
      jobId: input.jobRef.id,
      ...file,
      bytes,
    });
    const immutable = bucket.file(identity.storagePath);
    try {
      await immutable.save(bytes, {
        resumable: false,
        preconditionOpts: { ifGenerationMatch: 0 },
        metadata: {
          contentType: metadata.contentType ?? "application/octet-stream",
          cacheControl: "private,no-store",
        },
      });
    } catch (error) {
      if ((error as { code?: number }).code !== 412) throw error;
    }
    records.push({
      ...identity,
      sourcePath: file.sourcePath,
      role: file.role,
      taskId: input.taskId,
      parentRevision: input.parentRevision,
      group: input.group,
      active: true,
      decision: "pending",
    });
  }
  if (!records.length) return [];
  return input.jobRef.firestore.runTransaction(async (tx) => {
    const collection = input.jobRef.collection("manufacturingArtifacts");
    const all = await tx.get(collection);
    if (input.guard) {
      const [job, order] = await Promise.all([
        tx.get(input.jobRef),
        tx.get(
          input.jobRef.firestore.collection("orders").doc(input.jobRef.id),
        ),
      ]);
      if (
        (job.get("figurineAssembly.assemblyId") ?? null) !==
          input.guard.assemblyId ||
        !input.guard.stages.includes(order.get("fulfillment.stage")) ||
        (input.guard.colorSha256 &&
          job.get("figurineColorPrint.asset.sha256") !==
            input.guard.colorSha256)
      ) {
        throw new Error(
          "The production revision or order changed during this operation. Refresh before continuing.",
        );
      }
    }
    const previous = {
      docs: all.docs.filter((doc) => doc.get("group") === input.group),
    };
    if (
      input.replaceId &&
      !previous.docs.some(
        (doc) => doc.id === input.replaceId && doc.get("active"),
      )
    ) {
      throw new Error(
        "This file was replaced during the correction. Refresh and try again.",
      );
    }
    const ids = new Set(records.map((f) => f.id));
    for (const doc of previous.docs) {
      if (
        doc.get("active") &&
        !ids.has(doc.id) &&
        (!input.replaceId ||
          doc.id === input.replaceId ||
          input.retireIds?.includes(doc.id))
      )
        tx.update(doc.ref, { active: false });
    }
    const saved = records.map((record) => {
      if (record.role === "provider-glb")
        record.dependencyIds = input.replaceId
          ? []
          : [
              ...records
                .filter((f) =>
                  ["provider-texture", "provider-image"].includes(f.role),
                )
                .map((f) => f.id),
              ...all.docs
                .filter(
                  (d) =>
                    d.get("active") && d.get("role") === "flat-lighting-image",
                )
                .map((d) => d.id),
            ];
      const existing = previous.docs.find((doc) => doc.id === record.id);
      if (existing) {
        tx.update(existing.ref, { active: true });
        return { ...record, ...existing.data(), active: true } as ReviewFile;
      }
      tx.create(collection.doc(record.id), {
        ...record,
        createdAt: FieldValue.serverTimestamp(),
      });
      return record;
    });
    if (input.jobUpdate) tx.update(input.jobRef, input.jobUpdate(saved));
    return saved;
  });
}

export async function registerProviderFiles(input: {
  jobRef: DocumentReference;
  uid: string;
  outputPrefix: string;
  taskId: string;
  parentRevision: string;
}) {
  const [objects] = await getStorage()
    .bucket(process.env.APP_STORAGE_BUCKET)
    .getFiles({ prefix: `${input.outputPrefix}/` });
  return recordManufacturingArtifacts({
    ...input,
    group: "body",
    files: objects
      .filter((f) =>
        /\.(glb|gltf|stl|3mf|obj|mtl|fbx|usdz|png|jpe?g|webp)$/i.test(f.name),
      )
      .map((f) => ({
        sourcePath: f.name,
        role: f.name.endsWith("/model.glb")
          ? "provider-glb"
          : f.name.includes("/textures/")
            ? "provider-texture"
            : f.name.endsWith("/thumbnail.png")
              ? "provider-preview"
              : /\.(png|jpe?g|webp)$/i.test(f.name)
                ? "provider-image"
                : "provider-return",
      })),
  });
}
