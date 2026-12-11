// Códigos propios que viajan en /entrar?error=…. El texto del proveedor nunca
// se refleja en la página: solo estos mensajes fijos.
const MESSAGES = {
  no_invitado: "No pudimos crear tu cuenta: el registro no está disponible en este momento. Inténtalo más tarde.",
  cancelado: "No se completó la entrada con Google. Puedes intentarlo de nuevo.",
  google: "No pudimos entrar con Google. Inténtalo nuevamente.",
};

export type OAuthError = keyof typeof MESSAGES;

/** Traduce los parámetros de error que Supabase añade al callback. */
export function oauthErrorFromParams(params: URLSearchParams): OAuthError | null {
  const error = params.get("error");
  const code = params.get("error_code");
  if (!error && !code) return null;
  // Solo ocurre si el proyecto de Supabase tiene el registro desactivado.
  if (code === "signup_disabled") return "no_invitado";
  if (error === "access_denied" && !code) return "cancelado";
  return "google";
}

export function oauthErrorMessage(value: unknown): string | null {
  return typeof value === "string" && Object.hasOwn(MESSAGES, value) ? MESSAGES[value as OAuthError] : null;
}
