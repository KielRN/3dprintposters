"use client";

import { AuthPanel } from "@/components/AuthPanel";
import { getFirebaseCoreClients } from "@/lib/firebaseCore";
import {
  callableErrorMessage,
  callWithTransientRetry,
  isCallableAccessError,
} from "@/lib/callableRetry";
import { pipelineStageLabels, type FulfillmentStage } from "@/lib/pipeline";
import { onAuthStateChanged, signOut, type User } from "firebase/auth";
import { Box, Home, LogOut, Settings, Wrench } from "lucide-react";
import { httpsCallable } from "firebase/functions";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

type OperatorTab = "all" | "available" | "mine" | "done";

type OperatorJobSummary = {
  jobId: string;
  displayId: string;
  customerName: string;
  stage: FulfillmentStage;
  productionSubState: "printing" | "painting" | null;
  fulfillmentMode: string | null;
  manualReviewStatus: string | null;
  paintOption: "painted" | "unpainted" | null;
  productType: string | null;
  updatedAt: string | null;
};

type OperatorJobDetail = OperatorJobSummary & {
  shipTo: {
    name: string | null;
    line1: string | null;
    line2: string | null;
    city: string | null;
    state: string | null;
    postalCode: string | null;
    country: string | null;
  } | null;
  customerEmail: string | null;
  tracking: { carrier: string | null; number: string | null; at: string | null } | null;
  rejection: { reason: string | null; at: string | null } | null;
  bundle: { status: string; storagePath: string | null; error: string | null };
  history: Array<{ stage: string | null; at: string | null; by: string | null; note: string | null }>;
  previewUrl: string | null;
  bundleUrl: string | null;
  manufacturing?: { releaseReady: boolean };
  files: Array<{ name: string; url: string | null }>;
};

type OperatorJobPage = {
  items: OperatorJobSummary[];
  nextCursor: string | null;
};

const tabs: Array<{ id: OperatorTab; label: string }> = [
  { id: "all", label: "All Jobs" },
  { id: "available", label: "Available" },
  { id: "mine", label: "My jobs" },
  { id: "done", label: "Shipped & Done" },
];

