import { createHash } from "node:crypto";
import { z } from "zod";

export const productionBodyHeightMm = 152;
export const routeSchema = z.enum(["resin", "u1"]);
export type ProductionRoute = z.infer<typeof routeSchema>;
const length = z.number().positive();
const digest = z.string().regex(/^[a-f0-9]{64}$/);
export const deliverySchema = z.object({
  units: z.literal("mm"),
  sha256: digest,
  dimensionsMm: z.object({ x: length, y: length, z: length }),
  bodyHeightMm: length,
});
export type ReviewFile = {
  id: string;
  storagePath: string;
  sourcePath: string;
  role: string;
  sha256: string;
  parentRevision: string;
  taskId: string;
  decision: string;
  dependencyIds?: string[];
};

export function fingerprint(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

export function currentBodyInput(
  job: FirebaseFirestore.DocumentData,
  files: ReviewFile[],
) {
  const preview = job.figurinePreview;
  if (preview?.status !== "preview_ready") return null;
  const body = files.find(
    (f) =>
      f.storagePath === preview.previewGlb ||
      f.sourcePath === preview.previewGlb,
  );
  if (!body || body.role !== "provider-glb" || body.decision !== "approved")
    return null;
  const dependencies =
    body.dependencyIds ??
    files
      .filter(
        (f) =>
          f.taskId === body.taskId &&
          ["provider-texture", "provider-image"].includes(f.role),
      )
      .map((f) => f.id);
  if (
    dependencies.some(
      (id) => !files.some((f) => f.id === id && f.decision === "approved"),
    )
  )
    return null;
  const unreviewedSibling = files.some(
    (f) => f.taskId === body.taskId && f.decision === "pending",
  );
  if (unreviewedSibling) return null;
  const base = job.figurineNamedBase;
  if (base?.status !== "generated" || !base.artifacts?.stl) return null;
  const baseRevision = base.outputPrefix || base.artifacts.stl;
  return {
    body,
    baseRevision,
    revision: fingerprint([
      body.id,
      body.sha256,
      body.parentRevision,
      baseRevision,
      job.approvedImagePath ?? null,
    ]),
  };
}

export function deliveryCandidate(
  job: FirebaseFirestore.DocumentData,
  files: ReviewFile[],
  route: ProductionRoute,
) {
  const source = currentBodyInput(job, files);
  const assembly = job.figurineAssembly;
  if (
    !source ||
    assembly?.status !== "assembled" ||
    assembly.sourceRevision !== source.revision ||
    assembly.namedBaseRevision !== source.baseRevision
  )
    return null;
  const measured = deliverySchema.safeParse(assembly.metrics?.supplierDelivery);
  if (
    !measured.success ||
    Math.abs(measured.data.bodyHeightMm - productionBodyHeightMm) > 0.05 ||
    measured.data.dimensionsMm.z < measured.data.bodyHeightMm
  )
    return null;
  const resin = files.find(
    (f) =>
      f.role === "supplier-glb" &&
      f.taskId === assembly.assemblyId &&
      (f.storagePath === assembly.artifacts?.supplierGlb ||
        f.sourcePath === assembly.artifacts?.supplierGlb) &&
      f.parentRevision === source.revision &&
      f.sha256 === measured.data.sha256 &&
      f.decision === "approved",
  );
  if (!resin) return null;
  let file = resin;
  let dimensions = measured.data;
  if (route === "u1") {
    const color = job.figurineColorPrint;
    if (
      color?.assemblyId !== assembly.assemblyId ||
      color.sourceSha256 !== resin.sha256 ||
      color.status !== "ready"
    )
      return null;
    const normalized = deliverySchema.safeParse(color.delivery);
    if (
      !normalized.success ||
      Math.abs(normalized.data.bodyHeightMm - productionBodyHeightMm) > 0.05
    )
      return null;
    if (
      (["x", "y", "z"] as const).some(
        (axis) =>
          Math.abs(
            normalized.data.dimensionsMm[axis] -
              measured.data.dimensionsMm[axis],
          ) > 0.25,
      )
    )
      return null;
    const paint = files.find(
      (f) =>
        f.role === "supplier-painted-3mf" &&
        f.taskId === color.taskId &&
        (f.storagePath === color.asset?.storagePath ||
          f.sourcePath === color.asset?.storagePath) &&
        f.parentRevision === fingerprint([assembly.assemblyId, resin.sha256]) &&
        f.sha256 === normalized.data.sha256 &&
        f.decision === "approved",
    );
    if (
      !paint ||
      files.some((f) => f.taskId === color.taskId && f.decision === "pending")
    )
      return null;
    dimensions = normalized.data;
    file = paint;
  }
  // The operator must disposition every current return. Rejected alternatives
  // can stay in the review record; the artifacts used above require approval.
  if (
    files.some(
      (f) =>
        f.decision === "pending" &&
        (route === "u1" || f.taskId !== job.figurineColorPrint?.taskId),
    )
  )
    return null;
  const decisions = files
    .map((f) => [f.id, f.sha256, f.decision])
    .sort((a, b) => a[0].localeCompare(b[0]));
  return {
    file,
    dimensions,
    route,
    revision: fingerprint([
      source.revision,
      assembly.assemblyId,
      route,
      file.id,
      dimensions,
      decisions,
    ]),
  };
}

export function releasedPackage(
  jobId: string,
  job: FirebaseFirestore.DocumentData,
  files: ReviewFile[],
  order: FirebaseFirestore.DocumentData,
) {
  if (
    !["paid", "accepted", "in_production", "shipped", "completed"].includes(
      order.fulfillment?.stage,
    )
  )
    return null;
  const bundle = order.printBundle;
  const route = routeSchema.safeParse(bundle?.route);
  if (
    bundle?.status !== "ready" ||
    !route.success ||
    !bundle.storagePath?.startsWith(`supplier-packages/${job.uid}/${jobId}/`)
  )
    return null;
  const selected = deliveryCandidate(job, files, route.data);
  return selected && selected.revision === bundle.revision
    ? { path: String(bundle.storagePath), revision: selected.revision }
    : null;
}
