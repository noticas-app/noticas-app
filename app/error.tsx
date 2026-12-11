"use client";

import { IlluCrumpled } from "@/components/illustrations";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="grid min-h-[70dvh] place-items-center px-6">
      <div className="flex max-w-sm flex-col items-start gap-4" role="alert">
        <IlluCrumpled size={120} />
        <h1 className="text-[1.9rem] font-[440] leading-tight">Algo no cargó bien</h1>
        <p className="text-ink-soft">No se perdió nada de lo que tenías guardado. Revisa la conexión y vuelve a intentarlo.</p>
        <button type="button" onClick={reset} className="press min-h-11 rounded-full bg-ink px-5 text-paper">Intentar de nuevo</button>
      </div>
    </main>
  );
}
