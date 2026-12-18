import { BEFORE_PROMPT, type BeforeRequest } from "./beforeLook";

const PRIMARY_MODEL = "gpt-image-2";
const FALLBACK_MODEL = "gpt-image-1";

type EditResponse = { data?: Array<{ b64_json?: string | null }> };

function failure(message: string, status: number): Error & { status: number } {
  return Object.assign(new Error(message), { status });
}

async function edit(model: string, request: BeforeRequest, apiKey: string, fetcher: typeof fetch): Promise<string> {
  // Built again for every attempt, because a form body cannot be sent twice.
  const build = () => {
    const form = new FormData();
    form.append("model", model);
    form.append("prompt", BEFORE_PROMPT);
    form.append("quality", "medium");
    form.append("size", request.size);
    form.append("image[]", new Blob([Buffer.from(request.b64, "base64")], { type: request.mime }), `room.${request.extension}`);

    return form;
  };

  for (let attempt = 0; ; attempt += 1) {
    const response = await fetcher("https://api.openai.com/v1/images/edits", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}` },
      body: build(),
    });
    const text = await response.text();

    if (response.status === 429 && attempt < 1) {
      await new Promise((resolve) => setTimeout(resolve, 8000));
      continue;
    }

    if (!response.ok) {
      let message = `OpenAI request failed with status ${response.status}`;

      try {
        message = (JSON.parse(text) as { error?: { message?: string } }).error?.message ?? message;
      } catch {
        // keep the plain message
      }

      throw failure(message, response.status);
    }

    const b64 = (JSON.parse(text) as EditResponse).data?.[0]?.b64_json;

    if (!b64) {
      throw failure("The image generator returned no picture", 502);
    }

    return b64;
  }
}

/**
 * Makes the "before" picture. The newer model first; the older one when the newer is turned away
 * (400 or 404), the same way the main generator does.
 */
export async function makeBeforeImage(
  request: BeforeRequest,
  apiKey = process.env.OPENAI_API_KEY,
  fetcher: typeof fetch = fetch
): Promise<string> {
  if (!apiKey) {
    throw failure("OPENAI_API_KEY is not set", 500);
  }

  try {
    return await edit(PRIMARY_MODEL, request, apiKey, fetcher);
  } catch (error) {
    const status = (error as { status?: number }).status;

    if (status !== 400 && status !== 404) {
      throw error;
    }

    return edit(FALLBACK_MODEL, request, apiKey, fetcher);
  }
}
