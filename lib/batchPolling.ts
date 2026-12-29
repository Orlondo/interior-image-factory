export const TERMINAL_BATCH_STATUSES = ["completed", "expired", "failed", "cancelled"] as const;

export function isTerminalBatch(status: string): boolean {
  return (TERMINAL_BATCH_STATUSES as readonly string[]).includes(status);
}

export const RETRY_DELAYS = [5000, 10000, 20000, 40000, 60000];

export class BatchRequestError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

export function isRetryableBatchError(error: unknown): boolean {
  if (error instanceof BatchRequestError) {
    return error.status === undefined || error.status === 408 || error.status === 429 || error.status >= 500;
  }
  return error instanceof TypeError;
}

export function abortableSleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(signal.reason); return; }
    const onAbort = () => { clearTimeout(timer); reject(signal.reason); };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

export async function retryBatchRequest<T>(
  request: () => Promise<T>,
  signal: AbortSignal,
  onRetry: (attempt: number, delay: number) => void,
  wait = abortableSleep,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    try {
      return await request();
    } catch (error) {
      signal.throwIfAborted();
      if (!isRetryableBatchError(error) || attempt >= RETRY_DELAYS.length) throw error;
      const delay = RETRY_DELAYS[attempt];
      onRetry(attempt + 1, delay);
      await wait(delay, signal);
    }
  }
}

export async function getBatchJson<T>(url: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(url, { signal, cache: "no-store" });
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new BatchRequestError("Invalid batch response", response.status);
  }
  if (!response.ok) {
    const message = (payload as { error?: string } | null)?.error;
    throw new BatchRequestError(message || `Batch request failed (${response.status})`, response.status);
  }
  return payload as T;
}
