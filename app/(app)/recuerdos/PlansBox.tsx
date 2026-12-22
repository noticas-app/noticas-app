"use client";

import { useEffect, useOptimistic, useRef, useTransition } from "react";
import { addPlanAction, deletePlanAction, togglePlanAction } from "@/app/actions";
import { IconClose } from "@/components/icons";
import { useToast } from "@/components/Toast";
import type { Plan } from "@/lib/types";

/** Cajita de planes: papelitos con cosas que les gustaría hacer. Sin métricas. */
export function PlansBox({ spaceId, paused, plans, meId }: { spaceId: string; paused: boolean; plans: Plan[]; meId: string }) {
  const [, start] = useTransition();
  const [optimistic, update] = useOptimistic(plans, (state: Plan[], a: { type: "toggle"; id: string } | { type: "add"; text: string }) =>
    a.type === "toggle"
      ? state.map((p) => (p.id === a.id ? { ...p, done: !p.done } : p))
      : [{ id: `tmp-${a.text}`, createdBy: meId, description: a.text, done: false, createdAt: new Date().toISOString() }, ...state],
  );
  const input = useRef<HTMLInputElement>(null);
  const section = useRef<HTMLElement>(null);
  const toast = useToast();
  const pending = optimistic.filter((p) => !p.done);
  const done = optimistic.filter((p) => p.done);

  // Next da por hecho el salto a «#planes» aunque en pantalla solo esté el
  // esqueleto de carga, y ahí el ancla no existe: se salta al llegar la cajita.
  useEffect(() => {
    if (window.location.hash === "#planes") section.current?.scrollIntoView();
  }, []);

  return (
    <section ref={section} id="planes" aria-labelledby="planes-title" className="flex flex-col gap-5">
      <header>
        <h2 id="planes-title" className="text-[1.6rem] font-[420] leading-tight">Cajita de planes</h2>
        <p className="mt-1.5 max-w-prose text-ink-soft">Cositas que les gustaría hacer, sin afán.</p>
      </header>

      {!paused && <form
        className="flex max-w-xl gap-2"
        action={(fd) => {
          const text = String(fd.get("plan") ?? "").trim();
          if (!text) return;
          start(async () => {
            update({ type: "add", text });
            if (input.current) input.current.value = "";
            const r = await addPlanAction(spaceId, text);
            if (!r.ok) toast(r.error, "error");
          });
        }}
      >
        <label htmlFor="plan" className="visually-hidden">Algo que les gustaría hacer</label>
        <input id="plan" name="plan" ref={input} maxLength={200} placeholder="Algo que les gustaría hacer…"
          className="min-h-12 flex-1 rounded-md border border-line bg-paper px-3.5 text-[1rem] outline-none focus:border-ink/40" data-testid="plan-input" />
        <button type="submit" className="press min-h-12 rounded-full bg-ink px-5 text-paper">Guardar</button>
      </form>}

      {/* Una hoja de cuaderno con la lista: liviana, nada de cajas pesadas. */}
      <div className="paper p-cuaderno paper-crema max-w-2xl pb-5 pr-4 pt-7 sm:pr-6" style={{ ["--rule" as string]: "2.75rem", backgroundPosition: "0 0, 0 1.75rem, 0 0" }}>
        {optimistic.length === 0 ? (
          <p className="hand py-2 text-[1.2rem] text-ink-soft" style={{ lineHeight: "2.75rem" }}>La cajita está vacía. ¿Una película, un paseo, algo rico?</p>
        ) : (
          <ul className="flex flex-col">
            {[...pending, ...done].map((p) => (
              <li key={p.id}>
                <div className={`flex min-h-[2.75rem] items-start gap-3 ${p.done ? "opacity-70" : ""}`}>
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={p.done}
                    aria-label={p.done ? `Marcar «${p.description}» como pendiente` : `Marcar «${p.description}» como hecho`}
                    disabled={paused}
                    onClick={() => start(async () => {
                      update({ type: "toggle", id: p.id });
                      const r = await togglePlanAction(p.id, !p.done);
                      if (!r.ok) toast(r.error, "error");
                    })}
                    className="press mt-2.5 grid size-7 shrink-0 place-items-center rounded-[5px_4px_6px_3px] border-[1.5px] border-ink/50 bg-paper/60"
                  >
                    {p.done && <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M5 12.5l4.2 4L19 7" /></svg>}
                  </button>
                  <span className={`hand flex-1 text-[1.2rem] leading-[2.75rem] ${p.done ? "line-through decoration-terracota decoration-2" : ""}`}>{p.description}</span>
                  {!paused && p.createdBy === meId && !p.id.startsWith("tmp-") && (
                    <button type="button" onClick={() => start(async () => { const r = await deletePlanAction(p.id); if (!r.ok) toast(r.error, "error"); })}
                      className="ml-auto -mr-1 mt-1.5 grid size-8 shrink-0 place-items-center rounded-full text-ink-soft hover:text-ink" aria-label={`Quitar «${p.description}»`}>
                      <IconClose size={16} />
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
