/** What the additional-options generator sends back, one JSON object per line. */
export type RunEvent =
  | { type: "start"; total: number }
  | { type: "image"; index: number; b64_json: string; saved: boolean }
  | { type: "failed"; index: number; message: string }
  | { type: "done"; total: number; finished: number; failed: number; stopReason: string | null };

export type DoneEvent = Extract<RunEvent, { type: "done" }>;

export type RunStatus = { tone: "info" | "success" | "warning" | "error"; message: string };

export const RUN_CONTENT_TYPE = "application/x-ndjson";

/** Reads events as they arrive. A line can be split across chunks, so partial lines are kept. */
export async function readRunEvents(
  body: ReadableStream<Uint8Array>,
  onEvent: (event: RunEvent) => void
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  // Images are large, so pieces of a line are collected and joined once.
  let pieces: string[] = [];

  const flush = () => {
    const line = pieces.join("").trim();
    pieces = [];
    if (line) onEvent(JSON.parse(line) as RunEvent);
  };

  while (true) {
    const { value, done } = await reader.read();
    const parts = (done ? decoder.decode() : decoder.decode(value, { stream: true })).split("\n");
    parts.forEach((part, position) => {
      if (position > 0) flush();
      pieces.push(part);
    });
    if (done) {
      flush();
      return;
    }
  }
}

function count(images: number): string {
  return `${images} image${images === 1 ? "" : "s"}`;
}

export function describeProgress(ready: number, total: number, failed: number): RunStatus {
  const failures = failed > 0 ? ` ${count(failed)} failed.` : "";
  return { tone: "info", message: `Generating: ${ready} of ${count(total)} ready.${failures}` };
}

export function describeDone(done: DoneEvent, firstError: string | null, unsaved: number): RunStatus {
  const reason = done.stopReason ?? firstError;
  const unsavedNote =
    unsaved > 0 ? ` ${count(unsaved)} could not be saved to the output folder, so download from this page.` : "";

  if (done.finished === done.total) {
    return { tone: unsaved > 0 ? "warning" : "success", message: `Done: ${count(done.finished)} ready.${unsavedNote}` };
  }

  const notStarted = done.total - done.finished - done.failed;
  const skipped = notStarted > 0 ? ` ${count(notStarted)} not started.` : "";
  const because = reason ? ` Reason: ${reason}` : "";

  if (done.finished === 0) {
    return { tone: "error", message: `No images were made.${skipped}${because}` };
  }
  return {
    tone: "warning",
    message: `${done.finished} of ${count(done.total)} ready. ${done.failed} failed.${skipped}${unsavedNote}${because}`,
  };
}

/** The stream ended without its last line: the person cancelled, or the connection dropped. */
export function describeInterrupted(ready: number, total: number, cancelled: boolean): RunStatus {
  const lead = cancelled ? "Cancelled. No more images will be started." : "The connection to the app was lost.";
  if (total === 0) return { tone: cancelled ? "info" : "error", message: lead };
  return {
    tone: "warning",
    message: `${lead} ${ready} of ${count(total)} ready. Any that were already in progress may still be charged, and are saved to the output folder when they finish.`,
  };
}