function formatWhen(value: string | null) {
  if (!value) {
    return "—";
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat("en-US", {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(date);
}

function stageTone(stage: FulfillmentStage) {
  if (stage === "paid") {
    return "border-[var(--gold)]/40 bg-[var(--gold)]/10 text-[#8a6412]";
  }
  if (stage === "rejected_by_operator" || stage === "refunded") {
    return "border-[var(--coral)]/40 bg-[var(--coral)]/10 text-[var(--coral)]";
  }
  return "border-[var(--teal)]/40 bg-[var(--teal)]/10 text-[var(--teal)]";
}

export function OperatorConsole() {
  const firebaseClients = useMemo(() => getFirebaseCoreClients(), []);
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(Boolean(firebaseClients));
  const [role, setRole] = useState<{ isOperator: boolean } | null>(null);
  const [roleError, setRoleError] = useState("");
  const [tab, setTab] = useState<OperatorTab>("available");
  const [jobPages, setJobPages] = useState<Partial<Record<OperatorTab, OperatorJobPage>>>({});
  const [selectedJobId, setSelectedJobId] = useState("");
  const [detail, setDetail] = useState<OperatorJobDetail | null>(null);
  const [listLoading, setListLoading] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [error, setError] = useState("");
  const [rejectReason, setRejectReason] = useState("");
  const [reviewedConceptPath, setReviewedConceptPath] = useState("");
  const [carrier, setCarrier] = useState("");
  const [trackingNumber, setTrackingNumber] = useState("");
  const jobPagesRef = useRef<Partial<Record<OperatorTab, OperatorJobPage>>>({});
  const listRequestsRef = useRef(
    new Map<string, { promise: Promise<void>; token: symbol }>(),
  );

  const jobs = jobPages[tab]?.items ?? [];
  const nextCursor = jobPages[tab]?.nextCursor ?? null;

  useEffect(() => {
    if (!firebaseClients) {
      setAuthLoading(false);
      return;
    }
    return onAuthStateChanged(firebaseClients.auth, (nextUser) => {
      setUser(nextUser);
      setAuthLoading(false);
      setRole(null);
      setRoleError("");
      jobPagesRef.current = {};
      listRequestsRef.current.clear();
      setJobPages({});
      setListLoading(false);
      setSelectedJobId("");
      setDetail(null);
    });
  }, [firebaseClients]);

  const loadJobs = useCallback(
    async (nextTab: OperatorTab, options: { append?: boolean } = {}) => {
      if (!firebaseClients) {
        return;
      }

      const cursor = options.append ? jobPagesRef.current[nextTab]?.nextCursor : null;
      if (options.append && !cursor) {
        return;
      }

      const requestKey = `${nextTab}:${cursor ?? "first"}`;
      const existingRequest = listRequestsRef.current.get(requestKey)?.promise;
      if (existingRequest) {
        return existingRequest;
      }

      const requestUid = firebaseClients.auth.currentUser?.uid ?? null;
      const requestToken = Symbol(requestKey);
      const request = (async () => {
        setListLoading(true);
        setError("");
        try {
          const list = httpsCallable<
            { tab: OperatorTab; cursor?: string; limit: number },
            { items: OperatorJobSummary[]; nextCursor: string | null }
          >(firebaseClients.functions, "listOperatorJobs");
          const result = await callWithTransientRetry(() =>
            list({
              tab: nextTab,
              limit: 50,
              ...(cursor ? { cursor } : {}),
            }),
          );
          if (firebaseClients.auth.currentUser?.uid !== requestUid) {
            return;
          }

          setRole({ isOperator: true });
          setRoleError("");
          setJobPages((current) => {
            const priorItems = options.append ? (current[nextTab]?.items ?? []) : [];
            const byId = new Map(
              [...priorItems, ...result.data.items].map((item) => [item.jobId, item]),
            );
            const next = {
              ...current,
              [nextTab]: {
                items: Array.from(byId.values()),
                nextCursor: result.data.nextCursor,
              },
            };
            jobPagesRef.current = next;
            return next;
          });
        } catch (listError) {
          if (firebaseClients.auth.currentUser?.uid !== requestUid) {
            return;
          }
          if (isCallableAccessError(listError)) {
            setRole({ isOperator: false });
            setRoleError(
              callableErrorMessage(listError, "Could not verify operator access."),
            );
            return;
          }
          setRole((current) => current ?? { isOperator: true });
          setError(callableErrorMessage(listError, "Loading jobs failed."));
        } finally {
          if (listRequestsRef.current.get(requestKey)?.token === requestToken) {
            listRequestsRef.current.delete(requestKey);
          }
          setListLoading(listRequestsRef.current.size > 0);
        }
      })();

      listRequestsRef.current.set(requestKey, { promise: request, token: requestToken });
      return request;
    },
    [firebaseClients],
  );

  async function loadDetail(jobId: string) {
    if (!firebaseClients) {
      return;
    }
    setDetailLoading(true);
    setError("");
    try {
      const getJob = httpsCallable<{ jobId: string }, { job: OperatorJobDetail }>(
        firebaseClients.functions,
        "getOperatorJob",
      );
      const result = await callWithTransientRetry(() => getJob({ jobId }));
      setDetail(result.data.job);
    } catch (detailError) {
      setError(callableErrorMessage(detailError, "Loading the job failed."));
    } finally {
      setDetailLoading(false);
    }
  }

  useEffect(() => {
    if (!firebaseClients || authLoading || !user) {
      return;
    }
    if (user.isAnonymous) {
      setRole({ isOperator: false });
      setRoleError("Sign in with an operator account before opening the print console.");
      return;
    }
    void loadJobs(tab);
    setSelectedJobId("");
    setDetail(null);
  }, [authLoading, firebaseClients, loadJobs, tab, user]);

  async function runAction(input: Record<string, unknown>, callableName: string) {
    if (!firebaseClients || !detail) {
      return;
    }
    setActionBusy(true);
    setError("");
    try {
      const callable = httpsCallable<Record<string, unknown>, { job: OperatorJobDetail }>(
        firebaseClients.functions,
        callableName,
      );
      const result = await callable({ jobId: detail.jobId, ...input });
      if (result.data?.job) {
        setDetail(result.data.job);
      }
      await loadJobs(tab);
    } catch (actionError) {
      setError(callableErrorMessage(actionError, "The action failed."));
    } finally {
      setActionBusy(false);
    }
  }

  async function downloadSupplierPackage() {
    if (!firebaseClients || !detail) return;
    setActionBusy(true);
    setError("");
    try {
      const download = httpsCallable<{ jobId: string }, { url: string }>(firebaseClients.functions, "downloadFigurinePackage");
      const result = await download({ jobId: detail.jobId });
      window.location.assign(result.data.url);
    } catch (downloadError) {
      setError(callableErrorMessage(downloadError, "The supplier package is no longer released. Open Print Readiness to review the current files."));
      await loadDetail(detail.jobId);
    } finally {
      setActionBusy(false);
    }
  }

  if (authLoading || (user && role === null)) {
    return <section className="panel rounded-lg p-6">Checking access...</section>;
  }
  if (!user || !role?.isOperator) {
    return (
      <section className="panel rounded-lg p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="display text-2xl">Print Console</h1>
          <div className="flex items-center gap-2">
            <Link className="secondary-button h-10 min-h-0 px-3" href="/">
              <Home size={16} aria-hidden="true" />
              Home
            </Link>
            <Link className="secondary-button h-10 min-h-0 px-3" href="/admin">
              <Settings size={16} aria-hidden="true" />
              Admin
            </Link>
          </div>
        </div>
        <p className="mt-2 text-[var(--muted)]">
          {user
            ? "This account is not assigned the operator role. Contact the site admin."
            : "Sign in with your operator account to open the print console."}
        </p>
        {roleError ? (
          <p className="mt-3 rounded-lg border border-[var(--coral)]/40 bg-[var(--coral)]/10 p-3 text-sm font-bold text-[var(--coral)]">
            {roleError}
          </p>
        ) : null}
        <div className="mt-5 max-w-xl">
          <AuthPanel
            user={user}
            authLoading={authLoading}
            firebaseClients={firebaseClients}
            initialMode="sign-in"
            allowCreate={false}
            prompt="Sign in with your operator account to open the print console."
          />
        </div>
      </section>
    );
  }

  return (
    <section className="panel min-w-0 rounded-lg p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="display text-2xl">Print Console</h1>
        <div className="flex items-center gap-2">
          <Link className="secondary-button h-10 min-h-0 px-3" href="/">
            <Home size={16} aria-hidden="true" />
            Home
          </Link>
          <Link className="secondary-button h-10 min-h-0 px-3" href="/admin">
            <Settings size={16} aria-hidden="true" />
            Admin
          </Link>
          <button
            className="secondary-button h-10 min-h-0 px-3"
            type="button"
            onClick={() => {
              if (firebaseClients) {
                void signOut(firebaseClients.auth);
              }
            }}
          >
            <LogOut size={16} aria-hidden="true" />
            Sign out
          </button>
        </div>
      </div>
      <div className="mt-4 flex gap-2">
        {tabs.map((entry) => (
          <button
            key={entry.id}
            type="button"
            onClick={() => setTab(entry.id)}
            className={`rounded-full px-4 py-2 text-sm font-black ${
              tab === entry.id
                ? "bg-[var(--teal)] text-white"
                : "bg-black/5 text-[var(--muted)]"
            }`}
          >
            {entry.label}
          </button>
        ))}
      </div>

      {error ? (
        <p className="mt-3 rounded-lg border border-[var(--coral)]/40 bg-[var(--coral)]/10 p-3 text-sm font-bold text-[var(--coral)]">
          {error}
        </p>
      ) : null}

      <div className="mt-4 grid gap-4 lg:grid-cols-[2fr_3fr]">
        <div className="flex flex-col gap-2">
          {listLoading ? <p className="text-sm text-[var(--muted)]">Loading…</p> : null}
          {!listLoading && jobs.length === 0 ? (
            <p className="text-sm text-[var(--muted)]">No jobs in this queue.</p>
          ) : null}
          {jobs.map((job) => (
            <button
              key={job.jobId}
              type="button"
              onClick={() => {
                setSelectedJobId(job.jobId);
                void loadDetail(job.jobId);
              }}
              className={`flex items-center justify-between gap-3 rounded-lg border p-3 text-left ${
                selectedJobId === job.jobId
                  ? "border-[var(--teal)] bg-[var(--teal)]/5"
                  : "border-black/10 bg-white"
              }`}
            >
              <span className="min-w-0">
                <span className="font-black">{job.customerName}</span>{" "}
                <span className="text-[var(--muted)]">#{job.displayId}</span>
              </span>
              <span
                className={`shrink-0 rounded-full border px-2 py-1 text-xs font-black ${stageTone(job.stage)}`}
              >
                {pipelineStageLabels[job.stage]}
                {job.productionSubState ? ` · ${job.productionSubState}` : ""}
              </span>
              <span className="shrink-0 text-xs text-[var(--muted)]">
                {formatWhen(job.updatedAt)}
              </span>
            </button>
          ))}
          {nextCursor ? (
            <button
              type="button"
              disabled={listLoading}
              onClick={() => void loadJobs(tab, { append: true })}
              className="secondary-button mt-2 h-10 min-h-0 w-full px-3 disabled:opacity-50"
            >
              {listLoading ? "Loading more…" : "Load more"}
            </button>
          ) : null}
        </div>

        <div className="rounded-lg border border-black/10 p-4">
          {detailLoading ? <p className="text-sm text-[var(--muted)]">Loading job…</p> : null}
          {!detailLoading && !detail ? (
            <p className="text-sm text-[var(--muted)]">Select a job to see details.</p>
          ) : null}
          {detail && !detailLoading ? (
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-black">
                  {detail.customerName} — #{detail.displayId}
                </h2>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <button type="button" className="secondary-button h-10 min-h-0 px-3" disabled={actionBusy} onClick={() => void loadDetail(detail.jobId)}>Refresh job</button>
                  <Link
                    className="secondary-button h-10 min-h-0 px-3"
                    href={`/jobs/${detail.jobId}?operator=1`}
                  >
                    <Box size={16} aria-hidden="true" />
                    Preview Page
                  </Link>
                  {detail.productType === "figurine" ? (
                    <Link
                      className="primary-button h-10 min-h-0 px-3"
                      href={`/jobs/${detail.jobId}/print-readiness?operator=1`}
                    >
                      <Wrench size={16} aria-hidden="true" />
                      Print Readiness
                    </Link>
                  ) : null}
                  <span
                    className={`rounded-full border px-3 py-1 text-sm font-black ${stageTone(detail.stage)}`}
                  >
                    {pipelineStageLabels[detail.stage]}
                  </span>
                </div>
              </div>
              <p className="text-sm text-[var(--muted)]">
                {detail.productType ?? "product"} ·{" "}
                {detail.paintOption === "painted" ? "Painted & finished" : "Unpainted"} ·
                last action {formatWhen(detail.updatedAt)}
              </p>

              {detail.fulfillmentMode === "manual_proof_required" ? (
                <p className="rounded-lg border border-[var(--gold)]/40 bg-[var(--gold)]/10 p-3 text-sm font-bold text-[#8a6412]">
                  Manual studio review: {detail.manualReviewStatus ?? "requested"}
                </p>
              ) : null}

              {detail.previewUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={detail.previewUrl}
                  alt="Job preview"
                  className="max-h-56 w-fit rounded-lg border border-black/10"
                />
              ) : null}

              {detail.shipTo ? (
                <div className="rounded-lg bg-black/5 p-3 text-sm">
                  <p className="font-black">Ship to</p>
                  <p>{detail.shipTo.name}</p>
                  <p>{detail.shipTo.line1}</p>
                  {detail.shipTo.line2 ? <p>{detail.shipTo.line2}</p> : null}
                  <p>
                    {detail.shipTo.city}, {detail.shipTo.state} {detail.shipTo.postalCode}{" "}
                    {detail.shipTo.country}
                  </p>
                </div>
              ) : null}

              {detail.rejection?.reason ? (
                <p className="rounded-lg border border-[var(--coral)]/40 bg-[var(--coral)]/10 p-3 text-sm">
                  Rejected: {detail.rejection.reason}
                </p>
              ) : null}

              <div className="flex flex-wrap gap-2">
                {detail.stage === "paid" &&
                !(
                  detail.fulfillmentMode === "manual_proof_required" &&
                  detail.manualReviewStatus !== "released"
                ) ? (
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => void runAction({}, "operatorAcceptJob")}
                    className="rounded-lg bg-[var(--teal)] px-4 py-2 font-black text-white disabled:opacity-50"
                  >
                    {actionBusy ? "Accepting…" : "Accept job"}
                  </button>
                ) : null}

                {detail.productType === "figurine" ? (
                  <button type="button" disabled={actionBusy || !detail.manufacturing?.releaseReady} onClick={() => void downloadSupplierPackage()} className="secondary-button disabled:opacity-50">Download released supplier package (.zip)</button>
                ) : null}
                {detail.productType !== "figurine" && detail.stage !== "paid" && detail.bundle.status === "ready" && detail.bundleUrl ? (
                  <a
                    href={detail.bundleUrl}
                    className="rounded-lg border border-[var(--teal)] px-4 py-2 font-black text-[var(--teal)]"
                  >
                    Download print bundle (.zip)
                  </a>
                ) : null}
                {detail.productType !== "figurine" && detail.stage !== "paid" && detail.bundle.status === "building" ? (
                  <span className="px-2 py-2 text-sm text-[var(--muted)]">
                    Bundle building — refresh shortly.
                  </span>
                ) : null}
                {detail.productType !== "figurine" && detail.stage !== "paid" && detail.bundle.status === "failed" ? (
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => void loadDetail(detail.jobId)}
                    className="rounded-lg border border-[var(--coral)] px-4 py-2 font-black text-[var(--coral)]"
                  >
                    Bundle failed — use individual files below
                  </button>
                ) : null}

                {detail.stage === "accepted" ? (
                  <button
                    type="button"
                    disabled={actionBusy || (detail.productType === "figurine" && !detail.manufacturing?.releaseReady)}
                    onClick={() =>
                      void runAction({ action: "start_production" }, "operatorUpdateFulfillment")
                    }
                    className="rounded-lg bg-[var(--teal)] px-4 py-2 font-black text-white disabled:opacity-50"
                  >
                    Start production
                  </button>
                ) : null}

                {detail.stage === "in_production" && detail.paintOption === "painted" ? (
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() =>
                      void runAction(
                        {
                          action: "set_production_substate",
                          subState:
                            detail.productionSubState === "painting" ? "printing" : "painting",
                        },
                        "operatorUpdateFulfillment",
                      )
                    }
                    className="rounded-lg border border-[var(--teal)] px-4 py-2 font-black text-[var(--teal)] disabled:opacity-50"
                  >
                    {detail.productionSubState === "painting"
                      ? "Back to printing"
                      : "Move to painting"}
                  </button>
                ) : null}
              </div>

              {detail.productType === "figurine" && !detail.manufacturing?.releaseReady ? <p className="text-sm text-[var(--muted)]">Review the manufacturing files and release a supplier package in Print Readiness before starting production.</p> : null}

              {detail.stage === "paid" &&
              detail.fulfillmentMode === "manual_proof_required" &&
              detail.manualReviewStatus !== "released" ? (
                <div className="rounded-lg border border-[var(--gold)]/40 bg-[var(--gold)]/10 p-3">
                  <p className="text-sm font-black">Release reviewed concept</p>
                  <p className="mt-1 text-xs text-[var(--muted)]">
                    Paste a reviewed concept path from this job&apos;s generated folder.
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <input
                      className="min-w-72 flex-1 rounded-lg border border-black/20 px-3 py-2 text-sm"
                      placeholder={`generated/.../${detail.jobId}/concept.png`}
                      value={reviewedConceptPath}
                      onChange={(event) => setReviewedConceptPath(event.target.value)}
                    />
                    <button
                      type="button"
                      disabled={actionBusy || reviewedConceptPath.trim().length < 12}
                      onClick={() =>
                        void runAction(
                          {
                            action: "release_manual_proof",
                            reviewedConceptPath: reviewedConceptPath.trim(),
                          },
                          "operatorUpdateFulfillment",
                        )
                      }
                      className="rounded-lg bg-[var(--teal)] px-4 py-2 font-black text-white disabled:opacity-50"
                    >
                      Release to build
                    </button>
                  </div>
                </div>
              ) : null}

              {detail.stage === "in_production" ? (
                <div className="rounded-lg border border-black/10 p-3">
                  <p className="text-sm font-black">Mark shipped</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <input
                      className="rounded-lg border border-black/20 px-3 py-2 text-sm"
                      placeholder="Carrier (USPS, UPS…)"
                      value={carrier}
                      onChange={(event) => setCarrier(event.target.value)}
                    />
                    <input
                      className="rounded-lg border border-black/20 px-3 py-2 text-sm"
                      placeholder="Tracking number"
                      value={trackingNumber}
                      onChange={(event) => setTrackingNumber(event.target.value)}
                    />
                    <button
                      type="button"
                      disabled={actionBusy || carrier.length < 2 || trackingNumber.length < 4}
                      onClick={() =>
                        void runAction(
                          { action: "ship", carrier, trackingNumber },
                          "operatorUpdateFulfillment",
                        )
                      }
                      className="rounded-lg bg-[var(--teal)] px-4 py-2 font-black text-white disabled:opacity-50"
                    >
                      Mark shipped
                    </button>
                  </div>
                </div>
              ) : null}

              {detail.stage === "accepted" || detail.stage === "in_production" ? (
                <div className="rounded-lg border border-black/10 p-3">
                  <p className="text-sm font-black">Reject job</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <input
                      className="min-w-64 flex-1 rounded-lg border border-black/20 px-3 py-2 text-sm"
                      placeholder="Reason (required)"
                      value={rejectReason}
                      onChange={(event) => setRejectReason(event.target.value)}
                    />
                    <button
                      type="button"
                      disabled={actionBusy || rejectReason.trim().length < 5}
                      onClick={() =>
                        void runAction(
                          { action: "reject", reason: rejectReason.trim() },
                          "operatorUpdateFulfillment",
                        )
                      }
                      className="rounded-lg border border-[var(--coral)] px-4 py-2 font-black text-[var(--coral)] disabled:opacity-50"
                    >
                      Reject for printing
                    </button>
                  </div>
                </div>
              ) : null}

              {detail.tracking?.number ? (
                <p className="text-sm">
                  Shipped via {detail.tracking.carrier} — tracking{" "}
                  <span className="font-black">{detail.tracking.number}</span>
                </p>
              ) : null}

              {detail.stage !== "paid" && detail.files.length > 0 ? (
                <details className="rounded-lg border border-black/10 p-3">
                  <summary className="cursor-pointer text-sm font-black">
                    {detail.productType === "figurine" ? "Studio original files (not released supplier files)" : "Additional files"}
                  </summary>
                  <ul className="mt-2 flex flex-col gap-1 text-sm">
                    {detail.files.map((file) => (
                      <li key={file.name}>
                        {file.url ? (
                          <a className="text-[var(--teal)] underline" href={file.url}>
                            {file.name}
                          </a>
                        ) : (
                          <span className="text-[var(--muted)]">{file.name} (unavailable)</span>
                        )}
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}

              {detail.history.length > 0 ? (
                <div className="rounded-lg bg-black/5 p-3">
                  <p className="text-sm font-black">History</p>
                  <ul className="mt-1 flex flex-col gap-1 text-xs text-[var(--muted)]">
                    {detail.history.map((entry, index) => (
                      <li key={index}>
                        {formatWhen(entry.at)} — {entry.stage} by {entry.by}
                        {entry.note ? ` — ${entry.note}` : ""}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}

