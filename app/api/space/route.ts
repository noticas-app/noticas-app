import { NextResponse } from "next/server";
import { getRepo } from "@/lib/data";

export const dynamic = "force-dynamic";

/** Cuál es el espacio activo ahora (pudo cambiar en otra pestaña). */
export async function GET() {
  const repo = await getRepo();
  const viewer = await repo.getViewer();
  if (!viewer && !(await repo.isAuthenticated())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json({ spaceId: viewer?.spaceId ?? null }, { headers: { "Cache-Control": "private, no-store" } });
}
