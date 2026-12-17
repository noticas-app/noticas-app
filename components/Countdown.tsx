"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { serverTime, syncServerClock } from "@/lib/clock";
import { UNLOCK_EVENT } from "@/lib/opening";
import { formatRemaining } from "@/lib/time";

/**
 * Milisegundos que faltan. El primer pintado usa la hora del servidor (la misma
 * en servidor y navegador, sin saltos al hidratar); después avanza con el reloj
 * local corregido (lib/clock.ts).
 */
function useRemaining(unlockAt: string, serverNow: number) {
  const [now, setNow] = useState(serverNow);
  useEffect(() => {
    syncServerClock(serverNow);
    const tick = () => setNow(serverTime());
    const first = setTimeout(tick, 0);
    const t = setInterval(tick, 1000);
    return () => { clearTimeout(first); clearInterval(t); };
  }, [serverNow]);
  return new Date(unlockAt).getTime() - now;
}

export function Countdown({ unlockAt, now, id, className }: { unlockAt: string; now: number; id?: string; className?: string }) {
  const ms = useRemaining(unlockAt, now);
  const due = ms <= 0;

  // Llegó la hora: se pide el tablero de nuevo (LiveUpdates). Mientras la
  // tarjeta siga aquí (sin red, o el servidor aún no la entrega) se insiste:
  // seguido al principio y después cada medio minuto.
  useEffect(() => {
    if (!due) return;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout>;
    const schedule = (wait: number) => {
      timer = setTimeout(() => {
        window.dispatchEvent(new Event(UNLOCK_EVENT));
        schedule(++tries < 6 ? 5000 : 30_000);
      }, wait);
    };
    schedule(1500);
    return () => clearTimeout(timer);
  }, [due]);

  return <span id={id} className={className} data-testid="countdown">{formatRemaining(ms)}</span>;
}

/**
 * Una sorpresa que todavía no se puede abrir: al tocarla no se abre, explica
 * quién la dejó, cuándo se abre y cuánto falta. El contenido no está aquí.
 */
export function LockedSurprise({
  unlockAt, now, from, href, whenLabel, dateText, timeText, children,
}: {
  unlockAt: string; now: number; from: string;
  /** A dónde queda la notica cuando ya se puede abrir. */
  href: string;
  /** «mañana, 7:00 a. m.», y la fecha y la hora completas; las arma el servidor. */
  whenLabel: string; dateText: string; timeText: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const bodyId = useId();

  useEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);

  // Llega la hora y esta tarjeta desaparece, quizá con el diálogo abierto: el
  // foco pasa a la notica que apareció (o al contenido), no al vacío.
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = root.current;
    return () => {
      if (!node?.contains(document.activeElement)) return;
      node.querySelector("dialog")?.close();
      requestAnimationFrame(() => {
        const next = document.querySelector<HTMLElement>(`a[href="${href}"]`) ?? document.getElementById("contenido");
        next?.focus({ preventScroll: true });
      });
    };
  }, [href]);

  return (
    <div ref={root} className="relative">
      {children}
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-label={`Sorpresa de ${from}. Se abre ${whenLabel}. Ver cuánto falta`}
        className="absolute inset-0 z-[2] cursor-pointer rounded-[3px]"
        data-testid="sealed-open"
      />
      {open && (
        // El <dialog> nativo da el foco atrapado, Escape y la vuelta al botón.
        <dialog
          ref={dialog}
          onClose={() => setOpen(false)}
          onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}
          aria-labelledby={titleId}
          aria-describedby={bodyId}
          className="m-auto w-[min(23rem,calc(100vw-2rem))] max-w-none bg-transparent p-0 backdrop:bg-ink/45"
          data-testid="locked-dialog"
        >
          <div className="paper paper-crema flex flex-col items-start gap-3 p-6">
            <h2 id={titleId} className="font-serif text-[1.35rem] leading-snug">Todavía no se puede abrir</h2>
            <div id={bodyId} className="flex flex-col gap-2 text-[0.98rem]">
              <p>{from} la dejó programada para más adelante.</p>
              <p>Se abre el {dateText}, {timeText} (hora de Colombia).</p>
              <p className="font-medium tabular-nums"><Countdown unlockAt={unlockAt} now={now} /></p>
            </div>
            <button type="button" autoFocus onClick={() => dialog.current?.close()} className="press mt-2 min-h-12 self-end rounded-full bg-ink px-6 text-paper" data-testid="locked-close">
              Entendido
            </button>
          </div>
        </dialog>
      )}
    </div>
  );
}
