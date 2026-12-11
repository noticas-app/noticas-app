import { NextResponse } from "next/server";
import { authorizedCron } from "@/lib/cron-auth";
import { isPreviewMode } from "@/lib/env";
import { runPurge } from "@/lib/purge";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/**
 * Borra los espacios y las cuentas cuyo plazo de 7 días ya pasó, con sus
 * archivos. Una vez al día (vercel.json); repetirla no hace daño.
 */
export async function GET(req: Request) {
  if (!authorizedCron(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (isPreviewMode()) return NextResponse.json({ ok: true, preview: true });
  const result = await runPurge(createSupabaseAdminClient());
  if (result.failed) console.error("[noticas] purge failures", result.failed);
  return NextResponse.json({ ok: !result.failed, ...result }, { status: result.failed ? 500 : 200 });
}
