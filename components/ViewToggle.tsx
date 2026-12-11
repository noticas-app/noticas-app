"use client";

import { useOptimistic, useTransition } from "react";
import { setSensoryAction } from "@/app/actions";
import type { SensoryPrefs } from "@/lib/sensory";

/** Cambia entre mural y lista. Se recuerda en este dispositivo. */
export function ViewToggle({ prefs }: { prefs: SensoryPrefs }) {
  const [view, setView] = useOptimistic(prefs.view);
  const [, start] = useTransition();
  const pick = (v: SensoryPrefs["view"]) => start(async () => { setView(v); await setSensoryAction({ ...prefs, view: v }); });
  return (
    <div role="group" aria-label="Cómo ver las noticas" className="inline-flex rounded-full border border-ink/15 bg-paper/60 p-0.5 text-[0.85rem]">
      {(["mural", "lista"] as const).map((v) => (
        <button
          key={v}
          type="button"
          aria-pressed={view === v}
          onClick={() => pick(v)}
          className={`press min-h-10 rounded-full px-3.5 ${view === v ? "bg-ink text-paper" : "text-ink-soft hover:text-ink"}`}
          data-testid={`view-${v}`}
        >
          {v === "mural" ? "Mural" : "Lista"}
        </button>
      ))}
    </div>
  );
}
