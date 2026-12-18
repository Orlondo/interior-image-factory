import assert from "node:assert/strict";
import test from "node:test";
import { POST } from "../app/redesign/route";
import { MAX_NOTES_LENGTH, MAX_PHOTO_BYTES, MAX_STYLE_LENGTH } from "../lib/redesignLimits";
import { buildRedesignPrompt } from "../lib/redesignPrompt";
import { handleRedesign } from "../lib/redesignRequest";
import { STYLE_DIRECTIONS } from "../lib/promptBuilder/styleDirections";
import { defaultRedesignOptions, FINISHES } from "../lib/redesignOptions";
import { parseRedesignPresets } from "../lib/redesignPresets";
import { APIError } from "openai";

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);

function request(image: File, style = "Japandi", notes = ""): Request {
  const form = new FormData();
  form.set("image", image);
  form.set("style", style);
  form.set("notes", notes);
  return new Request("http://localhost/redesign", { method: "POST", body: form });
}

function photo(bytes: Uint8Array, type = "image/png"): File {
  return new File([Uint8Array.from(bytes)], type === "image/png" ? "room.png" : "room.jpg", { type });
}

test("redesign prompt shares style direction and prioritizes the original structure", () => {
  const prompt = buildRedesignPrompt("Japandi", "Use blue cushions");
  assert.ok(prompt.includes(STYLE_DIRECTIONS.japandi));
  assert.match(prompt, /exact existing room layout/);
  assert.match(prompt, /windows and doors in exactly the same locations/);
  assert.match(prompt, /original camera position, angle, perspective, framing/);
  assert.match(prompt, /take priority over style, inspiration and any additional notes/);
  assert.match(prompt, /Use blue cushions/);
  assert.match(buildRedesignPrompt("Custom style", ""), /Strongly adhere to the selected style/);
  assert.match(buildRedesignPrompt("Liminal Spaces", ""), /Flat, even artificial lighting/);
});

test("accepts valid PNG and JPEG and forwards trimmed inputs", async () => {
  for (const image of [photo(png), photo(jpeg, "image/jpeg")]) {
    let called = false;
    const response = await handleRedesign(request(image, " Japandi ", " blue cushions "), async (files, prompt) => {
      called = true;
      assert.equal(files.length, 1);
      assert.equal(files[0].type, image.type);
      assert.match(prompt, /in the Japandi style/);
      assert.match(prompt, /blue cushions/);
      return { image: "encoded", model: "gpt-image-1" };
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { image: "encoded", model: "gpt-image-1" });
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.ok(called);
  }
});

test("rejects malformed, unsupported, oversized, and missing inputs before calling OpenAI", async () => {
  const requests = [
    request(photo(new Uint8Array([1, 2, 3]))),
    request(photo(png, "image/jpeg")),
    request(photo(png, "image/webp")),
    request(photo(new Uint8Array())),
    request(photo(new Uint8Array(MAX_PHOTO_BYTES + 1))),
    request(photo(png), "  "),
    request(photo(png), "x".repeat(MAX_STYLE_LENGTH + 1)),
    request(photo(png), "modern", "x".repeat(MAX_NOTES_LENGTH + 1)),
    new Request("http://localhost/redesign", { method: "POST", body: "not multipart" }),
  ];
  for (const invalid of requests) {
    const response = await handleRedesign(invalid, async () => {
      assert.fail("Invalid requests must not call OpenAI");
    });
    assert.equal(response.status, 400);
    assert.ok((await response.json()).error);
  }
});

test("route sends the uploaded image and prompt to gpt-image-1 edits", async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "test-key";
  globalThis.fetch = async (input, init) => {
    const outgoing = new Request(input, init);
    if (outgoing.url === "data:,") return originalFetch(input, init);
    assert.equal(outgoing.url, "https://api.openai.com/v1/images/edits");
    const body = await outgoing.formData();
    assert.equal(body.get("model"), "gpt-image-1");
    assert.equal(body.get("n"), "1");
    assert.equal(body.get("input_fidelity"), "high");
    assert.equal(body.get("output_format"), "png");
    assert.ok(body.get("image[]") instanceof File);
    assert.match(String(body.get("prompt")), /original camera position/);
    return Response.json({ created: 1, data: [{ b64_json: "encoded" }] });
  };
  try {
    const response = await POST(request(photo(png)));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { image: "encoded", model: "gpt-image-1" });
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = originalKey;
  }
});

