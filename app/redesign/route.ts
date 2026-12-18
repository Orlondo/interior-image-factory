import OpenAI, { APIError } from "openai";
import { handleRedesign } from "@/lib/redesignRequest";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function POST(request: Request) {
  return handleRedesign(request, async (images, prompt, signal) => {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) {
      throw new Error("OPENAI_API_KEY is not set");
    }
    const client = new OpenAI({ apiKey });
    try {
      const result = await client.images.edit({
        model: "gpt-image-1",
        image: images,
        prompt,
        n: 1,
        input_fidelity: "high",
        size: "auto",
        output_format: "png",
      }, { signal });
      return { image: result.data?.[0]?.b64_json, model: "gpt-image-1" };
    } catch (error) {
      if (!(error instanceof APIError) || error.status !== 400 || error.code !== "invalid_value" ||
          !/model ['"]gpt-image-1['"] does not exist/i.test(error.message)) {
        throw error;
      }
      console.warn("gpt-image-1 is unavailable for image edits; retrying with gpt-image-2.");
      const result = await client.images.edit({
        model: "gpt-image-2",
        image: images,
        prompt,
        n: 1,
        size: "auto",
        output_format: "png",
      }, { signal });
      return { image: result.data?.[0]?.b64_json, model: "gpt-image-2" };
    }
  });
}
