// Formato de los códigos de invitación. Debe coincidir con
// create_invitation() y normalize_invite_code() en la base: 12 símbolos de un
// alfabeto de 32 sin 0, 1, I ni O.
export const INVITE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
export const INVITE_CODE_LENGTH = 12;
const CODE = new RegExp(`^[${INVITE_ALPHABET}]{${INVITE_CODE_LENGTH}}$`);

/** Mayúsculas y sin espacios ni guiones; null si no tiene forma de código. */
export function normalizeInviteCode(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > 64) return null;
  const code = raw.replace(/[\s-]/g, "").toUpperCase();
  return CODE.test(code) ? code : null;
}

/** XXXX-XXXX-XXXX, más fácil de leer y dictar. */
export function formatInviteCode(code: string): string {
  return code.match(/.{1,4}/g)?.join("-") ?? code;
}

export function invitationLink(origin: string, code: string): string {
  return `${origin}/invitacion/${code}`;
}

export function whatsappShareUrl(link: string, code: string): string {
  const text = `Te invito a nuestro rinconcito en Noticas.\n${link}\nCódigo: ${formatInviteCode(code)} (vence en 7 días).`;
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}
