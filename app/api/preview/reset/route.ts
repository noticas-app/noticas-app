import { NextResponse } from "next/server";
import { isPreviewMode } from "@/lib/env";

export const dynamic = "force-dynamic";

/** Solo vista previa (pruebas): reinicia los datos de ejemplo. */
export async function POST(req: Request) {
  if (!isPreviewMode()) return NextResponse.json({ error: "not found" }, { status: 404 });
  const { resetPreview } = await import("@/lib/data/preview-repo");
  const params = new URL(req.url).searchParams;
  const seed = params.get("seed") === "empty" ? "empty" : "demo";
  const notice = params.get("announcement");
  resetPreview(seed, {
    legacyLink: params.get("legacyLink") === "1",
    playlist: Number(params.get("playlist")) || 0,
    announcement: notice === "laura" || notice === "ivan" ? notice : undefined,
    confirm: params.get("confirm") === "1",
  });
  return NextResponse.json({ ok: true, seed });
}
