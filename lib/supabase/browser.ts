"use client";
import { createBrowserClient } from "@supabase/ssr";

let client: ReturnType<typeof createBrowserClient> | null = null;

/** Solo para Realtime en el navegador (la escritura pasa por el servidor). */
export function getBrowserSupabase(url: string, anonKey: string) {
  client ??= createBrowserClient(url, anonKey);
  return client;
}
