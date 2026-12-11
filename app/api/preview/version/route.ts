import { NextResponse } from "next/server";
import { getRepo } from "@/lib/data";
import { isPreviewMode } from "@/lib/env";

export const dynamic = "force-dynamic";

/** Solo vista previa: marca de cambios para simular la sincronización. */
export async function GET() {
  if (!isPreviewMode()) return NextResponse.json({ error: "not found" }, { status: 404 });
  const repo = await getRepo();
  const viewer = await repo.getViewer();
  if (!viewer) return NextResponse.json({ version: 0, latestForMe: null });
  const latest = (await repo.listReceived({ limit: 1 }))[0];
  return NextResponse.json({ version: repo.version?.() ?? 0, latestForMe: latest?.deliveredAt ?? null }, { headers: { "Cache-Control": "no-store" } });
}
