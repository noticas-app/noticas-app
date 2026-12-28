"use client";

import { useEffect, useId, useRef, useState } from "react";
import { DRAW_INKS, DRAW_WIDTHS, paintSheet, paintStroke, SHEET_HEIGHT, SHEET_WIDTH, sheetToPng, type Stroke } from "@/lib/drawing";

const tool = "press inline-flex min-h-11 items-center justify-center rounded-full px-3 text-[0.92rem] disabled:opacity-40";
const quiet = `${tool} border border-ink/15 bg-paper/70 hover:border-ink/35`;
const solid = `${tool} min-h-12 bg-terracota-ink px-5 font-medium text-paper`;

/**
 * Drawing with a finger (or the mouse) on a full-screen sheet. A modal dialog,
 * so neither the tab bar nor the keyboard can cover it, the page behind does
 * not move and a stray tap cannot navigate away. Closing with unsaved strokes
 * and clearing the sheet both ask first.
 */
export function DrawingPad({ initial, onChange, onDone, onClose }: {
  initial: Stroke[];
  /** After every finished stroke, so the drawing survives leaving the screen. */
  onChange: (strokes: Stroke[]) => void;
  onDone: (strokes: Stroke[], dataUrl: string) => void;
  /** Closed without using it: what was there before stays. */
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [strokes, setStrokes] = useState(initial);
  const current = useRef(initial);
  const active = useRef<{ pointer: number; stroke: Stroke } | null>(null);
  const [color, setColor] = useState<string>(DRAW_INKS[0].color);
  const [width, setWidth] = useState<number>(DRAW_WIDTHS[1].width);
  const [asking, setAsking] = useState<null | "close" | "clear">(null);
  /** Set just before closing on purpose; any other close reopens the sheet. */
  const outcome = useRef<null | (() => void)>(null);
  const titleId = useId();
  const dirty = strokes.length !== initial.length || strokes.some((s, i) => s !== initial[i]);

  const context = () => canvas.current!.getContext("2d")!;
  const repaint = () => {
    paintSheet(context(), current.current);
    if (active.current) paintStroke(context(), active.current.stroke);
  };

  function commit(next: Stroke[]) {
    current.current = next;
    setStrokes(next);
    repaint();
    onChange(next);
  }

  useEffect(() => {
    const el = dialog.current!;
    if (!el.open) el.showModal();
    const root = document.documentElement;
    const before = root.style.overflow;
    root.style.overflow = "hidden";
    return () => { root.style.overflow = before; };
  }, []);

  useEffect(() => {
    const area = stage.current!;
    const sheet = canvas.current!;
    // Fits the 4:5 sheet in the space left; rotating only repaints the same strokes.
    const observer = new ResizeObserver(([entry]) => {
      const cssWidth = Math.min(entry.contentRect.width, (entry.contentRect.height * SHEET_WIDTH) / SHEET_HEIGHT);
      if (cssWidth <= 0) return;
      const cssHeight = (cssWidth * SHEET_HEIGHT) / SHEET_WIDTH;
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      sheet.style.width = `${cssWidth}px`;
      sheet.style.height = `${cssHeight}px`;
      sheet.width = Math.round(cssWidth * dpr);
      sheet.height = Math.round(cssHeight * dpr);
      sheet.getContext("2d")!.setTransform(sheet.width / SHEET_WIDTH, 0, 0, sheet.height / SHEET_HEIGHT, 0, 0);
      paintSheet(sheet.getContext("2d")!, current.current);
      if (active.current) paintStroke(sheet.getContext("2d")!, active.current.stroke);
    });
    observer.observe(area);
    // iOS Safari can still bounce the page under a finger; React's listener is passive.
    const hold = (e: TouchEvent) => e.preventDefault();
    area.addEventListener("touchmove", hold, { passive: false });
    return () => {
      observer.disconnect();
      area.removeEventListener("touchmove", hold);
    };
  }, []);

  function point(e: { clientX: number; clientY: number }) {
    const r = canvas.current!.getBoundingClientRect();
    const clamp = (n: number, max: number) => Math.round(Math.min(max, Math.max(0, n)));
    return [clamp(((e.clientX - r.left) / r.width) * SHEET_WIDTH, SHEET_WIDTH), clamp(((e.clientY - r.top) / r.height) * SHEET_HEIGHT, SHEET_HEIGHT)];
  }

  function move(e: React.PointerEvent) {
    const a = active.current;
    if (!a || a.pointer !== e.pointerId) return;
    const samples = e.nativeEvent.getCoalescedEvents?.() ?? [];
    for (const sample of samples.length ? samples : [e.nativeEvent]) {
      const [x, y] = point(sample);
      const p = a.stroke.points;
      const [px, py] = [p[p.length - 2], p[p.length - 1]];
      if (Math.hypot(x - px, y - py) < 3) continue;
      p.push(x, y);
      // Only the new segment while the finger moves; the whole sheet on release.
      paintStroke(context(), { ...a.stroke, points: [px, py, x, y] });
    }
  }

  function end(e: React.PointerEvent) {
    const a = active.current;
    if (!a || a.pointer !== e.pointerId) return;
    active.current = null;
    commit([...current.current, a.stroke]);
  }

  function finish(then: () => void) {
    outcome.current = then;
    dialog.current?.close();
  }

  const requestClose = () => {
    if (asking) setAsking(null);
    else if (dirty) setAsking("close");
    else finish(onClose);
  };

  // On the window: focus falls outside the dialog when the focused button goes away.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      requestClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <dialog
      ref={dialog}
      aria-modal="true"
      aria-labelledby={titleId}
      // Where supported, neither Escape nor the back gesture closes it by itself.
      {...{ closedby: "none" }}
      onCancel={(e) => { e.preventDefault(); requestClose(); }}
      onClose={() => {
        if (outcome.current) outcome.current();
        else if (dialog.current?.isConnected) dialog.current.showModal();
      }}
      className="fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none select-none overflow-hidden overscroll-none bg-ground p-0 text-ink [-webkit-touch-callout:none]"
      data-testid="drawing-pad"
    >
      <div className="flex h-full flex-col pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[var(--safe-bottom)] pl-[env(safe-area-inset-left)]">
        <header className="flex items-center justify-between gap-3 px-4 pt-2">
          <h2 id={titleId} className="text-[1.35rem] font-[450]">Tu dibujo</h2>
          <button type="button" className={quiet} onClick={requestClose}>Cerrar</button>
        </header>

        <div className="flex min-h-0 flex-1 flex-col landscape:flex-row">
          <div ref={stage} className="relative m-3 min-h-0 min-w-0 flex-1 touch-none">
            <canvas
              ref={canvas}
              role="img"
              aria-label="Espacio para dibujar"
              data-strokes={strokes.length}
              className="absolute inset-0 m-auto touch-none rounded-[3px] bg-paper shadow-[var(--paper-shadow)]"
              onPointerDown={(e) => {
                if (active.current || (e.pointerType === "mouse" && e.button !== 0)) return;
                e.preventDefault();
                e.currentTarget.setPointerCapture(e.pointerId);
                setAsking(null);
                active.current = { pointer: e.pointerId, stroke: { color, width, points: point(e) } };
                paintStroke(context(), active.current.stroke);
              }}
              onPointerMove={move}
              onPointerUp={end}
              onPointerCancel={end}
              onLostPointerCapture={end}
              onContextMenu={(e) => e.preventDefault()}
            />
          </div>

          <div className="flex flex-col gap-2 px-3 pb-3 landscape:w-72 landscape:shrink-0 landscape:justify-center landscape:overflow-y-auto">
            <div role="group" aria-label="Color" className="flex flex-wrap justify-center gap-1.5">
              {DRAW_INKS.map((ink) => (
                <button key={ink.color} type="button" aria-label={ink.label} title={ink.label} aria-pressed={color === ink.color} onClick={() => setColor(ink.color)}
                  className={`press grid size-11 place-items-center rounded-full border-2 ${color === ink.color ? "border-ink bg-paper" : "border-transparent"}`}>
                  <span aria-hidden="true" className="block size-7 rounded-full" style={{ background: ink.color }} />
                </button>
              ))}
            </div>
            <div role="group" aria-label="Grosor y correcciones" className="flex flex-wrap items-center justify-center gap-1.5">
              {DRAW_WIDTHS.map((w) => (
                <button key={w.width} type="button" aria-label={w.label} title={w.label} aria-pressed={width === w.width} onClick={() => setWidth(w.width)}
                  className={`press grid size-11 place-items-center rounded-full border-2 ${width === w.width ? "border-ink bg-paper" : "border-transparent"}`}>
                  <span aria-hidden="true" className="block rounded-full bg-ink" style={{ width: 4 + w.width / 2, height: 4 + w.width / 2 }} />
                </button>
              ))}
              {/* Kept together so they never end up one per line. */}
              <div className="flex gap-1.5">
                <button type="button" className={quiet} disabled={!strokes.length} onClick={() => { setAsking(null); commit(current.current.slice(0, -1)); }}>
                  Deshacer
                </button>
                <button type="button" className={quiet} disabled={!strokes.length} onClick={() => setAsking("clear")}>
                  Borrar
                </button>
              </div>
            </div>

            {asking ? (
              <div role="group" aria-labelledby={`${titleId}-asking`} className="flex flex-col items-center gap-2 rounded-2xl bg-rosa/50 p-2" data-testid="drawing-confirm">
                <p id={`${titleId}-asking`} className="text-[0.95rem]">{asking === "close" ? "¿Descartar lo que dibujaste?" : "¿Borrar todo el dibujo?"}</p>
                <div className="flex flex-wrap justify-center gap-2">
                  <button type="button" autoFocus className={quiet} onClick={() => setAsking(null)}>Seguir dibujando</button>
                  <button type="button" className={`${tool} bg-ink text-paper`} onClick={() => {
                    if (asking === "close") return finish(onClose);
                    setAsking(null);
                    commit([]);
                  }}>
                    {asking === "close" ? "Sí, descartar" : "Sí, borrar"}
                  </button>
                </div>
              </div>
            ) : (
              <button type="button" className={solid} disabled={!strokes.length} onClick={() => finish(() => onDone(current.current, sheetToPng(current.current)))}>
                Usar este dibujo
              </button>
            )}
          </div>
        </div>
      </div>
    </dialog>
  );
}
