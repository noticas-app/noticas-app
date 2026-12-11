"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { getBrowserSupabase } from "@/lib/supabase/browser";
import { useToast } from "./Toast";

type Props = {
  mode: "supabase" | "preview";
  userId: string;
  supabaseUrl: string;
  supabaseAnonKey: string;
  nextUnlockAt: string | null;
};

/**
 * Sincronización en tiempo real. Con Supabase usa Realtime (que aplica la
 * RLS: una nota sellada no llega antes de su hora). En la vista previa
 * consulta una marca de versión cada 2 segundos.
 */
export function LiveUpdates({ mode, userId, supabaseUrl, supabaseAnonKey, nextUnlockAt }: Props) {
  const router = useRouter();
  const toast = useToast();

  useEffect(() => {
    const onVisible = () => document.visibilityState === "visible" && router.refresh();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [router]);

  // Cuando llega la hora de una sorpresa, se vuelve a pedir el tablero.
  useEffect(() => {
    if (!nextUnlockAt) return;
    const ms = new Date(nextUnlockAt).getTime() - Date.now() + 1500;
    if (ms > 2 ** 31 - 1) return;
    const t = setTimeout(() => {
      router.refresh();
      toast("Una pequeña sorpresa ya se puede abrir.");
    }, Math.max(ms, 0));
    return () => clearTimeout(t);
  }, [nextUnlockAt, toast, router]);

  useEffect(() => {
    if (mode === "preview") {
      let last: number | null = null;
      let alive = true;
      const tick = async () => {
        try {
          const r = await fetch("/api/preview/version", { cache: "no-store" });
          const { version, latestForMe } = (await r.json()) as { version: number; latestForMe: string | null };
          if (last !== null && version !== last) {
            router.refresh();
            if (latestForMe && Date.now() - new Date(latestForMe).getTime() < 5000) toast("Te dejaron una notica");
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
    const channel = sb
      .channel(`noticas-${userId}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "notes", filter: `recipient_id=eq.${userId}` }, () => {
        router.refresh();
        toast("Te dejaron una notica");
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "notes", filter: `recipient_id=eq.${userId}` }, () => router.refresh())
      .on("postgres_changes", { event: "*", schema: "public", table: "note_reactions" }, () => router.refresh())
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "nudges", filter: `to_user=eq.${userId}` }, () => router.refresh())
      .subscribe();
    return () => { sb.removeChannel(channel); };
  }, [mode, userId, supabaseUrl, supabaseAnonKey, toast, router]);

  return null;
}
