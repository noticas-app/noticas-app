import "server-only";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { authCookieOptions, supabaseConfig } from "../env";

/** Cliente con la sesión del usuario: toda consulta pasa por la RLS. */
export async function createSupabaseServerClient() {
  const cookieStore = await cookies();
  return createServerClient(supabaseConfig.url, supabaseConfig.anonKey, {
    cookieOptions: authCookieOptions,
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (toSet) => {
        try {
          toSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Llamado desde un Server Component: el proxy refresca la sesión.
        }
      },
    },
  });
}

/**
 * Cliente privilegiado. SOLO para tareas del servidor que no pueden
 * hacerse con la sesión del usuario: enviar notificaciones push y borrar
 * la cuenta. Nunca se importa desde el cliente (server-only).
 */
export function createSupabaseAdminClient() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseConfig.url || !key) throw new Error("Falta SUPABASE_SERVICE_ROLE_KEY");
  return createClient(supabaseConfig.url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
