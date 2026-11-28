import OpenAI, { APIError } from "openai";
import { handleMarkup } from "@/lib/markupRequest";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function POST(request: Request) {
  return handleMarkup(request, async (image, mask, prompt, size, signal) => {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) throw new Error("OPENAI_API_KEY is not set");
    const client = new OpenAI({ apiKey });
    try {
      const response = await client.images.edit({
        model: "gpt-image-1", image, mask, prompt, n: 1, size, quality: "high",
        input_fidelity: "high", output_format: "png",
      }, { signal });
      return { image: response.data?.[0]?.b64_json, model: "gpt-image-1" };
    } catch (error) {
      if (!(error instanceof APIError) || error.status !== 400 || error.code !== "invalid_value" ||
          !/model ['"]gpt-image-1['"] does not exist/i.test(error.message)) throw error;
      console.warn("gpt-image-1 is unavailable for masked edits; retrying with gpt-image-2.");
      const response = await client.images.edit({
        model: "gpt-image-2", image, mask, prompt, n: 1, size, quality: "high", output_format: "png",
      }, { signal });
      return { image: response.data?.[0]?.b64_json, model: "gpt-image-2" };
    }
  });
}
