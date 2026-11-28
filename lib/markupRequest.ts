import sharp from "sharp";
import { APIError } from "openai";
import { markupPrompt, parseMarkupPins } from "@/lib/markup";
import { MAX_PHOTO_BYTES } from "@/lib/redesignLimits";

type Edit = (image: File, mask: File, prompt: string, size: string, signal: AbortSignal) => Promise<{ image?: string; model: string }>;
const MASK_LIMIT = 4 * 1024 * 1024;
const MAX_PIXELS = 16_000_000;

export async function handleMarkup(request: Request, edit: Edit): Promise<Response> {
  let form: FormData;
  try { form = await request.formData(); }
  catch { return Response.json({ error: "Could not read the marked image." }, { status: 400 }); }
  const image = form.get("image");
  const mask = form.get("mask");
  const rawPins = form.get("pins");
  if (!(image instanceof File) || image.type !== "image/png" || image.size === 0 || image.size > MAX_PHOTO_BYTES ||
      !(mask instanceof File) || mask.type !== "image/png" || mask.size === 0 || mask.size >= MASK_LIMIT ||
      typeof rawPins !== "string" || rawPins.length > 30000) {
    return Response.json({ error: "The image, mask or pin notes are invalid or too large." }, { status: 400 });
  }
  let parsed: unknown;
  try { parsed = JSON.parse(rawPins); }
  catch { return Response.json({ error: "Could not read the pin notes." }, { status: 400 }); }
  const pins = parseMarkupPins(parsed);
  if (!pins) return Response.json({ error: "Add at least one pin with a note, and check all pin notes." }, { status: 400 });

  let source: Buffer, maskBytes: Buffer, width: number, height: number, maskPixels: Buffer;
  try {
    source = Buffer.from(await image.arrayBuffer());
    maskBytes = Buffer.from(await mask.arrayBuffer());
    const sourceInfo = await sharp(source, { limitInputPixels: MAX_PIXELS }).metadata();
    const maskInfo = await sharp(maskBytes, { limitInputPixels: MAX_PIXELS }).metadata();
    if (sourceInfo.format !== "png" || maskInfo.format !== "png" || !maskInfo.hasAlpha ||
        !sourceInfo.width || !sourceInfo.height || sourceInfo.width !== maskInfo.width || sourceInfo.height !== maskInfo.height) {
      return Response.json({ error: "The mask must be a transparent PNG the same size as the redesign." }, { status: 400 });
    }
    width = sourceInfo.width;
    height = sourceInfo.height;
    maskPixels = await sharp(maskBytes).ensureAlpha().raw().toBuffer();
  } catch (error) {
    console.error("Could not read markup images:", error);
    return Response.json({ error: "Could not read the image or mask. Please mark the image again." }, { status: 400 });
  }
  if (pins.some((pin) => {
    const x = Math.min(width - 1, Math.floor(pin.x * width));
    const y = Math.min(height - 1, Math.floor(pin.y * height));
    return maskPixels[(y * width + x) * 4 + 3] !== 0;
  })) return Response.json({ error: "Paint over each pin's location before applying changes." }, { status: 400 });

  try {
    const result = await edit(image, mask, markupPrompt(pins), `${width}x${height}`, request.signal);
    if (!result.image) throw new Error("OpenAI returned no image");
    const edited = Buffer.from(result.image, "base64");
    const metadata = await sharp(edited, { limitInputPixels: MAX_PIXELS }).metadata();
    if (metadata.width !== width || metadata.height !== height) throw new Error("OpenAI returned an image with different dimensions");
    const originalPixels = await sharp(source).ensureAlpha().raw().toBuffer();
    const editedPixels = await sharp(edited).ensureAlpha().raw().toBuffer();
    for (let i = 0; i < width * height; i++) {
      if (maskPixels[i * 4 + 3] === 0) editedPixels.copy(originalPixels, i * 4, i * 4, i * 4 + 4);
    }
    const output = await sharp(originalPixels, { raw: { width, height, channels: 4 } }).png().toBuffer();
    return Response.json({ image: output.toString("base64"), model: result.model }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Markup edit failed:", error);
    let message = "Could not apply the marked changes. Your markings are still here; please try again.";
    if (error instanceof APIError && error.status === 429) message = "OpenAI rate limit or billing quota reached. Check your API usage and try again.";
    else if (error instanceof APIError && error.status === 401) message = "OpenAI rejected the API key. Check your server configuration.";
    else if (error instanceof Error && error.message === "OpenAI returned an image with different dimensions") message = "OpenAI returned a different image size, so the changes could not be applied safely. Your markings are still here.";
    return Response.json({ error: message }, { status: 502 });
  }
}
