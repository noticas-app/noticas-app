import "server-only";
import { cookies } from "next/headers";
import { normalizeInviteCode } from "./invitations";

const ACTIVE_SPACE_COOKIE = "noticas_espacio";
const INVITE_COOKIE = "noticas_invitacion";

const base = { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/" } as const;

/**
 * Preferencia de espacio. Es solo una sugerencia: el repositorio la valida
 * siempre contra las membresías antes de usarla.
 */
export async function readActiveSpace(): Promise<string | null> {
  return (await cookies()).get(ACTIVE_SPACE_COOKIE)?.value ?? null;
}

export async function setActiveSpace(spaceId: string) {
  (await cookies()).set(ACTIVE_SPACE_COOKIE, spaceId, { ...base, maxAge: 60 * 60 * 24 * 400 });
}

export async function clearActiveSpace() {
  (await cookies()).delete(ACTIVE_SPACE_COOKIE);
}

/** Código pendiente de confirmar mientras la persona inicia sesión. */
export async function readPendingInvite(): Promise<string | null> {
  return normalizeInviteCode((await cookies()).get(INVITE_COOKIE)?.value);
}

export async function rememberInvite(code: string) {
  (await cookies()).set(INVITE_COOKIE, code, { ...base, maxAge: 60 * 60 });
}

export async function forgetInvite() {
  (await cookies()).delete(INVITE_COOKIE);
}

/** Únicos destinos a los que puede llevar un cambio de espacio o un aviso. */
export const SPACE_DESTINATIONS: Record<string, "/inicio" | "/vales" | "/noticas?ver=enviadas"> = {
  inicio: "/inicio",
  vales: "/vales",
  enviadas: "/noticas?ver=enviadas",
};

export function spaceDestination(key: string) {
  return Object.hasOwn(SPACE_DESTINATIONS, key) ? SPACE_DESTINATIONS[key] : "/inicio";
}

/** A dónde llevar a quien acaba de entrar. Destinos fijos: nunca una URL del cliente. */
export async function afterSignInPath(): Promise<"/unirme" | "/inicio"> {
  return (await readPendingInvite()) ? "/unirme" : "/inicio";
}
