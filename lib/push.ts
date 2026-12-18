import "server-only";
import * as webpush from "web-push";
import { isPreviewMode } from "./env";
import { isPushEndpoint } from "./push-endpoint";
import { createSupabaseAdminClient } from "./supabase/server";

export type PushKind = "new_notes" | "reactions" | "surprises" | "thinking_of_you" | "voucher" | "voucher_used";
type PrefColumn = "new_notes" | "reactions" | "surprises" | "thinking_of_you";
// Un servicio de push lento no puede retener la petición de quien envía.
const SEND_TIMEOUT_MS = 5000;
// Los vales usan las mismas preferencias que las noticas y las reacciones.
const PREF: Record<PushKind, PrefColumn> = {
  new_notes: "new_notes", reactions: "reactions", surprises: "surprises", thinking_of_you: "thinking_of_you",
  voucher: "new_notes", voucher_used: "reactions",
};

// Textos genéricos: la notificación NUNCA incluye el contenido de una nota,
// para que nada sensible aparezca en la pantalla bloqueada.
const COPY: Record<PushKind, { title: string; body: string; to: "inicio" | "enviadas" | "vales" }> = {
  new_notes: { title: "Noticas", body: "Te dejaron una notica.", to: "inicio" },
  reactions: { title: "Noticas", body: "Alguien respondió a tu notica con cariño.", to: "enviadas" },
  surprises: { title: "Noticas", body: "Una pequeña sorpresa ya se puede abrir.", to: "inicio" },
  thinking_of_you: { title: "Noticas", body: "Alguien pensó en ti.", to: "inicio" },
  voucher: { title: "Noticas", body: "Te regalaron un vale.", to: "vales" },
  voucher_used: { title: "Noticas", body: "Usaron uno de tus vales.", to: "vales" },
};

let configured = false;
function configure() {
  if (configured) return true;
  const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT;
  if (!pub || !priv || !subject) return false;
  webpush.setVapidDetails(subject, pub, priv);
  configured = true;
  return true;
}

/**
 * Envía una notificación discreta si la persona la tiene activada. Nunca lanza.
 * El enlace identifica el espacio: quien tenga varios no ve el aviso de uno
 * bajo la pareja de otro.
 */
export async function notifyUser(userId: string, kind: PushKind, data: { spaceId: string; noteId?: string }) {
  if (isPreviewMode() || !process.env.SUPABASE_SERVICE_ROLE_KEY) return;
  try {
    // Inside the try: invalid VAPID values make web-push throw.
    if (!configure()) return;
    const admin = createSupabaseAdminClient();
    // Nada sale si ya no es parte del espacio o si está en pausa (ante la duda, nada).
    const [member, paused] = await Promise.all([
      admin.from("space_members").select("user_id").eq("space_id", data.spaceId).eq("user_id", userId).maybeSingle(),
      admin.rpc("space_is_paused", { p_space: data.spaceId }),
    ]);
    if (!member.data || paused.data !== false) return;
    const { data: prefs } = await admin.from("notification_preferences").select("*").eq("user_id", userId).maybeSingle();
    const enabled = prefs ? Boolean(prefs[PREF[kind]]) : PREF[kind] !== "thinking_of_you";
    if (!enabled) return;
    const { data: subs } = await admin.from("push_subscriptions").select("id, endpoint, p256dh, auth").eq("user_id", userId);
    const { title, body, to } = COPY[kind];
    const url = data.noteId && kind !== "reactions" ? `/notica/${data.noteId}` : `/ir?espacio=${data.spaceId}&a=${to}`;
    const payload = JSON.stringify({ title, body, url, tag: kind });
    await Promise.all(
      (subs ?? []).map(async (s) => {
        // Filas anteriores a la lista de servicios permitidos: se descartan.
        if (!isPushEndpoint(s.endpoint)) {
          await admin.from("push_subscriptions").delete().eq("id", s.id);
          return;
        }
        try {
          await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 60 * 60 * 24, timeout: SEND_TIMEOUT_MS });
        } catch (e) {
          const status = (e as { statusCode?: number }).statusCode;
          if (status === 404 || status === 410) await admin.from("push_subscriptions").delete().eq("id", s.id);
          else console.error("[noticas] push failed", status ?? "unknown");
        }
      }),
    );
  } catch {
    console.error("[noticas] push pipeline error");
  }
}

/**
 * Un solo aviso por notica y tipo: reclama la marca antes de enviar, así que
 * volver a guardar, repetir una reacción o dos pasadas del cron no repiten nada.
 */
export async function notifyOnce(
  mark: "notified_at" | "reaction_notified_at", userId: string, kind: PushKind, data: { spaceId: string; noteId: string },
) {
  if (isPreviewMode() || !process.env.SUPABASE_SERVICE_ROLE_KEY) return;
  try {
    const { data: claimed } = await createSupabaseAdminClient().from("notes")
      .update({ [mark]: new Date().toISOString() }).eq("id", data.noteId).is(mark, null).select("id");
    if (claimed?.length) await notifyUser(userId, kind, data);
  } catch {
    console.error("[noticas] push pipeline error");
  }
}
