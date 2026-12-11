"use client";

import { useTransition } from "react";
import { unhideSpaceAction } from "@/app/actions";
import { spaceLabel } from "@/lib/spaces";
import type { SpaceSummary } from "@/lib/types";
import { useToast } from "./Toast";

/** Espacios en pausa que la persona sacó de su lista. */
export function HiddenSpaces({ spaces }: { spaces: SpaceSummary[] }) {
  const [pending, start] = useTransition();
  const toast = useToast();
  if (!spaces.length) return null;

  return (
    <section aria-labelledby="ocultos" className="flex flex-col gap-3" data-testid="hidden-spaces">
      <h2 id="ocultos" className="text-[1.15rem] font-[450]">Espacios ocultos</h2>
      <ul className="flex flex-col gap-2">
        {spaces.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[0.95rem]">{spaceLabel(s)}</span>
            <button
              type="button"
              disabled={pending}
              className="press min-h-11 rounded-full border border-ink/20 bg-paper/70 px-4 text-[0.92rem] hover:border-ink/40 disabled:opacity-60"
              data-testid="unhide-space"
              onClick={() => start(async () => {
                const r = await unhideSpaceAction(s.id);
                toast(r.ok ? "Volvió a tu lista." : r.error, r.ok ? "calm" : "error");
              })}
            >
              Volver a mostrar
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
