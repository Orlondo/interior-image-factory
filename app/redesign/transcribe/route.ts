import OpenAI, { APIConnectionError, APIError } from "openai";
import { AUDIO_EXTENSIONS, MAX_RECORDING_BYTES } from "@/lib/transcriptionLimits";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(request: Request) {
  const length = request.headers.get("content-length");
  if (length && Number(length) > MAX_RECORDING_BYTES + 64 * 1024) {
    return Response.json({ error: "The recording is too large. Please record a shorter message." }, { status: 413 });
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return Response.json({ error: "Could not read the recording. Please try again." }, { status: 400 });
  }
  const audio = form.get("audio");
  if (!(audio instanceof File) || !(audio.type.split(";")[0] in AUDIO_EXTENSIONS)) {
    return Response.json({ error: "This recording format is not supported. Try a different browser." }, { status: 400 });
  }
  if (audio.size === 0 || audio.size > MAX_RECORDING_BYTES) {
    return Response.json({ error: "The recording is empty or too large. Please record a shorter message." }, { status: 400 });
  }
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return Response.json({ error: "OPENAI_API_KEY is missing from the server configuration." }, { status: 500 });

  try {
    const client = new OpenAI({ apiKey });
    const result = await client.audio.transcriptions.create({ file: audio, model: "gpt-4o-mini-transcribe" }, { signal: request.signal });
    const text = result.text.trim();
    if (!text) return Response.json({ error: "No speech was detected. Please try recording again." }, { status: 422 });
    return Response.json({ text }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Speech transcription failed:", error);
    let message = "Could not transcribe the recording. Please try again or check the server logs.";
    if (error instanceof APIConnectionError) message = "Could not connect to OpenAI. Check your internet connection and try again.";
    else if (error instanceof APIError) {
      if (error.status === 401) message = "OpenAI rejected the API key. Check OPENAI_API_KEY in .env.local.";
      else if (error.status === 403) message = "This OpenAI account cannot use the speech-to-text model. Check your API project access.";
      else if (error.status === 429 && (error.code === "insufficient_quota" || /billing|quota/i.test(error.message))) message = "OpenAI billing or usage quota has been reached. Check your API billing and usage limits.";
      else if (error.status === 429) message = "OpenAI is receiving too many requests. Please wait and try again.";
      else if (error.status === 400) message = "OpenAI could not process the recording. Try again or use a different browser.";
      else if (error.status >= 500) message = "OpenAI's speech service is temporarily unavailable. Please try again later.";
    }
    return Response.json({ error: message }, { status: 502 });
  }
}
