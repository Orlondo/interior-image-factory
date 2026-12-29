import { NextResponse } from "next/server";
import path from "node:path";
import { readFile, writeFile } from "node:fs/promises";
import { batchFolder, buildUnknownManifest, readManifest, safeBatchId, writePendingManifest } from "@/lib/batchManifest";
import { readOriginalManifest } from "@/lib/batchHistory";
import { missingImageRequests } from "@/lib/batchRetry";
import { fetchBatchStatus, fetchFileContent, submitImageBatchJob } from "@/lib/openaiBatch";
import { isTerminalBatch } from "@/lib/batchPolling";

const OUTPUT_DIR = path.join(process.cwd(), "output");

export async function POST(request: Request) {
  try {
    const { batchId } = await request.json() as { batchId?: string };
    if (typeof batchId !== "string" || !batchId || safeBatchId(batchId) !== batchId) {
      return NextResponse.json({ error: "Invalid batch ID" }, { status: 400 });
    }
    const manifest = await readManifest(OUTPUT_DIR, batchId);
    if (!manifest || manifest.mode !== "openai-batch" || manifest.status !== "complete" ||
        manifest.imageCount >= manifest.requestedImages) {
      return NextResponse.json({ error: "Recover a partially completed batch first" }, { status: 409 });
    }
    const marker = path.join(batchFolder(OUTPUT_DIR, batchId), "retry-batch.json");
    async function existingRetry() {
      try {
        const data = JSON.parse(await readFile(marker, "utf-8")) as { batchId?: string };
        return data.batchId ? NextResponse.json({ batchId: data.batchId }) :
          NextResponse.json({ error: "A retry may already have been submitted. Check OpenAI before trying again." }, { status: 409 });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw error;
      }
    }
    const existing = await existingRetry();
    if (existing) return existing;
    const remote = await fetchBatchStatus(batchId);
    if (!isTerminalBatch(remote.status) || !remote.input_file_id) {
      return NextResponse.json({ error: "Original batch is not terminal or input is unavailable" }, { status: 409 });
    }
    if ((remote.request_counts?.completed ?? 0) > manifest.imageCount) {
      return NextResponse.json({ error: "OpenAI reports more successful requests than are saved. Recover the missing output before retrying." }, { status: 409 });
    }
    const missing = missingImageRequests(await fetchFileContent(remote.input_file_id),
      manifest.images.map((image) => image.variation), manifest.requestedImages);
    if (!missing.length) return NextResponse.json({ error: "No missing images" }, { status: 409 });
    const first = missing[0].body;
    if (!missing.every(({ body }) => body.model === first.model && body.quality === first.quality && body.size === first.size)) {
      return NextResponse.json({ error: "Mixed request parameters cannot be retried safely" }, { status: 409 });
    }
    const original = await readOriginalManifest(OUTPUT_DIR, manifest);
    // Exclusive marker prevents double submission. Retain it if the POST outcome is ambiguous.
    try {
      await writeFile(marker, JSON.stringify({ status: "submitting" }), { flag: "wx" });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") return (await existingRetry())!;
      throw error;
    }
    const batch = await submitImageBatchJob({
      prompts: missing.map(({ body }) => body.prompt),
      model: first.model, quality: first.quality, size: first.size,
      metadata: { source: "interior-image-factory", retry_of: batchId },
    });
    await writeFile(marker, JSON.stringify({ batchId: batch.id }));
    const pending = buildUnknownManifest(batch.id, missing.length);
    pending.settings = { ...manifest.settings, retryOf: batchId };
    pending.images = pending.images.map((entry, index) => {
      const variation = Number(missing[index].custom_id.slice(4)) + 1;
      const source = original.images.find((image) => image.variation === variation);
      return { ...entry, ...source, variation: index + 1, file: null };
    });
    await writePendingManifest(OUTPUT_DIR, pending);
    return NextResponse.json({ batchId: batch.id });
  } catch (error) {
    console.error("Batch retry failed", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "Retry failed" }, { status: 500 });
  }
}
