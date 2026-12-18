import { buildRedesignPrompt, buildTweakPrompt } from "@/lib/redesignPrompt";
import { MAX_NOTES_LENGTH, MAX_PHOTO_BYTES, MAX_STYLE_LENGTH } from "@/lib/redesignLimits";
import { defaultRedesignOptions, parseRedesignOptions } from "@/lib/redesignOptions";
import { APIConnectionError, APIError } from "openai";

type EditImage = (images: File[], prompt: string, signal: AbortSignal) => Promise<{ image: string | undefined; model: string }>;

function redesignError(error: unknown): { message: string; status: number } {
  if (error instanceof APIConnectionError) return { message: "Could not connect to OpenAI. Check your internet connection and try again.", status: 502 };
  if (error instanceof APIError) {
    if (error.status === 401) return { message: "OpenAI rejected the API key. Check OPENAI_API_KEY in .env.local.", status: 502 };
    if (error.status === 403) return { message: "This OpenAI account does not have permission to use the image editing model. Check your API project access.", status: 502 };
    if (error.status === 429 && (error.code === "insufficient_quota" || /billing|quota/i.test(error.message))) {
      return { message: "OpenAI billing or usage quota has been reached. Check your API billing and usage limits.", status: 502 };
    }
    if (error.status === 429) return { message: "OpenAI is receiving too many requests. Please wait a moment and try again.", status: 502 };
    if (error.status === 400 && /model.*does not exist/i.test(error.message)) {
      return { message: "The image editing model is unavailable for this OpenAI account. Check your API project model access.", status: 502 };
    }
    if (error.status === 400 && /image/i.test(error.code ?? "")) {
      return { message: "OpenAI could not read one of the photos. Try saving it again as a JPG or PNG and re-uploading it.", status: 502 };
    }
    if (error.status >= 500) return { message: "OpenAI's image service is temporarily unavailable. Please try again later.", status: 502 };
  }
  if (error instanceof Error && error.message === "OPENAI_API_KEY is not set") {
    return { message: "OPENAI_API_KEY is missing from the server configuration.", status: 500 };
  }
  return { message: "Redesign failed. Please try again or check the server logs.", status: 502 };
}

function isSupportedImage(bytes: Uint8Array, type: string): boolean {
  if (type === "image/jpeg") {
    return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  return type === "image/png" && signature.every((byte, index) => bytes[index] === byte);
}

async function validatePhoto(value: FormDataEntryValue | null, label: string): Promise<string | null> {
  if (!(value instanceof File) || !["image/jpeg", "image/png"].includes(value.type)) return `${label} must be a JPG or PNG photo.`;
  if (value.size === 0 || value.size > MAX_PHOTO_BYTES) return `${label} must be between 1 byte and 10 MB.`;
  if (!isSupportedImage(new Uint8Array(await value.slice(0, 8).arrayBuffer()), value.type)) return `${label} is not a valid JPG or PNG file.`;
  return null;
}

export async function handleRedesign(request: Request, editImage: EditImage): Promise<Response> {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return Response.json({ error: "Could not read the upload. Please try again." }, { status: 400 });
  }

  const image = form.get("image");
  const inspiration = form.get("inspiration");
  const original = form.get("original");
  const mode = form.get("mode") ?? "redesign";
  const rawStyle = form.get("style");
  const rawNotes = form.get("notes");
  if (mode !== "redesign" && mode !== "tweak") return Response.json({ error: "Invalid edit mode." }, { status: 400 });
  const imageError = await validatePhoto(image, mode === "tweak" ? "Redesign" : "Room photo");
  if (imageError || !(image instanceof File)) return Response.json({ error: imageError }, { status: 400 });
  const reference = mode === "tweak" ? original : inspiration;
  if (reference !== null || mode === "tweak") {
    const referenceError = await validatePhoto(reference, mode === "tweak" ? "Original photo" : "Inspiration photo");
    if (referenceError) return Response.json({ error: referenceError }, { status: 400 });
  }

  let prompt: string;
  if (mode === "tweak") {
    const tweak = form.get("tweak");
    if (typeof tweak !== "string" || !tweak.trim() || tweak.trim().length > MAX_NOTES_LENGTH) {
      return Response.json({ error: `Enter a tweak of up to ${MAX_NOTES_LENGTH} characters.` }, { status: 400 });
    }
    prompt = buildTweakPrompt(tweak.trim());
  } else {
    if (typeof rawStyle !== "string" || !rawStyle.trim() || rawStyle.trim().length > MAX_STYLE_LENGTH) {
      return Response.json({ error: `Enter a style of up to ${MAX_STYLE_LENGTH} characters.` }, { status: 400 });
    }
    if (rawNotes !== null && (typeof rawNotes !== "string" || rawNotes.trim().length > MAX_NOTES_LENGTH)) {
      return Response.json({ error: `Notes must be ${MAX_NOTES_LENGTH} characters or fewer.` }, { status: 400 });
    }
    const rawOptions = form.get("options");
    let options = defaultRedesignOptions();
    if (rawOptions !== null) {
      if (typeof rawOptions !== "string" || rawOptions.length > 120000) return Response.json({ error: "Invalid finish choices." }, { status: 400 });
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawOptions);
      } catch {
        return Response.json({ error: "Invalid finish choices." }, { status: 400 });
      }
      const validated = parseRedesignOptions(parsed);
      if (!validated) return Response.json({ error: "Invalid finish choices." }, { status: 400 });
      options = validated;
    }
    prompt = buildRedesignPrompt(rawStyle.trim(), rawNotes?.trim() ?? "", options, inspiration instanceof File);
  }

  try {
    const images = reference instanceof File ? [image, reference] : [image];
    const result = await editImage(images, prompt, request.signal);
    if (!result.image) {
      throw new Error("OpenAI returned no redesign image");
    }
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Photo redesign failed:", error);
    const failure = redesignError(error);
    return Response.json({ error: failure.message }, { status: failure.status });
  }
}
