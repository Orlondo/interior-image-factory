import { NextResponse } from "next/server";
import { parseBeforeRequest } from "@/lib/beforeLook";
import { makeBeforeImage } from "@/lib/beforeImage";

export const runtime = "nodejs";
export const maxDuration = 300;

/** POST { image: base64, aspectRatio }: a plainer, builder-grade "before" version of a finished room picture. */
export async function POST(request: Request) {
  let parsed;

  try {
    parsed = parseBeforeRequest(await request.json());
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Choose an image first" }, { status: 400 });
  }

  try {
    return NextResponse.json({ b64_json: await makeBeforeImage(parsed) });
  } catch (error) {
    const status = (error as { status?: number }).status;
    const message = error instanceof Error ? error.message : "The before image could not be made";

    return NextResponse.json({ error: message }, { status: status && status >= 400 && status < 600 ? status : 500 });
  }
}
