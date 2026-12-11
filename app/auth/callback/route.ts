import type { NextRequest } from "next/server";
import { isSupabaseConfigured } from "@/lib/env";
import { oauthErrorFromParams, type OAuthError } from "@/lib/oauth-errors";
import { afterSignInPath } from "@/lib/space-cookies";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Destinos fijos y relativos: el navegador los resuelve contra el origen que
 * ya está usando, así que no dependemos del Host ni de parámetros de la URL.
 */
function go(path: "/inicio" | "/unirme" | `/entrar?error=${OAuthError}`) {
  return new Response(null, { status: 303, headers: { Location: path, "Cache-Control": "private, no-store" } });
}

/** Cierra el flujo PKCE de Google: cambia el código por una sesión en cookies. */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;

  const providerError = oauthErrorFromParams(params);
  if (providerError) return go(`/entrar?error=${providerError}`);

  const code = params.get("code");
  if (!code || !isSupabaseConfigured()) return go("/entrar?error=google");

  try {
    const sb = await createSupabaseServerClient();
    const { error } = await sb.auth.exchangeCodeForSession(code);
    if (error) {
      console.error("[noticas] oauth exchange error", error.code ?? error.status ?? error.name);
      return go("/entrar?error=google");
    }
  } catch (e) {
    console.error("[noticas] oauth exchange error", (e as Error)?.name ?? "unknown");
    return go("/entrar?error=google");
  }

  // Con una invitación pendiente se va a confirmarla. Quien no tenga espacio
  // termina en /empezar, igual que con el código por correo.
  return go(await afterSignInPath());
}
