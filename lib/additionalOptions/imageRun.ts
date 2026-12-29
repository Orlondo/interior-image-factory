import type { RunEvent } from "./runEvents";

/** What went wrong with one image request. `status` and `code` come from OpenAI when it answered. */
export type ImageError = Error & { status?: number; code?: string };

export function toImageError(error: unknown): ImageError {
  return error instanceof Error ? error : new Error(String(error));
}

/** Out of credit. OpenAI also answers 429 for this, but waiting never fixes it. */
export function isOutOfCredit(error: ImageError): boolean {
  return (
    error.status === 402 ||
    error.code === "insufficient_quota" ||
    error.code === "billing_hard_limit_reached" ||
    /exceeded your current quota|billing hard limit/i.test(error.message)
  );
}

export function canRetryRateLimit(error: ImageError): boolean {
  return error.status === 429 && !isOutOfCredit(error);
}

/** Problems with the account or key: every other image would fail the same way. */
export function stopsWholeRun(error: ImageError): boolean {
  return isOutOfCredit(error) || error.status === 401 || error.status === 403 || error.status === 429;
}

type RunOptions = {
  prompts: string[];
  concurrency: number;
  /** Aborted when the person cancels or closes the page. Nothing new starts after that. */
  signal: AbortSignal;
  /** Makes one image and returns it as base64. */
  generate: (prompt: string) => Promise<string>;
  /** Saves one image. Called as soon as that image is ready, never at the end of the run. */
  save: (index: number, b64: string) => Promise<void>;
  onFailure?: (index: number, prompt: string, error: ImageError) => Promise<void>;
  emit: (event: RunEvent) => void;
};

/**
 * Runs the prompts a few at a time. Each image is saved and sent the moment it is ready, so a later
 * failure or a cancel cannot lose it. Requests already sent to OpenAI are left to finish, because
 * they are billed either way; their images are still saved.
 */
export async function runPrompts(options: RunOptions): Promise<void> {
  const { prompts, concurrency, signal, generate, save, onFailure, emit } = options;
  let finished = 0;
  let failed = 0;
  let stopReason: string | null = null;

  emit({ type: "start", total: prompts.length });

  for (let start = 0; start < prompts.length; start += concurrency) {
    if (signal.aborted || stopReason) break;

    const group = prompts.slice(start, start + concurrency);
    let groupFailures = 0;
    let lastMessage = "";

    await Promise.all(
      group.map(async (prompt, offset) => {
        const index = start + offset;
        let b64: string;

        try {
          b64 = await generate(prompt);
        } catch (caught) {
          // Cancelled while waiting to retry: not a failure worth reporting.
          if (signal.aborted) return;
          const error = toImageError(caught);
          failed += 1;
          groupFailures += 1;
          lastMessage = error.message;
          if (stopsWholeRun(error)) stopReason = error.message;
          emit({ type: "failed", index, message: error.message });
          await onFailure?.(index, prompt, error).catch((logError) =>
            console.error("Could not write the failed-prompt log:", logError)
          );
          return;
        }

        let saved = true;
        try {
          await save(index, b64);
        } catch (saveError) {
          saved = false;
          console.error("Could not save a generated image:", saveError);
        }
        finished += 1;
        emit({ type: "image", index, b64_json: b64, saved });
      })
    );

    // A whole group failing means something broader is wrong, so do not work through the rest.
    if (!stopReason && groupFailures === group.length) stopReason = lastMessage;
  }

  emit({ type: "done", total: prompts.length, finished, failed, stopReason });
}
