"use client";

import { useState } from "react";
import { httpsCallable } from "firebase/functions";
import { ref, uploadBytes } from "firebase/storage";
import type { FirebaseClients } from "@/lib/firebase";
import { callableErrorMessage } from "@/lib/callableRetry";
import {
  colorAction,
  correctionExtension,
  correctionFileError,
  type ManufacturingFile,
  type ManufacturingReview,
} from "@/lib/manufacturingReview";
import { FigurineArtifactPreview } from "./PrintFilePreview";

export function ManufacturingReleaseReview({
  jobId,
  clients,
  review,
  conceptUrl,
  refresh,
}: {
  jobId: string;
  clients: FirebaseClients;
  review: ManufacturingReview;
  conceptUrl?: string;
  refresh: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const color = colorAction(review);
  const supplierApproved = review.files.some(
    (file) => file.role === "supplier-glb" && file.decision === "approved",
  );

  async function action(name: string, input: Record<string, unknown> = {}) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      // Mutations, especially paid Meshy startup, must never be automatically retried.
      const callable = httpsCallable<
        Record<string, unknown>,
        { url?: string; status?: string }
      >(clients.functions, name, { timeout: 540_000 });
      const result = await callable({ jobId, ...input });
      if (name === "downloadFigurinePackage" && result.data.url)
        window.location.assign(result.data.url);
      setNotice(
        result.data.status === "pending"
          ? "Color conversion is pending. Check progress when ready."
          : "Action completed. Review the refreshed files below.",
      );
    } catch (failure) {
      setError(
        callableErrorMessage(
          failure,
          "Manufacturing action failed. Refresh to check server state before trying again.",
        ),
      );
    } finally {
      try {
        await refresh();
      } catch (failure) {
        setError(
          callableErrorMessage(
            failure,
            "Could not refresh manufacturing state. Refresh before continuing.",
          ),
        );
      }
      setBusy(false);
    }
  }

  async function replace(file: ManufacturingFile, correction: File) {
    const invalid = correctionFileError(
      file.role,
      correction.name,
      correction.size,
    );
    const operatorUid = clients.auth.currentUser?.uid;
    if (invalid || !operatorUid) {
      setError(invalid ?? "Sign in with your operator account.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const storagePath = `operator-uploads/${operatorUid}/${jobId}/${crypto.randomUUID()}.${correctionExtension(file.role)}`;
      await uploadBytes(ref(clients.storage, storagePath), correction, {
        contentType:
          file.role === "provider-glb" ? "model/gltf-binary" : "model/3mf",
      });
      const callable = httpsCallable(
        clients.functions,
        "replaceManufacturingFile",
        { timeout: 540_000 },
      );
      await callable({ jobId, id: file.id, storagePath });
      setNotice(
        "Correction uploaded and normalized. Review and approve the new file revision.",
      );
    } catch (failure) {
      setError(callableErrorMessage(failure, "Correction upload failed."));
    } finally {
      try {
        await refresh();
      } catch (failure) {
        setError(
          callableErrorMessage(
            failure,
            "Could not refresh manufacturing state.",
          ),
        );
      }
      setBusy(false);
    }
  }

  return (
    <div className="mt-6 space-y-5 rounded-lg border border-black/10 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-black">Supplier manufacturing release</h2>
        <button
          type="button"
          className="secondary-button"
          disabled={busy}
          onClick={() => void action("getManufacturingReview")}
        >
          Refresh files and release status
        </button>
      </div>
      <p className="text-sm text-[var(--muted)]">
        Compare every current file with the approved concept. Approval is tied
        to its exact SHA-256 revision. Rejected alternatives may remain, but the
        selected model must be approved before advancing.
      </p>
      {conceptUrl ? (
        <a href={conceptUrl} target="_blank" rel="noreferrer">
          <img
            src={conceptUrl}
            alt="Customer-approved figurine concept"
            className="max-h-80 rounded-lg object-contain"
          />
          <span className="text-sm underline">Open approved concept</span>
        </a>
      ) : (
        <p className="text-sm">
          Approved concept image unavailable. Refresh before reviewing.
        </p>
      )}
      <p className="text-sm font-bold">
        Body:{" "}
        {review.bodyHeightMm == null
          ? "Pending server measurement"
          : `${review.bodyHeightMm.toFixed(1)} mm`}{" "}
        (target 152 mm / about 6 in). Base adds height.
        <br />
        Assembled dimensions (X × Y × Z):{" "}
        {review.dimensionsMm
          ? `${review.dimensionsMm.x.toFixed(1)} × ${review.dimensionsMm.y.toFixed(1)} × ${review.dimensionsMm.z.toFixed(1)} mm`
          : "Pending server measurement"}
      </p>
      {error ? (
        <p role="alert" className="text-sm font-bold text-[var(--coral)]">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="text-sm font-bold text-[var(--teal)]">
          {notice}
        </p>
      ) : null}
      <div className="grid gap-4 xl:grid-cols-2">
        {review.files.map((file) => (
          <article
            key={`${file.id}:${file.sha256}`}
            className="min-w-0 space-y-3 rounded-lg border border-black/10 p-4"
          >
            <h3 className="font-black">
              {file.role.replaceAll("-", " ")} · {file.decision}
            </h3>
            <p className="break-all text-xs text-[var(--muted)]">
              {file.id}
              <br />
              SHA-256: {file.sha256}
              {file.taskId ? (
                <>
                  <br />
                  Task: {file.taskId}
                </>
              ) : null}
            </p>
            {file.url ? (
              <>
                {/\.glb$/i.test(file.storagePath) ? (
                  <FigurineArtifactPreview
                    artifactLabel="GLB"
                    title={file.role}
                    previewUrl={file.url}
                    modelOrientation="viewer-y-up"
                    status={file.decision}
                    details={[]}
                  />
                ) : /\.(png|jpe?g|webp)$/i.test(file.storagePath) ? (
                  <img
                    src={file.url}
                    alt={file.role}
                    className="max-h-72 rounded-lg object-contain"
                  />
                ) : null}
                <a
                  href={file.url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-sm font-bold text-[var(--teal)] underline"
                >
                  Open current file
                </a>
              </>
            ) : (
              <p className="text-sm">
                File link unavailable. Refresh to renew it.
              </p>
            )}
            <label className="block text-sm">
              Review / correction notes
              <textarea
                value={notes[file.id] ?? file.notes ?? ""}
                onChange={(event) =>
                  setNotes((current) => ({
                    ...current,
                    [file.id]: event.target.value,
                  }))
                }
                className="mt-1 w-full rounded-lg border border-black/20 p-2"
                disabled={busy}
              />
            </label>
            <div className="flex flex-wrap gap-2">
              {(["approved", "rejected"] as const).map((decision) => (
                <button
                  key={decision}
                  type="button"
                  className="secondary-button"
                  disabled={busy || !conceptUrl || !file.url}
                  onClick={() =>
                    void action("reviewManufacturingFile", {
                      id: file.id,
                      sha256: file.sha256,
                      decision,
                      notes: notes[file.id] ?? file.notes ?? "",
                    })
                  }
                >
                  {decision === "approved"
                    ? "Approve this revision"
                    : "Reject this revision"}
                </button>
              ))}
            </div>
            {correctionExtension(file.role) ? (
              <label className="block text-sm">
                Upload corrected {correctionExtension(file.role)?.toUpperCase()}{" "}
                (up to 100 MB)
                <input
                  type="file"
                  accept={`.${correctionExtension(file.role)}`}
                  disabled={busy}
                  className="mt-2 block w-full text-sm"
                  onChange={(event) => {
                    const selected = event.target.files?.[0];
                    event.target.value = "";
                    if (selected) void replace(file, selected);
                  }}
                />
              </label>
            ) : null}
          </article>
        ))}
      </div>
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          className="primary-button"
          disabled={busy || !review.assemblyReady}
          onClick={() => void action("generateFigurineAssembly")}
        >
          Build 152 mm body + base assembly
        </button>
        <button
          type="button"
          className="secondary-button"
          disabled={
            busy ||
            !supplierApproved ||
            color === "blocked" ||
            color === "ready"
          }
          onClick={() => void action("runFigurineColorPrint")}
        >
          {color === "check"
            ? "Check Meshy color conversion progress"
            : color === "ready"
              ? "Color conversion ready"
              : "Start Meshy cartoon4 color conversion · 10 credits"}
        </button>
        {(["resin", "u1"] as const).map((route) => (
          <button
            type="button"
            key={route}
            className="secondary-button"
            disabled={busy || !review.routes.includes(route)}
            onClick={() => void action("releaseFigurinePackage", { route })}
          >
            Release {route === "u1" ? "U1 painted 3MF" : "resin"} package
          </button>
        ))}
        <button
          type="button"
          className="primary-button"
          disabled={busy || !review.releaseReady}
          onClick={() => void action("downloadFigurinePackage")}
        >
          Download released supplier package
        </button>
      </div>
      <p className="text-xs text-[var(--muted)]">
        Color conversion consumes 10 Meshy credits when started. Progress checks
        reuse the current task. Downloads verify the live release and request a
        fresh link every time.
      </p>
      <p className="text-xs text-[var(--muted)]">
        For U1 files, inspect eyes, color boundaries, actual filament
        assignments and support placement in the slicer. Record findings in the
        file review notes before approving. A returned 3MF remains available for
        correction if its dimension or geometry check fails.
      </p>
      {review.colorStatus ? (
        <p className="text-sm">
          Color status: {review.colorStatus.replaceAll("_", " ")}
        </p>
      ) : null}
      {review.colorError || color === "blocked" ? (
        <p role="alert" className="text-sm text-[var(--coral)]">
          {review.colorError}{" "}
          {color === "blocked"
            ? "Contact studio support to resolve this task before another paid submission."
            : ""}
        </p>
      ) : null}
    </div>
  );
}
