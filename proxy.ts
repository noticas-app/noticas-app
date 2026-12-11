import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { authCookieOptions } from "@/lib/env";

const PUBLIC = ["/", "/entrar", "/sin-acceso", "/manifest.webmanifest", "/sw.js", "/offline.html"];

/**
 * Refresca la sesión de Supabase en cada petición y envía al login a
 * quien no tenga sesión. La autorización real vive en la base de datos.
 */
export async function proxy(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return NextResponse.next(); // vista previa o sin configurar
  // El callback de Google llega sin sesión. No se consulta Auth aquí: una
  // sesión vieja e inválida borraría el verificador PKCE antes del canje.
  if (request.nextUrl.pathname === "/auth/callback") return NextResponse.next();

  let response = NextResponse.next({ request });
  const supabase = createServerClient(url, key, {
    cookieOptions: authCookieOptions,
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (toSet) => {
        toSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        toSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  const { data } = await supabase.auth.getUser();
  const path = request.nextUrl.pathname;
  // El enlace de invitación funciona sin sesión: solo recuerda el código.
  const isPublic = PUBLIC.includes(path) || path.startsWith("/api/cron") || path.startsWith("/invitacion/");
  if (!data.user && !isPublic) {
    if (path.startsWith("/api/")) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    const login = request.nextUrl.clone();
    login.pathname = "/entrar";
    login.search = "";
    return NextResponse.redirect(login);
  }
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|icons/|fonts/|favicon.ico).*)"],
};
