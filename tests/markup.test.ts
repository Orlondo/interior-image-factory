import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { POST } from "../app/redesign/markup/route";
import { handleMarkup } from "../lib/markupRequest";
import { markupPrompt, parseMarkupPins } from "../lib/markup";

const pins = [{ id: "p1", x: 0.1, y: 0.1, note: "add a lamp" }];

async function images() {
  const image = await sharp({ create: { width: 16, height: 16, channels: 4, background: "#112233" } }).png().toBuffer();
  const changed = await sharp({ create: { width: 16, height: 16, channels: 4, background: "#ff0000" } }).png().toBuffer();
  const raw = Buffer.alloc(16 * 16 * 4, 255);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) raw[(y * 16 + x) * 4 + 3] = 0;
  const mask = await sharp(raw, { raw: { width: 16, height: 16, channels: 4 } }).png().toBuffer();
  return { image, changed, mask };
}

function request(image: Buffer, mask: Buffer, inputPins: unknown = pins): Request {
  const form = new FormData();
  form.set("image", new File([Uint8Array.from(image)], "redesign.png", { type: "image/png" }));
  form.set("mask", new File([Uint8Array.from(mask)], "mask.png", { type: "image/png" }));
  form.set("pins", JSON.stringify(inputPins));
  return new Request("http://localhost/redesign/markup", { method: "POST", body: form });
}

test("pin instructions use numbered positions and reject invalid notes", () => {
  assert.match(markupPrompt(pins), /1\. At upper left \(10% from left, 10% from top\): add a lamp/);
  assert.equal(parseMarkupPins([{ ...pins[0], note: " " }]), null);
  assert.equal(parseMarkupPins([{ ...pins[0], x: 1.1 }]), null);
});

test("mask limits edits to marked pixels and keeps unmarked pixels identical", async () => {
  const { image, changed, mask } = await images();
  const response = await handleMarkup(request(image, mask), async (source, sentMask, prompt, size) => {
    assert.equal(source.type, "image/png");
    assert.equal(sentMask.type, "image/png");
    assert.equal(size, "16x16");
    assert.match(prompt, /upper left/);
    return { image: changed.toString("base64"), model: "test" };
  });
  assert.equal(response.status, 200);
  const result = await response.json();
  const actual = await sharp(Buffer.from(result.image, "base64")).ensureAlpha().raw().toBuffer();
  const original = await sharp(image).ensureAlpha().raw().toBuffer();
  const edit = await sharp(changed).ensureAlpha().raw().toBuffer();
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const offset = (y * 16 + x) * 4;
    assert.deepEqual(actual.subarray(offset, offset + 4), (x < 8 && y < 8 ? edit : original).subarray(offset, offset + 4));
  }
});

test("rejects pins outside paint and mismatched or invalid masks", async () => {
  const { image, mask } = await images();
  const badMask = await sharp({ create: { width: 8, height: 8, channels: 4, background: "#ffffff" } }).png().toBuffer();
  for (const input of [
    request(image, mask, [{ ...pins[0], x: 0.9, y: 0.9 }]),
    request(image, badMask),
    request(image, mask, []),
  ]) {
    const response = await handleMarkup(input, async () => assert.fail("Invalid markup must not call OpenAI"));
    assert.equal(response.status, 400);
  }
});

test("rejects unexpected output dimensions rather than altering the original", async () => {
  const { image, mask } = await images();
  const wrong = await sharp({ create: { width: 8, height: 8, channels: 4, background: "#ffffff" } }).png().toBuffer();
  const response = await handleMarkup(request(image, mask), async () => ({ image: wrong.toString("base64"), model: "test" }));
  assert.equal(response.status, 502);
  assert.match((await response.json()).error, /different image size/);
});

test("model fallback sends mask, high quality and preserves the exact image size", async () => {
  const { image, mask } = await images();
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.OPENAI_API_KEY;
  const calls: FormData[] = [];
  process.env.OPENAI_API_KEY = "test-key";
  globalThis.fetch = async (input, init) => {
    const outgoing = new Request(input, init);
    if (outgoing.url === "data:,") return originalFetch(input, init);
    calls.push(await outgoing.formData());
    if (calls.length === 1) return Response.json({ error: { code: "invalid_value", message: "The model 'gpt-image-1' does not exist." } }, { status: 400 });
    return Response.json({ data: [{ b64_json: image.toString("base64") }] });
  };
  try {
    const response = await POST(request(image, mask));
    assert.equal(response.status, 200);
    assert.equal(calls.length, 2);
    assert.equal(calls[0].get("input_fidelity"), "high");
    assert.equal(calls[1].get("model"), "gpt-image-2");
    assert.equal(calls[1].get("quality"), "high");
    assert.equal(calls[1].get("size"), "16x16");
    assert.ok(calls[1].get("mask") instanceof File);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = originalKey;
  }
});
