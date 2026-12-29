"use client";

import { useCallback, useEffect, useState } from "react";
import type { BatchSummary } from "@/lib/batchHistory";
import { SECONDARY_BUTTON_CLASS } from "./fields";

type Props = {
  busy: boolean;
  activeBatchId: string | null;
  onResume: (id: string, saved?: boolean) => Promise<void>;
  onPause: () => void;
};

export function BatchManager({ busy, activeBatchId, onResume, onPause }: Props) {
  const [batches, setBatches] = useState<BatchSummary[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [retrying, setRetrying] = useState<string | null>(null);
  const refresh = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch("/generate/history", { cache: "no-store", signal });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error ?? "Could not load batches");
      if (signal?.aborted) return;
      setBatches(payload.batches);
      setError("");
    } catch (error) {
      if (!signal?.aborted) setError(error instanceof Error ? error.message : "Could not load batches");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => { if (!controller.signal.aborted) return refresh(controller.signal); });
    return () => controller.abort();
  }, [busy, refresh]);

  async function retryMissing(batch: BatchSummary) {
    if (!window.confirm(`Submit a new billable batch for the ${batch.requestedImages - batch.imageCount} missing images?`)) return;
    setRetrying(batch.id);
    setError("");
    try {
      const response = await fetch("/generate/retry", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ batchId: batch.id }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Retry submission failed");
      await refresh();
      await onResume(data.batchId);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not retry");
    } finally {
      setRetrying(null);
    }
  }

  return (
    <section aria-label="Batch Manager" className="rounded-[20px] border border-[#262B36] bg-[#171A21] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">Batch Manager</h2>
        <button className={SECONDARY_BUTTON_CLASS} onClick={() => void refresh()}>Refresh</button>
      </div>
      <p className="mt-1 text-sm text-[#98A2B3]">Resume an existing batch without generating it again. Open saved results even after a restart.</p>
      {activeBatchId && <button className={SECONDARY_BUTTON_CLASS + " mt-3"} onClick={onPause}>Pause monitoring (keep batch running)</button>}
      {error && <p role="alert" className="mt-2 text-sm text-[#FCA5A5]">{error}</p>}
      {loading && <p className="mt-3 text-sm text-[#98A2B3]">Loading batches…</p>}
      {!loading && !error && batches.length === 0 && <p className="mt-3 text-sm text-[#98A2B3]">No saved batches.</p>}
      <div className="mt-3 max-h-[420px] space-y-2 overflow-y-auto">
        {batches.map((batch) => {
          const saved = batch.status === "complete";
          const partial = saved && batch.imageCount < batch.requestedImages;
          return (
            <div key={batch.id} className="rounded-xl border border-[#262B36] bg-[#0F1115] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-semibold">{batch.requestedImages} images · {new Date(batch.createdAt).toLocaleString()}</p>
                  <p className="break-all text-xs text-[#98A2B3]">{batch.id}</p>
                </div>
                <span className={saved ? "text-xs text-[#86EFAC]" : "text-xs text-[#FCD34D]"}>
                  {saved ? (partial ? "Partially saved" : "Saved") : batch.id === activeBatchId ? "Monitoring" : "Pending status check"}
                </span>
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-[#98A2B3]">{saved ? `${batch.imageCount}/${batch.requestedImages} images saved` : "Remote status not yet verified"}</p>
                <button disabled={busy || retrying !== null} className={SECONDARY_BUTTON_CLASS + " disabled:opacity-50"} onClick={() => void onResume(batch.id, saved)}>
                  {saved ? "View images" : "Resume / retrieve"}
                </button>
                {partial && <button disabled={busy || retrying !== null} className={SECONDARY_BUTTON_CLASS + " disabled:opacity-50"}
                  onClick={() => void retryMissing(batch)}>
                  {retrying === batch.id ? "Submitting…" : `Retry ${batch.requestedImages - batch.imageCount} missing`}
                </button>}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
