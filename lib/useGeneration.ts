"use client";

import { useRef, useState } from "react";
import { abortableSleep, getBatchJson, isTerminalBatch, retryBatchRequest } from "./batchPolling";
import { LAST_HOUSE_VIEW_KEY } from "./houseProfile";
import { writeLocalStore } from "./localStore";
import { buildGeneratePayload, type Setup } from "./setup";

export type GeneratedImage = {
  b64_json?: string | null;
};

export type GenerationUiState =
  | "idle"
  | "preparing"
  | "sending"
  | "generating"
  | "complete"
  | "error"
  | "cancelled"
  | "interrupted";

type GenerateResponse = Array<{
  data?: GeneratedImage[];
}>;

type BatchSubmitResponse = {
  mode: "batch";
  batchId: string;
  status: string;
};

type BatchStatusResponse = {
  batchId: string;
  status: string;
  requestCounts?: {
    total?: number;
    completed?: number;
    failed?: number;
  } | null;
};

type BatchResultResponse = {
  batchId: string;
  status: string;
  results: GenerateResponse;
  requestedImages?: number;
};

export function useGeneration() {
  const [images, setImages] = useState<GeneratedImage[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [generationUiState, setGenerationUiState] = useState<GenerationUiState>("idle");
  const [generationProgress, setGenerationProgress] = useState<number | null>(null);
  const [generationStatusMessage, setGenerationStatusMessage] = useState("");
  const activeRequestControllerRef = useRef<AbortController | null>(null);
  const cancelRequestedRef = useRef(false);
  const activeBatchIdRef = useRef<string | null>(null);
  const [activeBatchId, setActiveBatchId] = useState<string | null>(null);

  async function generate(setup: Setup) {
    if (activeRequestControllerRef.current) return;
    const controller = new AbortController();
    activeRequestControllerRef.current = controller;
    cancelRequestedRef.current = false;
    activeBatchIdRef.current = null;
    setActiveBatchId(null);
    setIsGenerating(true);
    setGenerationUiState("preparing");
    setGenerationProgress(null);
    setGenerationStatusMessage("Preparing prompt...");

    try {
      setGenerationUiState("sending");
      setGenerationStatusMessage("Sending request...");

      if (setup.house.view) {
        writeLocalStore(LAST_HOUSE_VIEW_KEY, setup.house.view);
      }

      const response = await fetch("/generate", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(buildGeneratePayload(setup)),
        signal: controller.signal,
      });

      const contentType = response.headers.get("content-type") ?? "";
      const rawBody = await response.text();

      let payload: unknown = null;

      if (contentType.includes("application/json")) {
        try {
          payload = JSON.parse(rawBody);
        } catch {
          payload = null;
        }
      }

      if (!contentType.includes("application/json")) {
        console.error("/generate returned non-JSON response", {
          status: response.status,
          contentType,
          bodyPreview: rawBody.slice(0, 300),
        });
        setGenerationUiState("error");
        setGenerationProgress(null);
        setGenerationStatusMessage("Image generation failed.");
        setImages([]);
        return;
      }

      if (!response.ok) {
        const message =
          typeof payload === "object" &&
          payload !== null &&
          "error" in payload &&
          typeof (payload as { error?: unknown }).error === "string"
            ? (payload as { error: string }).error
            : "Image generation failed";

        console.error(message);
        setGenerationUiState("error");
        setGenerationProgress(null);
        setGenerationStatusMessage(message);
        setImages([]);
        return;
      }

      if (Array.isArray(payload)) {
        const data: GenerateResponse = payload;
        setGenerationUiState("generating");
        setGenerationProgress(null);
        setGenerationStatusMessage("Generating images...");
        setImages(data.flatMap((item) => item.data ?? []));
        setGenerationUiState("complete");
        setGenerationStatusMessage(`Generated ${data.length} image responses.`);
        return;
      }

      const batchSubmit =
        typeof payload === "object" &&
        payload !== null &&
        "mode" in payload &&
        (payload as { mode?: unknown }).mode === "batch" &&
        "batchId" in payload &&
        typeof (payload as { batchId?: unknown }).batchId === "string"
          ? (payload as BatchSubmitResponse)
          : null;

      if (!batchSubmit) {
        setGenerationUiState("error");
        setGenerationProgress(null);
        setGenerationStatusMessage("Unexpected response from /generate.");
        setImages([]);
        return;
      }

      await monitorBatch(batchSubmit.batchId, controller.signal);
    } catch (error) {
      handleFailure(error);
    } finally {
      finishMonitoring();
    }
  }

  function handleFailure(error: unknown) {
    const batchId = activeBatchIdRef.current;
    const message = error instanceof Error ? error.message : "Request failed";
    if (cancelRequestedRef.current) {
      setGenerationUiState(batchId ? "interrupted" : "cancelled");
      setGenerationStatusMessage(batchId ? "Cancellation requested. Check Batch Manager for the actual status." : "Generation cancelled.");
    } else if (batchId) {
      setGenerationUiState("interrupted");
      setGenerationStatusMessage(`Batch ${batchId}: ${message}. Resume in Batch Manager; do not resubmit.`);
    } else {
      setGenerationUiState("error");
      setGenerationStatusMessage(message);
    }
    setGenerationProgress(null);
    console.error("Request failed:", error);
  }

  function finishMonitoring() {
    setIsGenerating(false);
    activeRequestControllerRef.current = null;
    activeBatchIdRef.current = null;
    setActiveBatchId(null);
    cancelRequestedRef.current = false;
  }

  async function monitorBatch(batchId: string, signal: AbortSignal, saved = false) {
    activeBatchIdRef.current = batchId;
    setActiveBatchId(batchId);
    setGenerationUiState("generating");
    setGenerationProgress(null);
    setGenerationStatusMessage(`Checking batch ${batchId}...`);
    const onRetry = (attempt: number, delay: number) =>
      setGenerationStatusMessage(`Connection interrupted. Retry ${attempt}/5 in ${delay / 1000}s. Your batch is saved.`);
    const query = `batchId=${encodeURIComponent(batchId)}`;
    let terminalStatus = "completed";
    if (!saved) {
      while (true) {
        const status = await retryBatchRequest(
          () => getBatchJson<BatchStatusResponse>(`/generate/status?${query}`, signal),
          signal, onRetry
        );
        if (status.batchId !== batchId || typeof status.status !== "string") {
          throw new Error("Invalid batch status response");
        }
        const counts = status.requestCounts;
        if (counts?.total) {
          const processed = (counts.completed ?? 0) + (counts.failed ?? 0);
          setGenerationProgress(Math.min(100, Math.round(processed / counts.total * 100)));
          setGenerationStatusMessage(`Generating images... ${processed} of ${counts.total} batch requests finished.`);
        } else {
          setGenerationStatusMessage(`Batch status: ${status.status}`);
        }
        if (isTerminalBatch(status.status)) {
          terminalStatus = status.status;
          break;
        }
        await abortableSleep(5000, signal);
      }
    }
    setGenerationStatusMessage("Retrieving batch images...");
    const result = await retryBatchRequest(
      () => getBatchJson<BatchResultResponse>(`/generate/result?${query}`, signal),
      signal, onRetry
    );
    if (!Array.isArray(result.results)) throw new Error("Invalid batch result response");
    const flattened = result.results.flatMap((item) => item.data ?? []);
    setImages(flattened);
    const partial = terminalStatus !== "completed" ||
      (result.requestedImages !== undefined && flattened.length < result.requestedImages);
    setGenerationUiState(partial ? "interrupted" : "complete");
    setGenerationProgress(partial ? null : 100);
    setGenerationStatusMessage(partial
      ? `Batch ${terminalStatus}: ${flattened.length} of ${result.requestedImages ?? "requested"} images recovered.`
      : `Batch complete: ${flattened.length} images loaded.`);
  }

  async function resumeBatch(batchId: string, saved = false) {
    if (activeRequestControllerRef.current) return;
    const controller = new AbortController();
    activeRequestControllerRef.current = controller;
    cancelRequestedRef.current = false;
    setIsGenerating(true);
    try {
      await monitorBatch(batchId, controller.signal, saved);
    } catch (error) {
      handleFailure(error);
    } finally {
      finishMonitoring();
    }
  }

  function pauseMonitoring() {
    if (activeBatchIdRef.current) activeRequestControllerRef.current?.abort();
  }

  async function cancelGeneration() {
    if (!isGenerating) {
      return;
    }

    cancelRequestedRef.current = true;
    setGenerationStatusMessage("Cancelling generation...");

    activeRequestControllerRef.current?.abort();

    const batchId = activeBatchIdRef.current;

    if (!batchId) {
      return;
    }

    try {
      await fetch("/generate/cancel", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ batchId }),
      });
    } catch (error) {
      console.error("Failed to cancel batch job:", error);
    }
  }

  return {
    images,
    isGenerating,
    generationUiState,
    generationProgress,
    generationStatusMessage,
    generate,
    resumeBatch,
    pauseMonitoring,
    activeBatchId,
    cancelGeneration,
  };
}
