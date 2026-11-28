export type MarkupPin = { id: string; x: number; y: number; note: string };
export const MAX_MARKUP_PINS = 20;
export const MAX_PIN_NOTE = 1000;

export function pinLocation(x: number, y: number): string {
  const horizontal = x < 1 / 3 ? "left" : x < 2 / 3 ? "center" : "right";
  const vertical = y < 1 / 3 ? "upper" : y < 2 / 3 ? "middle" : "lower";
  return `${vertical} ${horizontal} (${Math.round(x * 100)}% from left, ${Math.round(y * 100)}% from top)`;
}

export function markupPrompt(pins: MarkupPin[]): string {
  return `Edit only the transparent, marked areas of the supplied room image. Preserve the existing room layout, walls, windows, doors, perspective and all unmarked content. Make the requested changes photorealistic and blend them naturally with the room. Never render pins, numbers, brush marks or text in the output.

Numbered instructions, with positions measured from the top left of the image:
${pins.map((pin, index) => `${index + 1}. At ${pinLocation(pin.x, pin.y)}: ${pin.note}`).join("\n")}`;
}

export function parseMarkupPins(raw: unknown): MarkupPin[] | null {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > MAX_MARKUP_PINS) return null;
  const pins: MarkupPin[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return null;
    const { id, x, y, note } = item as Record<string, unknown>;
    if (typeof id !== "string" || id.length < 1 || id.length > 100 ||
        typeof x !== "number" || !Number.isFinite(x) || x < 0 || x > 1 ||
        typeof y !== "number" || !Number.isFinite(y) || y < 0 || y > 1 ||
        typeof note !== "string" || !note.trim() || note.length > MAX_PIN_NOTE ||
        pins.some((pin) => pin.id === id)) return null;
    pins.push({ id, x, y, note: note.trim() });
  }
  return pins;
}
