/**
 * "Before" images: from a finished, styled room, a plainer version of the same room, the way a standard
 * builder would hand it over. The finished picture is sent to the image generator as the room to keep.
 */
import type { AspectRatioOption } from "./setup";
import { sniffImage } from "./productPhoto";

/** The biggest picture accepted (as base64 text). Generated pictures are a few MB. */
export const MAX_BEFORE_B64_CHARS = 14_000_000;

export const BEFORE_PROMPT = [
  "This is a photo of a finished, professionally styled room. Make the \"before\" picture of this same room.",
  "Keep exactly the same camera angle, framing, room shape, wall and ceiling positions, windows, doors and proportions.",
  "Take the design away: no art, no rugs, no throw pillows, no plants, no decor or styling. Show the room empty, or with only a few plain, inexpensive basics.",
  "Use standard builder-grade finishes: flat white or beige painted walls, basic beige carpet or plain laminate flooring, hollow white doors with simple trim, a plain white ceiling and a basic flush-mount ceiling light.",
  "A kitchen has stock builder-grade cabinets, a laminate counter and basic fixtures; a bathroom has a plain white tub, a basic vanity and a plain mirror.",
  "Ordinary, flat daylight with no warm accent lighting. It must look like a typical, unremarkable spec home: simply unstyled, not damaged, dirty, abandoned or under construction.",
  "Photorealistic. No people, no text, no logos.",
].join(" ");

/** The size to ask for, by the shape the finished picture was made in. */
export const BEFORE_SIZE: Record<AspectRatioOption, "1024x1024" | "1536x1024" | "1024x1536"> = {
  "1:1": "1024x1024",
  "4:5": "1024x1536",
  "9:16": "1024x1536",
  "16:9": "1536x1024",
};

export type BeforeRequest = {
  b64: string;
  mime: "image/png" | "image/jpeg" | "image/webp";
  extension: "png" | "jpg" | "webp";
  size: (typeof BEFORE_SIZE)[AspectRatioOption];
};

/** Reads what the app posts ({ image: base64, aspectRatio }). Throws a plain message when it cannot be used. */
export function parseBeforeRequest(body: unknown): BeforeRequest {
  const source = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
  // A data address is accepted too, so a picture can be sent as it is shown on the page.
  const image = typeof source.image === "string" ? source.image.replace(/^data:[^;]+;base64,/, "").trim() : "";

  if (!image) {
    throw new Error("Choose an image first");
  }

  if (image.length > MAX_BEFORE_B64_CHARS) {
    throw new Error("That image is too large");
  }

  const bytes = Buffer.from(image, "base64");
  const kind = sniffImage(bytes);

  if (!kind) {
    throw new Error("That is not a PNG, JPEG or WebP picture");
  }

  const ratio = source.aspectRatio as AspectRatioOption;

  return { b64: image, ...kind, size: BEFORE_SIZE[ratio] ?? BEFORE_SIZE["1:1"] };
}
