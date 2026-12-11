import { expect, test } from "@playwright/test";

// Solo el manejo de errores y los destinos del callback. No se simula OAuth:
// la vista previa no tiene Supabase, así que ningún código se puede canjear.
const cases: [name: string, query: string, location: string][] = [
  ["cuenta no invitada", "?error=server_error&error_code=signup_disabled", "/entrar?error=no_invitado"],
  ["consentimiento cancelado", "?error=access_denied", "/entrar?error=cancelado"],
  ["otro error del proveedor", "?error=server_error&error_description=texto", "/entrar?error=google"],
  ["sin código", "", "/entrar?error=google"],
  ["ignora destinos externos", "?code=x&next=https://example.com&redirect_to=//example.com", "/entrar?error=google"],
];

for (const [name, query, location] of cases) {
  test(`callback de Google: ${name}`, async ({ request }) => {
    const res = await request.get(`/auth/callback${query}`, {
      maxRedirects: 0,
      headers: { "x-forwarded-host": "example.com" },
    });
    expect(res.status()).toBe(303);
    expect(res.headers().location).toBe(location);
    expect(res.headers()["cache-control"]).toContain("no-store");
  });
}
