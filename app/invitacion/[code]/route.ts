import { normalizeInviteCode } from "@/lib/invitations";
import { rememberInvite } from "@/lib/space-cookies";

/**
 * Enlace de invitación. Funciona sin sesión: solo recuerda el código (ya
 * validado) y lleva a una ruta fija. Abrirlo nunca une a nadie; eso exige
 * pulsar el botón en /unirme.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ code: string }> }) {
  const code = normalizeInviteCode((await params).code);
  if (code) await rememberInvite(code);
  return new Response(null, {
    status: 303,
    headers: { Location: code ? "/unirme" : "/empezar?codigo=invalido", "Cache-Control": "private, no-store" },
  });
}
