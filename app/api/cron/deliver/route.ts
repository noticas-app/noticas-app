import { NextResponse } from "next/server";
import { authorizedCron } from "@/lib/cron-auth";
import { notifyOnce } from "@/lib/push";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const PARALLEL = 10;

/**
 * Avisa de las sorpresas programadas que ya se pueden abrir.
 * La entrega en sí no depende de este proceso: la RLS libera la nota a
 * su hora. Esto solo envía el aviso push. Ejecutar cada 5 minutos.
 */
export async function GET(req: Request) {
  if (!authorizedCron(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const admin = createSupabaseAdminClient();
  // Ya vienen repartidas por autor: nadie acapara la pasada.
  const { data, error } = await admin.rpc("due_scheduled_notes", { p_limit: 200 });
  if (error) return NextResponse.json({ error: "query failed" }, { status: 500 });

  const due = (data ?? []) as { id: string; recipient_id: string; space_id: string }[];
  for (let i = 0; i < due.length; i += PARALLEL) {
    await Promise.all(due.slice(i, i + PARALLEL).map((n) =>
      notifyOnce("notified_at", n.recipient_id, "surprises", { spaceId: n.space_id, noteId: n.id })));
  }
  return NextResponse.json({ ok: true, notified: due.length });
}
