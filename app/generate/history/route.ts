import path from "node:path";
import { NextResponse } from "next/server";
import { listBatchHistory } from "@/lib/batchHistory";

export async function GET() {
  try {
    return NextResponse.json({ batches: await listBatchHistory(path.join(process.cwd(), "output")) });
  } catch (error) {
    console.error("Could not list batches", error);
    return NextResponse.json({ error: "Could not load batch history" }, { status: 500 });
  }
}
