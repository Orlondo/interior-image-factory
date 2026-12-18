import assert from "node:assert/strict";
import test from "node:test";
import { POST } from "../app/redesign/transcribe/route";
import { MAX_RECORDING_BYTES } from "../lib/transcriptionLimits";

function request(file?: File): Request {
  const form = new FormData();
  if (file) form.set("audio", file);
  return new Request("http://localhost/redesign/transcribe", { method: "POST", body: form });
}

test("sends recorded audio to OpenAI transcription and returns text", async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "test-key";
  globalThis.fetch = async (input, init) => {
    const outgoing = new Request(input, init);
    if (outgoing.url === "data:,") return originalFetch(input, init);
    assert.equal(outgoing.url, "https://api.openai.com/v1/audio/transcriptions");
    const form = await outgoing.formData();
    assert.equal(form.get("model"), "gpt-4o-mini-transcribe");
    const file = form.get("file");
    assert.ok(file instanceof File);
    assert.equal(file.name, "recording.webm");
    return Response.json({ text: "  Make the floor darker.  " });
  };
  try {
    const response = await POST(request(new File(["audio"], "recording.webm", { type: "audio/webm" })));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(await response.json(), { text: "Make the floor darker." });
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = originalKey;
  }
});

test("rejects missing, unsupported, empty and oversized recordings", async () => {
  const files = [
    undefined,
    new File(["audio"], "recording.txt", { type: "text/plain" }),
    new File([], "recording.webm", { type: "audio/webm" }),
    new File([new Uint8Array(MAX_RECORDING_BYTES + 1)], "recording.webm", { type: "audio/webm" }),
  ];
  for (const file of files) {
    const response = await POST(request(file));
    assert.equal(response.status, 400);
    assert.ok((await response.json()).error);
  }
  const response = await POST(new Request("http://localhost/redesign/transcribe", {
    method: "POST", headers: { "content-length": String(MAX_RECORDING_BYTES + 65537) }, body: "too large",
  }));
  assert.equal(response.status, 413);
});

test("reports transcription failures and silent recordings", async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "test-key";
  try {
    globalThis.fetch = async (input, init) => {
      if (new Request(input, init).url === "data:,") return originalFetch(input, init);
      return Response.json({ error: { code: "insufficient_quota", message: "quota exceeded" } }, { status: 429 });
    };
    const file = new File(["audio"], "recording.webm", { type: "audio/webm" });
    const failed = await POST(request(file));
    assert.equal(failed.status, 502);
    assert.match((await failed.json()).error, /billing or usage quota/);
    globalThis.fetch = async (input, init) => {
      if (new Request(input, init).url === "data:,") return originalFetch(input, init);
      return Response.json({ text: "   " });
    };
    const silent = await POST(request(file));
    assert.equal(silent.status, 422);
    assert.match((await silent.json()).error, /No speech/);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = originalKey;
  }
});
