import assert from "node:assert/strict";
import test from "node:test";
import { canRetryRateLimit, runPrompts, type ImageError } from "../lib/additionalOptions/imageRun";
import { describeDone, describeInterrupted, readRunEvents, type DoneEvent, type RunEvent } from "../lib/additionalOptions/runEvents";

function failure(message: string, status?: number, code?: string): ImageError {
  return Object.assign(new Error(message), { status, code });
}

async function run(count: number, generate: (prompt: string) => Promise<string>, controller = new AbortController(), save?: () => Promise<void>) {
  const events: RunEvent[] = [];
  const saved: number[] = [];
  const started: string[] = [];
  await runPrompts({
    prompts: Array.from({ length: count }, (_, index) => `p${index}`),
    concurrency: 4,
    signal: controller.signal,
    generate: (prompt) => { started.push(prompt); return generate(prompt); },
    save: save ?? (async (index) => { saved.push(index); }),
    emit: (event) => events.push(event),
  });
  return { events, saved, started, done: events.at(-1) as DoneEvent };
}

test("one failed image does not lose the others or stop the run", async () => {
  const { saved, done } = await run(12, async (prompt) => {
    if (prompt === "p9") throw failure("Rejected by the safety system", 400);
    return "aW1n";
  });
  assert.equal(saved.length, 11);
  assert.deepEqual([done.finished, done.failed, done.stopReason], [11, 1, null]);
});

test("running out of credit keeps finished images and starts nothing else", async () => {
  const { saved, started, done } = await run(24, async (prompt) => {
    if (Number(prompt.slice(1)) >= 8) throw failure("You exceeded your current quota", 429, "insufficient_quota");
    return "aW1n";
  });
  assert.equal(saved.length, 8);
  assert.equal(started.length, 12);
  assert.equal(done.stopReason, "You exceeded your current quota");
});

test("a whole group failing stops the run", async () => {
  const { started } = await run(12, async () => { throw failure("Server error", 500); });
  assert.equal(started.length, 4);
});

test("cancel starts nothing new, and still saves what was in progress", async () => {
  const controller = new AbortController();
  const { saved, started } = await run(12, async (prompt) => {
    if (prompt === "p0") controller.abort();
    await new Promise((resolve) => setTimeout(resolve, 5));
    return "aW1n";
  }, controller);
  assert.equal(started.length, 4);
  assert.equal(saved.length, 4);
});

test("an image that cannot be saved is still sent, and the message says so", async () => {
  const { events, done } = await run(1, async () => "aW1n", undefined, async () => { throw new Error("disk full"); });
  const image = events.find((event) => event.type === "image");
  assert.equal(image?.type === "image" && image.saved, false);
  assert.match(describeDone(done, null, 1).message, /could not be saved/);
});

test("only real rate limits are retried, not an empty balance", () => {
  assert.equal(canRetryRateLimit(failure("Rate limit reached, try again in 12s", 429, "rate_limit_exceeded")), true);
  assert.equal(canRetryRateLimit(failure("You exceeded your current quota", 429, "insufficient_quota")), false);
});

test("events survive being split anywhere, including inside a character", async () => {
  const events: RunEvent[] = [
    { type: "start", total: 1 },
    { type: "failed", index: 0, message: "Café — rejected" },
  ];
  const bytes = new TextEncoder().encode(events.map((event) => JSON.stringify(event)).join("\n"));
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const byte of bytes) controller.enqueue(new Uint8Array([byte]));
      controller.close();
    },
  });
  const seen: RunEvent[] = [];
  await readRunEvents(body, (event) => seen.push(event));
  assert.deepEqual(seen, events);
});

test("messages give the reason and the counts", () => {
  const none = describeDone({ type: "done", total: 12, finished: 0, failed: 4, stopReason: "No credit" }, null, 0);
  assert.equal(none.tone, "error");
  assert.match(none.message, /8 images not started.*Reason: No credit/);
  const some = describeDone({ type: "done", total: 4, finished: 3, failed: 1, stopReason: null }, "Rejected", 0);
  assert.equal(some.tone, "warning");
  assert.match(some.message, /3 of 4 images ready.*Reason: Rejected/);
  assert.match(describeInterrupted(5, 12, true).message, /^Cancelled.*5 of 12 images ready/);
});
