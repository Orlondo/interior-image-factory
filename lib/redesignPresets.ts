import { MAX_NOTES_LENGTH, MAX_STYLE_LENGTH } from "@/lib/redesignLimits";
import { parseRedesignOptions, type RedesignOptions } from "@/lib/redesignOptions";
import { cleanName } from "@/lib/savedItems";

export const REDESIGN_PRESETS_KEY = "iif.redesignPresets.v1";
export type RedesignPreset = { id: string; name: string; style: string; notes: string; options: RedesignOptions };

export function parseRedesignPresets(serialized: string | null): RedesignPreset[] {
  if (!serialized) return [];
  let entries: unknown;
  try {
    entries = JSON.parse(serialized);
  } catch {
    return [];
  }
  if (!Array.isArray(entries)) return [];
  return entries.flatMap((entry: unknown) => {
    if (typeof entry !== "object" || entry === null) return [];
    const value = entry as Record<string, unknown>;
    const options = parseRedesignOptions(value.options);
    if (typeof value.id !== "string" || typeof value.name !== "string" || !cleanName(value.name) ||
        typeof value.style !== "string" || value.style.length > MAX_STYLE_LENGTH ||
        typeof value.notes !== "string" || value.notes.length > MAX_NOTES_LENGTH || !options) return [];
    return [{ id: value.id, name: cleanName(value.name), style: value.style, notes: value.notes, options }];
  });
}
