import "server-only";
import * as webpush from "web-push";
import { isPreviewMode } from "./env";
import { createSupabaseAdminClient } from "./supabase/server";

export type PushKind = "new_notes" | "reactions" | "surprises" | "thinking_of_you" | "voucher" | "voucher_used";
type PrefColumn = "new_notes" | "reactions" | "surprises" | "thinking_of_you";
// Los vales usan las mismas preferencias que las noticas y las reacciones.
const PREF: Record<PushKind, PrefColumn> = {
  new_notes: "new_notes", reactions: "reactions", surprises: "surprises", thinking_of_you: "thinking_of_you",
  voucher: "new_notes", voucher_used: "reactions",
};

// Textos genéricos: la notificación NUNCA incluye el contenido de una nota,
// para que nada sensible aparezca en la pantalla bloqueada.
const COPY: Record<PushKind, { title: string; body: string; url: string }> = {
  new_notes: { title: "Noticas", body: "Te dejaron una notica.", url: "/inicio" },
  reactions: { title: "Noticas", body: "Alguien respondió a tu notica con cariño.", url: "/noticas?ver=enviadas" },
  surprises: { title: "Noticas", body: "Una pequeña sorpresa ya se puede abrir.", url: "/inicio" },
  thinking_of_you: { title: "Noticas", body: "Alguien pensó en ti.", url: "/inicio" },
  voucher: { title: "Noticas", body: "Te regalaron un vale.", url: "/vales" },
  voucher_used: { title: "Noticas", body: "Usaron uno de tus vales.", url: "/vales" },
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

/** Envía una notificación discreta si la persona la tiene activada. Nunca lanza. */
export async function notifyUser(userId: string, kind: PushKind, data: { noteId?: string }) {
  if (isPreviewMode() || !configure() || !process.env.SUPABASE_SERVICE_ROLE_KEY) return;
  try {
    const admin = createSupabaseAdminClient();
    const { data: prefs } = await admin.from("notification_preferences").select("*").eq("user_id", userId).maybeSingle();
    const enabled = prefs ? Boolean(prefs[PREF[kind]]) : PREF[kind] !== "thinking_of_you";
    if (!enabled) return;
    const { data: subs } = await admin.from("push_subscriptions").select("id, endpoint, p256dh, auth").eq("user_id", userId);
    const copy = COPY[kind];
    const payload = JSON.stringify({ ...copy, url: data.noteId && kind !== "reactions" ? `/notica/${data.noteId}` : copy.url, tag: kind });
    await Promise.all(
      (subs ?? []).map(async (s) => {
        try {
          await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 60 * 60 * 24 });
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
