import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { BatchRequestError, isTerminalBatch, retryBatchRequest, RETRY_DELAYS } from "../lib/batchPolling";
import { buildUnknownManifest, writePendingManifest, writeCompletedBatch } from "../lib/batchManifest";
import { listBatchHistory, readSavedBatchImages } from "../lib/batchHistory";

const signal = new AbortController().signal;
const noWait = async () => {};

test("a temporary 500 retries the same status request, then succeeds", async () => {
  let count = 0;
  const delays: number[] = [];
  const result = await retryBatchRequest(async () => {
    if (++count < 3) throw new BatchRequestError("fetch failed", 500);
    return "completed";
  }, signal, (_, delay) => delays.push(delay), noWait);
  assert.equal(result, "completed");
  assert.deepEqual(delays, [5000, 10000]);
});

test("persistent failure stops after the defined retry budget", async () => {
  let count = 0;
  await assert.rejects(retryBatchRequest(async () => {
    count++;
    throw new TypeError("fetch failed");
  }, signal, () => {}, noWait));
  assert.equal(count, RETRY_DELAYS.length + 1);
});

test("permanent HTTP errors are not retried", async () => {
  let count = 0;
  await assert.rejects(retryBatchRequest(async () => {
    count++;
    throw new BatchRequestError("unauthorized", 401);
  }, signal, () => {}, noWait));
  assert.equal(count, 1);
});

test("cancellation interrupts retry without sending another request", async () => {
  const controller = new AbortController();
  let count = 0;
  await assert.rejects(retryBatchRequest(async () => {
    count++;
    throw new TypeError("fetch failed");
  }, controller.signal, () => controller.abort()));
  assert.equal(count, 1);
});

test("only terminal statuses permit retrieving output", () => {
  for (const status of ["completed", "failed", "expired", "cancelled"]) assert.ok(isTerminalBatch(status));
  for (const status of ["validating", "in_progress", "finalizing", "cancelling"]) assert.ok(!isTerminalBatch(status));
});

test("history recovers a pending 100-image batch and reads partial saved images offline", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "iif-recovery-"));
  try {
    const manifest = buildUnknownManifest("batch_test", 100);
    await writePendingManifest(dir, manifest);
    const pending = await listBatchHistory(dir);
    assert.equal(pending[0].requestedImages, 100);
    assert.equal(pending[0].status, "pending");
    const encoded = Buffer.from("image").toString("base64");
    const saved = await writeCompletedBatch(dir, manifest, [{ index: 2, b64: encoded }]);
    const history = await listBatchHistory(dir);
    assert.equal(history[0].imageCount, 1);
    assert.equal(history[0].requestedImages, 100);
    assert.deepEqual(await readSavedBatchImages(dir, saved), [{ data: [{ b64_json: encoded }] }]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

import { missingImageRequests } from "../lib/batchRetry";
test("retry preserves original settings and sends only missing positions", () => {
  const lines = Array.from({ length: 3 }, (_, index) => JSON.stringify({
    custom_id: `img-${index}`, method: "POST", url: "/v1/images/generations",
    body: { model: "gpt-image-2", prompt: `original ${index}`, size: "1024x1024", quality: "medium" },
  })).join("\n");
  assert.deepEqual(missingImageRequests(lines, [1, 3], 3).map((line) => line.body.prompt), ["original 1"]);
  assert.throws(() => missingImageRequests(lines, [], 100));
});
