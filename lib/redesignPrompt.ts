import { STYLE_DIRECTIONS } from "@/lib/promptBuilder/styleDirections";
import { STYLE_OVERRIDES } from "@/lib/promptBuilder/styleOverrides";
import { defaultRedesignOptions, FINISHES, type RedesignOptions } from "@/lib/redesignOptions";

export function buildRedesignPrompt(style: string, notes: string, options: RedesignOptions = defaultRedesignOptions(), hasInspiration = false): string {
  const key = style.toLowerCase();
  const direction = STYLE_DIRECTIONS[key] ??
    "Strongly adhere to the selected style with distinct forms, materials, and styling choices.";
  const override = STYLE_OVERRIDES[key];
  const finishes = FINISHES.map(({ key, label }) => {
    const item = options.finishes[key];
    if (item.keep) return `- ${label}: KEEP AS IS exactly as in the source photo; do not redesign, recolor, replace or remove.`;
    const selections = [item.choice, item.custom].filter(Boolean).join("; ");
    return `- ${label}: ${selections || "Redesign as appropriate to the style and room."}`;
  }).join("\n");

  return `Redesign the room in the FIRST image as a photorealistic ${options.roomType || "interior"} in the ${style} style.
${hasInspiration ? "The SECOND image is an inspiration reference only: follow its visual style, palette, materials and mood where compatible with the instructions, but do not copy its room layout, architecture, camera angle or objects literally." : ""}

Non-negotiable preservation rules:
- Keep the exact existing room layout, proportions, wall positions and geometry, ceiling height, floor plan, and architectural structure.
- Keep all windows and doors in exactly the same locations, shapes and sizes. Do not add, remove, move or resize them.
- Preserve the original camera position, angle, perspective, framing and view. This must be recognizably the same room, not a new room or a different viewpoint.
- These preservation rules and every KEEP AS IS selection take priority over style, inspiration and any additional notes. Surface finishes and colors may change only where not marked KEEP AS IS, but not the structure.

Finish choices:
${finishes}

Design direction:
- Style fidelity (critical): ${direction}
- Create a distinctive, cohesive, designer-curated room with thoughtful furniture silhouettes, layered textures, realistic materials, a considered color palette, lighting and decor appropriate to the style.
- Redesign only items not marked KEEP AS IS, while maintaining practical circulation and believable scale.
- ${override?.furniture ?? "Use a curated mix of quality pieces with good upholstery, layered rugs and considered decor."}
- ${override?.atmosphere ?? "Create a refined residential atmosphere with tactile materials and intentional, personality-driven styling."}

Lighting and photography:
${override?.lightingLines ?? "- Use layered natural and practical lighting, realistic exposure, soft shadow detail and physically accurate materials."}
- Preserve the source photograph's viewpoint. Render a realistic, detailed interior photograph with natural proportions and believable textures.

Additional client notes (subject to the preservation and KEEP AS IS rules above):
${notes || "None."}

Negative cues:
- No changed architecture, relocated openings, new windows or doors, camera movement, distortion, cartoon look or CGI plastic surfaces.
- Avoid generic, repetitive showroom styling and accidental color casts.
${override ? `- ${override.negative}` : ""}`;
}

export function buildTweakPrompt(tweak: string): string {
  return `Edit the FIRST image, which is the latest redesign of this room. The SECOND image is the original room, supplied only as an architectural reference.
Make only the following requested changes: ${tweak}
Keep all other visible finishes, furniture, lighting, decor and design choices from the FIRST image unchanged.
Preserve the room's layout, walls, windows, doors, proportions and camera angle from the original room. Do not add, remove, move or resize structural elements or change the viewpoint.
Keep the result photorealistic, with realistic materials, lighting and proportions.`;
}
