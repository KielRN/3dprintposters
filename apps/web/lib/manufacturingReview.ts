export type ManufacturingFile = {
  id: string;
  role: string;
  sha256: string;
  decision: "pending" | "approved" | "rejected";
  notes?: string | null;
  storagePath: string;
  taskId?: string | null;
  url?: string | null;
};

export type ManufacturingReview = {
  files: ManufacturingFile[];
  assemblyReady: boolean;
  routes: Array<"resin" | "u1">;
  releaseReady: boolean;
  dimensionsMm: { x: number; y: number; z: number } | null;
  bodyHeightMm: number | null;
  colorStatus: string | null;
  colorError: string | null;
};

export function correctionExtension(role: string): "glb" | "3mf" | null {
  return role === "provider-glb"
    ? "glb"
    : ["supplier-painted-3mf", "color-painted-3mf"].includes(role)
      ? "3mf"
      : null;
}

export function correctionFileError(role: string, name: string, size: number) {
  const extension = correctionExtension(role);
  if (!extension || !name.toLowerCase().endsWith(`.${extension}`)) {
    return `Choose a corrected ${extension?.toUpperCase() ?? "supported"} file.`;
  }
  return size <= 0 || size > 100 * 1024 * 1024
    ? "Choose a non-empty file up to 100 MB."
    : null;
}

export function colorAction(review: ManufacturingReview) {
  if (
    review.colorStatus === "submission_unknown" ||
    review.colorStatus === "failed"
  )
    return "blocked";
  if (review.colorStatus === "ready") return "ready";
  if (review.colorStatus) return "check";
  return "start";
}
