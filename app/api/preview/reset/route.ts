import { NextResponse } from "next/server";
import { isPreviewMode } from "@/lib/env";

export const dynamic = "force-dynamic";

/** Solo vista previa (pruebas): reinicia los datos de ejemplo. */
export async function POST(req: Request) {
  if (!isPreviewMode()) return NextResponse.json({ error: "not found" }, { status: 404 });
  const { resetPreview } = await import("@/lib/data/preview-repo");
  const seed = new URL(req.url).searchParams.get("seed") === "empty" ? "empty" : "demo";
  resetPreview(seed);
  return NextResponse.json({ ok: true, seed });
}
