import assert from "node:assert/strict";
import test from "node:test";
import { BEFORE_PROMPT, BEFORE_SIZE, MAX_BEFORE_B64_CHARS, parseBeforeRequest } from "../lib/beforeLook";
import { makeBeforeImage } from "../lib/beforeImage";

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 1)]);
const png64 = PNG.toString("base64");

test("the before prompt keeps the room and takes the styling away", () => {
  for (const phrase of ["same camera angle", "builder-grade", "no art", "not damaged", "No people"]) {
    assert.ok(BEFORE_PROMPT.toLowerCase().includes(phrase.toLowerCase()), phrase);
  }
});

test("a posted picture is checked by its bytes and sized by its shape", () => {
  const ok = parseBeforeRequest({ image: `data:image/png;base64,${png64}`, aspectRatio: "16:9" });
  assert.equal(ok.mime, "image/png");
  assert.equal(ok.b64, png64);
  assert.equal(ok.size, BEFORE_SIZE["16:9"]);
  assert.equal(parseBeforeRequest({ image: png64, aspectRatio: "nonsense" }).size, "1024x1024");
  assert.throws(() => parseBeforeRequest({}), /Choose an image/);
  assert.throws(() => parseBeforeRequest({ image: Buffer.from("<html>").toString("base64") }), /not a PNG/);
  assert.throws(() => parseBeforeRequest({ image: "A".repeat(MAX_BEFORE_B64_CHARS + 1) }), /too large/);
});

function fakeFetch(replies: Array<{ status: number; body: unknown }>, seen: FormData[]): typeof fetch {
  return (async (_url: unknown, init?: RequestInit) => {
    seen.push(init?.body as FormData);
    const reply = replies.shift() as { status: number; body: unknown };

    return new Response(JSON.stringify(reply.body), { status: reply.status });
  }) as typeof fetch;
}

test("the finished room goes to the edits endpoint as the room to keep, and the picture comes back", async () => {
  const seen: FormData[] = [];
  const request = parseBeforeRequest({ image: png64, aspectRatio: "4:5" });
  const result = await makeBeforeImage(request, "sk-test", fakeFetch([{ status: 200, body: { data: [{ b64_json: "QUJD" }] } }], seen));

  assert.equal(result, "QUJD");
  assert.equal(seen[0].get("model"), "gpt-image-2");
  assert.equal(seen[0].get("prompt"), BEFORE_PROMPT);
  assert.equal(seen[0].get("size"), "1024x1536");
  assert.ok(seen[0].get("image[]") instanceof Blob);
});

test("a turned-away newer model falls back to the older one; other errors are passed on", async () => {
  const seen: FormData[] = [];
  const request = parseBeforeRequest({ image: png64, aspectRatio: "1:1" });
  const result = await makeBeforeImage(
    request,
    "sk-test",
    fakeFetch(
      [
        { status: 400, body: { error: { message: "bad model" } } },
        { status: 200, body: { data: [{ b64_json: "WFla" }] } },
      ],
      seen
    )
  );

  assert.equal(result, "WFla");
  assert.deepEqual(seen.map((form) => form.get("model")), ["gpt-image-2", "gpt-image-1"]);

  await assert.rejects(
    makeBeforeImage(request, "sk-test", fakeFetch([{ status: 401, body: { error: { message: "Incorrect API key" } } }], [])),
    /Incorrect API key/
  );
  await assert.rejects(makeBeforeImage(request, undefined, fakeFetch([], [])), /OPENAI_API_KEY/);
});
