import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { batchFolder, readManifest, type BatchManifest } from "./batchManifest";

export type BatchSummary = Pick<BatchManifest, "id" | "createdAt" | "status" | "requestedImages" | "imageCount" | "settings">;

export async function listBatchHistory(outputDir: string): Promise<BatchSummary[]> {
  let folders;
  try {
    folders = await readdir(path.join(outputDir, "batches"), { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
  const manifests = await Promise.all(folders.filter((folder) => folder.isDirectory())
    .map((folder) => readManifest(outputDir, folder.name)));
  return manifests.flatMap((manifest) => {
    if (!manifest || manifest.mode !== "openai-batch") return [];
    const { id, createdAt, status, requestedImages, imageCount, settings } = manifest;
    return [{ id, createdAt, status, requestedImages, imageCount, settings }];
  }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function readSavedBatchImages(outputDir: string, manifest: BatchManifest) {
  return Promise.all(manifest.images.filter((image) => image.file).map(async (image) => {
    if (!/^\d+\.png$/.test(image.file!)) throw new Error("Invalid saved image path");
    const data = await readFile(path.join(batchFolder(outputDir, manifest.id), image.file!));
    return { data: [{ b64_json: data.toString("base64") }] };
  }));
}

export async function preserveOriginalManifest(outputDir: string, manifest: BatchManifest) {
  if (manifest.status !== "pending") return;
  const file = path.join(batchFolder(outputDir, manifest.id), "original-batch.json");
  try {
    await writeFile(file, JSON.stringify(manifest), { flag: "wx" });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
}

export async function readOriginalManifest(outputDir: string, manifest: BatchManifest): Promise<BatchManifest> {
  try {
    return JSON.parse(await readFile(path.join(batchFolder(outputDir, manifest.id), "original-batch.json"), "utf-8"));
  } catch {
    return manifest;
  }
}
