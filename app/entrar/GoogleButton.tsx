"use client";

import { useEffect, useState } from "react";
import { supabaseConfig } from "@/lib/env";
import { getBrowserSupabase } from "@/lib/supabase/browser";

const FAILED = "No pudimos abrir Google. Inténtalo nuevamente.";

export function GoogleButton({ initialError }: { initialError: string | null }) {
  const [error, setError] = useState(initialError);
  const [pending, setPending] = useState(false);

  // Al volver con «atrás», el navegador puede restaurar la página con el botón ocupado.
  useEffect(() => {
    const reset = () => setPending(false);
    window.addEventListener("pageshow", reset);
    return () => window.removeEventListener("pageshow", reset);
  }, []);

  async function signIn() {
    setError(null);
    setPending(true);
    try {
      // Flujo PKCE: @supabase/ssr guarda el verificador en una cookie y navega a Google.
      const { error } = await getBrowserSupabase(supabaseConfig.url, supabaseConfig.anonKey).auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: `${window.location.origin}/auth/callback`,
          queryParams: { prompt: "select_account" },
        },
      });
      if (!error) return;
    } catch {
      // Se muestra el mismo mensaje que cuando Supabase devuelve un error.
    }
    setError(FAILED);
    setPending(false);
  }

  return (
    <div className="flex flex-col gap-3">
      <button
        type="button"
        onClick={signIn}
        disabled={pending}
        data-testid="google-signin"
        className="press min-h-12 w-full rounded-full bg-ink px-5 font-medium text-paper disabled:opacity-60"
      >
        {pending ? "Abriendo Google…" : "Continuar con Google"}
      </button>
      {error && <p role="alert" className="text-[0.92rem] text-terracota-ink">{error}</p>}
    </div>
  );
}
