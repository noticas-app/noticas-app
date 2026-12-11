// Códigos propios que viajan en /entrar?error=…. El texto del proveedor nunca
// se refleja en la página: solo estos mensajes fijos.
const MESSAGES = {
  no_invitado: "Esa cuenta de Google no está invitada a Noticas. Prueba con el correo con el que te invitaron.",
  cancelado: "No se completó la entrada con Google. Puedes intentarlo de nuevo.",
  google: "No pudimos entrar con Google. Inténtalo nuevamente.",
};

export type OAuthError = keyof typeof MESSAGES;

/** Traduce los parámetros de error que Supabase añade al callback. */
export function oauthErrorFromParams(params: URLSearchParams): OAuthError | null {
  const error = params.get("error");
  const code = params.get("error_code");
  if (!error && !code) return null;
  // Con el registro cerrado, una cuenta no creada de antemano llega así.
  if (code === "signup_disabled") return "no_invitado";
  if (error === "access_denied" && !code) return "cancelado";
  return "google";
}

export function oauthErrorMessage(value: unknown): string | null {
  return typeof value === "string" && Object.hasOwn(MESSAGES, value) ? MESSAGES[value as OAuthError] : null;
}
