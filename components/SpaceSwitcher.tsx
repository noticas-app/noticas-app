"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { switchSpaceAction } from "@/app/actions";
import { spaceLabel } from "@/lib/spaces";
import type { SpaceSummary } from "@/lib/types";

const row = "press flex min-h-11 w-full items-center justify-between gap-3 rounded-md px-3 py-2 text-left text-[0.95rem]";

/** Nombres de los espacios; si dos se llamarían igual, se numeran. */
function labels(spaces: SpaceSummary[]) {
  const seen = new Map<string, number>();
  return spaces.map((s) => {
    const base = spaceLabel(s);
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return n > 1 ? `${base} (${n})` : base;
  });
}

/** Selector de espacio: muestra siempre con quién es el que se está viendo. */
export function SpaceSwitcher({ spaces, spaceId }: { spaces: SpaceSummary[]; spaceId: string }) {
  const pathname = usePathname();
  const names = labels(spaces);
  const current = names[spaces.findIndex((s) => s.id === spaceId)];

  return (
    // La clave cierra el menú al cambiar de pantalla o de espacio.
    <details key={`${spaceId}:${pathname}`} className="relative w-fit max-w-full" data-testid="space-switcher">
      <summary className="press flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-full border border-ink/15 bg-paper/70 px-4 text-[0.92rem] hover:border-ink/35 [&::-webkit-details-marker]:hidden" data-testid="space-current">
        <span className="visually-hidden">Espacio actual: </span>
        <span className="truncate">{current}</span>
        <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" className="shrink-0"><path d="M3 5l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
      </summary>
      {/* .paper fija su propia posición: quien flota es este contenedor. */}
      <div className="absolute left-0 top-full z-30 mt-2 w-[17rem] max-w-[calc(100vw-2.5rem)]">
      <div className="paper paper-crema p-2">
        <ul className="flex flex-col">
          {spaces.map((s, i) => (
            <li key={s.id}>
              <form action={switchSpaceAction}>
                <input type="hidden" name="spaceId" value={s.id} />
                <button aria-current={s.id === spaceId ? "true" : undefined} className={`${row} ${s.id === spaceId ? "bg-ink/10 font-medium" : "hover:bg-ink/5"}`} data-testid="space-option">
                  <span className="min-w-0 break-words">{names[i]}{s.paused && <span className="text-[0.8rem] font-normal text-ink-soft"> · En pausa</span>}</span>
                  {s.id === spaceId && <span className="shrink-0 text-[0.8rem] font-normal text-ink-soft">Aquí estás</span>}
                </button>
              </form>
            </li>
          ))}
        </ul>
        <Link href="/empezar" className={`${row} mt-1 border-t border-ink/15 text-ink-soft hover:text-ink`} data-testid="add-space">
          Agregar otro espacio
        </Link>
      </div>
      </div>
    </details>
  );
}
