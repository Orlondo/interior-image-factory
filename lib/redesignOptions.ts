import { MAX_NOTES_LENGTH, MAX_STYLE_LENGTH } from "@/lib/redesignLimits";

export const FINISHES = [
  { key: "cabinets", label: "Cabinets", choices: ["Painted cabinets", "Natural wood cabinets", "Modern flat-panel cabinets", "Shaker cabinets"] },
  { key: "flooring", label: "Flooring", choices: ["Tile", "Hardwood", "Carpet", "Vinyl"] },
  { key: "walls", label: "Wall colour", choices: ["Warm white", "Soft gray", "Beige", "Sage green", "Deep blue"] },
  { key: "countertops", label: "Countertops", choices: ["Quartz", "Marble", "Granite", "Wood", "Concrete"] },
  { key: "backsplash", label: "Backsplash", choices: ["Subway tile", "Stone slab", "Mosaic tile", "Zellige tile"] },
  { key: "lighting", label: "Lighting", choices: ["Pendant lights", "Recessed lighting", "Chandelier", "Wall sconces"] },
  { key: "furniture", label: "Furniture", choices: ["Modern", "Traditional", "Minimalist", "Vintage"] },
  { key: "decor", label: "Decor", choices: ["Minimal", "Layered", "Art-focused", "Natural textures"] },
] as const;

export type FinishKey = typeof FINISHES[number]["key"];
export type FinishChoice = { choice: string; custom: string; keep: boolean };
export type RedesignOptions = {
  roomType: string;
  finishes: Record<FinishKey, FinishChoice>;
};

export function defaultRedesignOptions(): RedesignOptions {
  return {
    roomType: "",
    finishes: Object.fromEntries(FINISHES.map(({ key }) => [key, { choice: "", custom: "", keep: false }])) as Record<FinishKey, FinishChoice>,
  };
}

export function parseRedesignOptions(value: unknown): RedesignOptions | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const data = value as Record<string, unknown>;
  if (typeof data.roomType !== "string" || data.roomType.length > MAX_STYLE_LENGTH ||
      typeof data.finishes !== "object" || data.finishes === null || Array.isArray(data.finishes)) return null;
  const source = data.finishes as Record<string, unknown>;
  const result = defaultRedesignOptions();
  result.roomType = data.roomType.trim();
  for (const { key, choices } of FINISHES) {
    const raw = source[key];
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
    const item = raw as Record<string, unknown>;
    if (typeof item.choice !== "string" || (item.choice !== "" && !(choices as readonly string[]).includes(item.choice)) ||
        typeof item.custom !== "string" || item.custom.length > MAX_NOTES_LENGTH ||
        typeof item.keep !== "boolean") return null;
    result.finishes[key] = { choice: item.choice, custom: item.custom.trim(), keep: item.keep };
  }
  return result;
}
