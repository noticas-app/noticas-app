import { NextResponse } from "next/server";
import { getRepo } from "@/lib/data";

export const dynamic = "force-dynamic";

/** Exportación de datos personales en JSON (solo lo propio; aplica RLS). */
export async function GET() {
  const repo = await getRepo();
  const viewer = await repo.getViewer();
  if (!viewer) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const data = await repo.exportData();
  return new NextResponse(JSON.stringify(data, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="noticas-mis-datos.json"`,
      "Cache-Control": "no-store",
    },
  });
}