test("finish selections, keep rules and inspiration are included without conflicting directives", async () => {
  const options = defaultRedesignOptions();
  options.roomType = "Kitchen";
  options.finishes.cabinets = { choice: "Shaker cabinets", custom: "painted blue", keep: false };
  for (const { key } of FINISHES) {
    if (key !== "cabinets") options.finishes[key] = { choice: "", custom: "ignored", keep: true };
  }
  const form = await request(photo(png)).formData();
  form.set("inspiration", photo(jpeg, "image/jpeg"));
  form.set("options", JSON.stringify(options));
  const response = await handleRedesign(new Request("http://localhost/redesign", { method: "POST", body: form }), async (images, prompt) => {
    assert.equal(images.length, 2);
    assert.equal(images[1].type, "image/jpeg");
    assert.match(prompt, /FIRST image/);
    assert.match(prompt, /SECOND image is an inspiration/);
    assert.match(prompt, /Kitchen/);
    assert.match(prompt, /Cabinets: Shaker cabinets; painted blue/);
    for (const { key, label } of FINISHES) {
      if (key !== "cabinets") assert.ok(prompt.includes(`${label}: KEEP AS IS`));
    }
    assert.doesNotMatch(prompt, /ignored/);
    return { image: "encoded", model: "gpt-image-1" };
  });
  assert.equal(response.status, 200);
});

test("tweaks edit the latest redesign with original as structural reference", async () => {
  const form = new FormData();
  form.set("mode", "tweak");
  form.set("image", photo(png));
  form.set("original", photo(jpeg, "image/jpeg"));
  form.set("tweak", "make the floor darker");
  const response = await handleRedesign(new Request("http://localhost/redesign", { method: "POST", body: form }), async (images, prompt) => {
    assert.equal(images.length, 2);
    assert.equal(images[0].type, "image/png");
    assert.equal(images[1].type, "image/jpeg");
    assert.match(prompt, /make the floor darker/);
    assert.match(prompt, /all other visible finishes/);
    assert.match(prompt, /SECOND image is the original room/);
    return { image: "tweaked", model: "gpt-image-1" };
  });
  assert.deepEqual(await response.json(), { image: "tweaked", model: "gpt-image-1" });
});

test("invalid inspiration, options, or tweak are rejected before editing", async () => {
  const forms: FormData[] = [];
  const badInspiration = await request(photo(png)).formData();
  badInspiration.set("inspiration", photo(png, "image/jpeg"));
  forms.push(badInspiration);
  const badOptions = await request(photo(png)).formData();
  badOptions.set("options", "{}");
  forms.push(badOptions);
  const badTweak = new FormData();
  badTweak.set("mode", "tweak");
  badTweak.set("image", photo(png));
  badTweak.set("tweak", "change the floor");
  forms.push(badTweak);
  const emptyTweak = new FormData();
  emptyTweak.set("mode", "tweak");
  emptyTweak.set("image", photo(png));
  emptyTweak.set("original", photo(png));
  emptyTweak.set("tweak", " ");
  forms.push(emptyTweak);
  for (const form of forms) {
    const response = await handleRedesign(new Request("http://localhost/redesign", { method: "POST", body: form }), async () => assert.fail("Invalid request reached OpenAI"));
    assert.equal(response.status, 400);
  }
});

