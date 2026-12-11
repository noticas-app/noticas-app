"use client";

import { useEffect, useRef, useState } from "react";

/** Un dibujo sencillo con el dedo o el mouse. Exporta PNG transparente. */
export function DrawingPad({ onDone, onCancel }: { onDone: (dataUrl: string) => void; onCancel: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    const c = canvas.current!;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = c.getBoundingClientRect();
    c.width = rect.width * dpr;
    c.height = rect.height * dpr;
    const ctx = c.getContext("2d")!;
    ctx.scale(dpr, dpr);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#37332f";
    ctx.lineWidth = 2.6;
  }, []);

  const point = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  return (
    <div className="flex flex-col gap-3" data-testid="drawing-pad">
      <canvas
        ref={canvas}
        aria-label="Espacio para dibujar"
        className="h-52 w-full touch-none rounded-[3px] bg-paper shadow-[inset_0_0_0_1px_var(--color-line)]"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drawing.current = true;
          last.current = point(e);
        }}
        onPointerMove={(e) => {
          if (!drawing.current || !last.current) return;
          const ctx = canvas.current!.getContext("2d")!;
          const p = point(e);
          ctx.beginPath();
          ctx.moveTo(last.current.x, last.current.y);
          ctx.lineTo(p.x, p.y);
          ctx.stroke();
          last.current = p;
          if (!dirty) setDirty(true);
        }}
        onPointerUp={() => { drawing.current = false; last.current = null; }}
        onPointerCancel={() => { drawing.current = false; last.current = null; }}
      />
      <div className="flex flex-wrap gap-2">
        <button type="button" className="press min-h-11 rounded-full bg-ink px-4 text-[0.92rem] text-paper disabled:opacity-50" disabled={!dirty}
          onClick={() => onDone(canvas.current!.toDataURL("image/png"))}>
          Usar este dibujo
        </button>
        <button type="button" className="press min-h-11 rounded-full px-4 text-[0.92rem] text-ink-soft hover:text-ink"
          onClick={() => {
            const c = canvas.current!;
            c.getContext("2d")!.clearRect(0, 0, c.width, c.height);
            setDirty(false);
          }}>
          Borrar
        </button>
        <button type="button" className="press min-h-11 rounded-full px-4 text-[0.92rem] text-ink-soft hover:text-ink" onClick={onCancel}>
          Cerrar
        </button>
      </div>
    </div>
  );
}
