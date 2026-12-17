"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, useTransition } from "react";
import { stayInSpaceAction } from "@/app/actions";
import { serverTime, syncServerClock } from "@/lib/clock";
import { UNLOCK_EVENT } from "@/lib/opening";
import { getBrowserSupabase } from "@/lib/supabase/browser";
import { useToast } from "./Toast";

type Props = {
  mode: "supabase" | "preview";
  userId: string;
  /** Espacio activo: lo que llega a otro no interrumpe este. */
  spaceId: string;
  supabaseUrl: string;
  supabaseAnonKey: string;
  nextUnlockAt: string | null;
  /** Hora del servidor al pintar, para no depender del reloj del teléfono. */
  serverNow: number;
};

/**
 * Sincronización en tiempo real. Con Supabase usa Realtime (que aplica la
 * RLS: una nota sellada no llega antes de su hora). En la vista previa
 * consulta una marca de versión cada 2 segundos.
 */
export function LiveUpdates({ mode, userId, spaceId, supabaseUrl, supabaseAnonKey, nextUnlockAt, serverNow }: Props) {
  const router = useRouter();
  const toast = useToast();
  const [staleFor, setStaleFor] = useState<string | null>(null);
  const [pending, start] = useTransition();

  /**
   * Vuelve a pedir la pantalla, salvo que otra pestaña haya cambiado de
   * espacio: refrescar volvería a montar lo que hay aquí con otra persona y se
   * perdería lo escrito. En ese caso se avisa y no se toca nada.
   */
  const refresh = useCallback(async () => {
    try {
      const r = await fetch("/api/space", { cache: "no-store" });
      // Sin sesión, el refresco normal lleva a la entrada.
      const active = r.ok ? ((await r.json()) as { spaceId: string | null }).spaceId : null;
      if (active && active !== spaceId) {
        setStaleFor(spaceId);
        return false;
      }
      setStaleFor(null);
      router.refresh();
      return true;
    } catch {
      return false;
    }
  }, [spaceId, router]);

  // Al volver a la app o recuperar la conexión se pide todo de nuevo.
  useEffect(() => {
    const onBack = () => { if (document.visibilityState === "visible") refresh(); };
    document.addEventListener("visibilitychange", onBack);
    window.addEventListener("online", onBack);
    return () => {
      document.removeEventListener("visibilitychange", onBack);
      window.removeEventListener("online", onBack);
    };
  }, [refresh]);

  useEffect(() => { syncServerClock(serverNow); }, [serverNow]);

  // La cuenta regresiva llegó a cero. Cubre las sorpresas que aparecieron
  // después de que el layout calculara `nextUnlockAt`.
  useEffect(() => {
    const onUnlock = () => { void refresh(); };
    window.addEventListener(UNLOCK_EVENT, onUnlock);
    return () => window.removeEventListener(UNLOCK_EVENT, onUnlock);
  }, [refresh]);

  // Cuando llega la hora de una sorpresa, se vuelve a pedir el tablero; si no
  // se pudo, se intenta otra vez cada medio minuto.
  useEffect(() => {
    if (!nextUnlockAt) return;
    const ms = new Date(nextUnlockAt).getTime() - serverTime() + 1500;
    if (ms > 2 ** 31 - 1) return;
    let t: ReturnType<typeof setTimeout>;
    let alive = true;
    const unlock = async () => {
      const done = await refresh();
      if (!alive) return;
      if (done) toast("Una pequeña sorpresa ya se puede abrir.");
      else t = setTimeout(unlock, 30_000);
    };
    t = setTimeout(unlock, Math.max(ms, 0));
    return () => { alive = false; clearTimeout(t); };
  }, [nextUnlockAt, toast, refresh]);

  useEffect(() => {
    if (mode === "preview") {
      let last: number | null = null;
      let alive = true;
      const tick = async () => {
        try {
          const r = await fetch("/api/preview/version", { cache: "no-store" });
          const { version, latestForMe } = (await r.json()) as { version: number; latestForMe: string | null };
          if (last !== null && version !== last) {
            const refreshed = await refresh();
            if (refreshed && latestForMe && Date.now() - new Date(latestForMe).getTime() < 5000) toast("Te dejaron una notica");
          }
          last = version;
        } catch {}
        if (alive) setTimeout(tick, 2000);
      };
      tick();
      return () => { alive = false; };
    }

    if (!supabaseUrl || !supabaseAnonKey) return;
    const sb = getBrowserSupabase(supabaseUrl, supabaseAnonKey);
    type Change = { new: object };
    const here = (change: Change) => (change.new as { space_id?: string }).space_id === spaceId;
    const channel = sb
      .channel(`noticas-${userId}-${spaceId}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "notes", filter: `recipient_id=eq.${userId}` }, async (change: Change) => {
        if (here(change) && (await refresh())) toast("Te dejaron una notica");
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "notes", filter: `recipient_id=eq.${userId}` }, (change: Change) => { if (here(change)) refresh(); })
      .on("postgres_changes", { event: "*", schema: "public", table: "note_reactions" }, () => { refresh(); })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "nudges", filter: `to_user=eq.${userId}` }, (change: Change) => { if (here(change)) refresh(); })
      .subscribe();
    return () => { sb.removeChannel(channel); };
  }, [mode, userId, spaceId, supabaseUrl, supabaseAnonKey, toast, refresh]);

  if (staleFor !== spaceId) return null;

  return (
    // .paper fija su propia posición: quien flota es este contenedor.
    <div className="fixed inset-x-4 bottom-24 z-50 mx-auto max-w-md lg:bottom-6" data-testid="stale-space">
      <div role="alert" className="paper paper-mantequilla flex flex-col gap-3 p-4">
        <p className="text-[0.95rem]">Cambiaste de espacio en otra pestaña. Lo que tienes aquí sigue intacto.</p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={pending}
            className="press min-h-11 rounded-full bg-ink px-4 text-[0.92rem] text-paper disabled:opacity-60"
            data-testid="stay-here"
            onClick={() => start(async () => {
              const r = await stayInSpaceAction(spaceId);
              if (r.ok) setStaleFor(null);
              else toast(r.error, "error");
            })}
          >
            Seguir en este espacio
          </button>
          <button type="button" className="press min-h-11 rounded-full px-3 text-[0.92rem] underline underline-offset-4" onClick={() => { router.push("/inicio"); router.refresh(); }}>
            Ver el otro
          </button>
        </div>
      </div>
    </div>
  );
}
