type ImageRequest = {
  custom_id: string;
  method: string;
  url: string;
  body: {
    model: string;
    prompt: string;
    quality: "low" | "medium" | "high";
    size: `${number}x${number}`;
  };
};

/** Only retry missing positions, preserving the original request text and parameters. */
export function missingImageRequests(input: string, savedVariations: number[], expected: number): ImageRequest[] {
  const lines = input.split("\n").filter((line) => line.trim()).map((line) => JSON.parse(line) as ImageRequest);
  if (lines.length !== expected || new Set(lines.map((line) => line.custom_id)).size !== expected) {
    throw new Error("Original batch input does not match the saved manifest");
  }
  const saved = new Set(savedVariations);
  return lines.filter((line, index) => {
    if (line.custom_id !== `img-${index}` || line.method !== "POST" || line.url !== "/v1/images/generations" ||
      typeof line.body?.prompt !== "string" || typeof line.body.model !== "string" ||
      !["low", "medium", "high"].includes(line.body.quality) || !/^\d+x\d+$/.test(line.body.size)) {
      throw new Error("Unsupported original batch request");
    }
    return !saved.has(index + 1);
  });
}