test("presets round-trip all choices and reject malformed stored data", () => {
  const options = defaultRedesignOptions();
  options.finishes.flooring = { choice: "Hardwood", custom: "dark walnut", keep: true };
  const preset = { id: "1", name: "Client favourite", style: "modern", notes: "warm light", options };
  assert.deepEqual(parseRedesignPresets(JSON.stringify([preset])), [preset]);
  assert.deepEqual(parseRedesignPresets("{"), []);
  assert.deepEqual(parseRedesignPresets(JSON.stringify([{ ...preset, options: {} }])), []);
});

test("SDK forwards the inspiration image after the room image and asks for one result", async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "test-key";
  globalThis.fetch = async (input, init) => {
    const outgoing = new Request(input, init);
    if (outgoing.url === "data:,") return originalFetch(input, init);
    const body = await outgoing.formData();
    const images = body.getAll("image[]");
    assert.equal(images.length, 2);
    assert.ok(images[0] instanceof File);
    assert.ok(images[1] instanceof File);
    assert.equal(images[0].type, "image/png");
    assert.equal(images[1].type, "image/jpeg");
    assert.equal(body.get("n"), "1");
    assert.match(String(body.get("prompt")), /SECOND image is an inspiration/);
    return Response.json({ created: 1, data: [{ b64_json: "encoded" }] });
  };
  try {
    const form = await request(photo(png)).formData();
    form.set("inspiration", photo(jpeg, "image/jpeg"));
    const response = await POST(new Request("http://localhost/redesign", { method: "POST", body: form }));
    assert.equal(response.status, 200);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = originalKey;
  }
});

test("retries only the unavailable model error with gpt-image-2 and preserves both images", async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "test-key";
  const calls: FormData[] = [];
  globalThis.fetch = async (input, init) => {
    const outgoing = new Request(input, init);
    if (outgoing.url === "data:,") return originalFetch(input, init);
    calls.push(await outgoing.formData());
    if (calls.length === 1) {
      return Response.json({ error: { message: "The model 'gpt-image-1' does not exist.", code: "invalid_value", type: "invalid_request_error" } }, { status: 400 });
    }
    return Response.json({ created: 1, data: [{ b64_json: "fallback-image" }] });
  };
  try {
    const form = await request(photo(png)).formData();
    form.set("inspiration", photo(jpeg, "image/jpeg"));
    const response = await POST(new Request("http://localhost/redesign", { method: "POST", body: form }));
    assert.deepEqual(await response.json(), { image: "fallback-image", model: "gpt-image-2" });
    assert.equal(calls.length, 2);
    assert.equal(calls[0].get("model"), "gpt-image-1");
    assert.equal(calls[0].get("input_fidelity"), "high");
    assert.equal(calls[1].get("model"), "gpt-image-2");
    assert.equal(calls[1].get("input_fidelity"), null);
    assert.equal(calls[1].get("n"), "1");
    assert.equal(calls[1].getAll("image[]").length, 2);
    assert.equal(calls[1].get("prompt"), calls[0].get("prompt"));
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = originalKey;
  }
});

test("does not switch models for invalid images and reports a useful error", async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "test-key";
  let calls = 0;
  globalThis.fetch = async (input, init) => {
    if (new Request(input, init).url === "data:,") return originalFetch(input, init);
    calls++;
    return Response.json({ error: { message: "Invalid image data.", code: "invalid_image_file", type: "invalid_request_error" } }, { status: 400 });
  };
  try {
    const response = await POST(request(photo(png)));
    assert.equal(response.status, 502);
    assert.match((await response.json()).error, /could not read one of the photos/);
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = originalKey;
  }
});

test("reports quota and authentication problems without exposing raw errors", async () => {
  for (const [status, code, message, expected] of [
    [429, "insufficient_quota", "quota exceeded", /billing or usage quota/],
    [401, "invalid_api_key", "private detail", /rejected the API key/],
  ] as const) {
    const response = await handleRedesign(request(photo(png)), async () => {
      throw new APIError(status, { code, message }, message, new Headers());
    });
    assert.match((await response.json()).error, expected);
  }
});
