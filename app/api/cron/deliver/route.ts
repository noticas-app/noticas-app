import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { notifyUser } from "@/lib/push";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

function authorized(req: Request) {
  const secret = process.env.CRON_SECRET;
  const header = req.headers.get("authorization") ?? "";
  if (!secret) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const got = Buffer.from(header);
  return expected.length === got.length && timingSafeEqual(expected, got);
}

/**
 * Avisa de las sorpresas programadas que ya se pueden abrir.
 * La entrega en sí no depende de este proceso: la RLS libera la nota a
 * su hora. Esto solo envía el aviso push. Ejecutar cada 5 minutos.
 */
export async function GET(req: Request) {
  if (!authorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const admin = createSupabaseAdminClient();
  const now = new Date().toISOString();
  const since = new Date(Date.now() - 2 * 86400e3).toISOString();
  const { data, error } = await admin
    .from("notes")
    .select("id, recipient_id")
    .eq("status", "sent")
    .is("notified_at", null)
    .not("scheduled_at", "is", null)
    .lte("delivered_at", now)
    .gte("delivered_at", since)
    .limit(50);
  if (error) return NextResponse.json({ error: "query failed" }, { status: 500 });

  let sent = 0;
  for (const n of data ?? []) {
    await notifyUser(n.recipient_id, "surprises", { noteId: n.id });
    await admin.from("notes").update({ notified_at: new Date().toISOString() }).eq("id", n.id);
    sent++;
  }
  return NextResponse.json({ ok: true, notified: sent });
}
