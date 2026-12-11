"use client";
import { createBrowserClient } from "@supabase/ssr";
import { authCookieOptions } from "../env";

let client: ReturnType<typeof createBrowserClient> | null = null;

/** Solo para Realtime e iniciar el OAuth en el navegador (la escritura pasa por el servidor). */
export function getBrowserSupabase(url: string, anonKey: string) {
  client ??= createBrowserClient(url, anonKey, { cookieOptions: authCookieOptions });
  return client;
}
