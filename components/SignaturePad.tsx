"use client";

import { useRef, useState, useTransition } from "react";
import { setSignatureAction } from "@/app/actions";
import { feel } from "@/lib/feel";
import { Signature } from "./illustrations";
import { useToast } from "./Toast";

type Pt = { x: number; y: number };
const W = 300;
const H = 100;

/** Convierte trazos en un único path SVG con curvas suaves (solo M, L, Q). */
function toPath(strokes: Pt[][]) {
  const r = (n: number) => Math.round(n * 10) / 10;
  return strokes
    .filter((s) => s.length > 0)
    .map((s) => {
      if (s.length === 1) return `M ${r(s[0].x)} ${r(s[0].y)} L ${r(s[0].x + 0.5)} ${r(s[0].y + 0.5)}`;
      let d = `M ${r(s[0].x)} ${r(s[0].y)}`;
      for (let i = 1; i < s.length - 1; i++) {
        const mx = (s[i].x + s[i + 1].x) / 2;
        const my = (s[i].y + s[i + 1].y) / 2;
        d += ` Q ${r(s[i].x)} ${r(s[i].y)} ${r(mx)} ${r(my)}`;
      }
      const last = s[s.length - 1];
      return `${d} L ${r(last.x)} ${r(last.y)}`;
    })
    .join(" ");
}

/**
 * Firma con el dedo. El trazo se guarda como vectores (no como imagen) y el
 * servidor lo vuelve a construir solo con números antes de guardarlo.
 * Alternativa sin arrastrar: no usar firma; se escribe tu nombre a mano.
 */
export function SignaturePad({ name, current, onSaved }: { name: string; current: string | null; onSaved?: (path: string | null) => void }) {
  const svg = useRef<SVGSVGElement>(null);
  const [strokes, setStrokes] = useState<Pt[][]>([]);
  const drawing = useRef(false);
  const [editing, setEditing] = useState(!current);
  const [saved, setSaved] = useState<string | null>(current);
  const [pending, start] = useTransition();
  const toast = useToast();

  const point = (e: React.PointerEvent): Pt => {
    const rect = svg.current!.getBoundingClientRect();
    return { x: ((e.clientX - rect.left) / rect.width) * W, y: ((e.clientY - rect.top) / rect.height) * H };
  };

  const path = toPath(strokes);

  function save(value: string | null) {
    start(async () => {
      const res = await setSignatureAction(value);
      if (!res.ok) { toast(res.error); return; }
      feel("sello");
      setSaved(value);
      setStrokes([]);
      setEditing(false);
      onSaved?.(value);
      toast(value ? "Tu firma quedó guardada." : "Listo: firmarás con tu nombre.");
    });
  }

  if (!editing) {
    return (
      <div className="flex flex-col gap-3" data-testid="signature-current">
        <div className="paper paper-crema grid min-h-24 place-items-center px-4 py-3">
          {saved ? <Signature path={saved} label={name} className="h-16" /> : <span className="hand text-[1.5rem]">{name}</span>}
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="press min-h-11 rounded-full border border-ink/15 bg-paper/70 px-4 text-[0.92rem] hover:border-ink/35" onClick={() => setEditing(true)}>
            {saved ? "Dibujar otra firma" : "Dibujar mi firma"}
          </button>
          {saved && (
            <button type="button" disabled={pending} className="press min-h-11 rounded-full px-3 text-[0.92rem] text-ink-soft hover:text-ink" onClick={() => save(null)}>
              Firmar solo con mi nombre
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3" data-testid="signature-pad">
      <div className="paper paper-crema relative">
        <svg
          ref={svg}
          viewBox={`0 0 ${W} ${H}`}
          className="block aspect-[3/1] w-full touch-none select-none"
          role="img"
          aria-label="Espacio para dibujar tu firma con el dedo o el mouse"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            drawing.current = true;
            setStrokes((s) => [...s, [point(e)]]);
            feel("tap");
          }}
          onPointerMove={(e) => {
            if (!drawing.current) return;
            const p = point(e);
            setStrokes((s) => {
              const copy = s.slice();
              const cur = copy[copy.length - 1];
              const prev = cur[cur.length - 1];
              if (Math.hypot(p.x - prev.x, p.y - prev.y) < 1.4) return s;
              copy[copy.length - 1] = [...cur, p];
              return copy;
            });
          }}
          onPointerUp={() => { drawing.current = false; }}
          onPointerCancel={() => { drawing.current = false; }}
          onLostPointerCapture={() => { drawing.current = false; }}
        >
          <path d="M24 78 H276" stroke="rgb(55 51 47 / .18)" strokeDasharray="2 5" strokeWidth="1" />
          {path && <path d={path} fill="none" stroke="var(--color-ink)" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />}
        </svg>
        {!path && <span className="pointer-events-none absolute inset-x-0 top-[38%] text-center text-[0.92rem] text-ink-soft">Firma aquí con el dedo</span>}
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={!path || pending} className="press min-h-11 rounded-full bg-ink px-4 text-[0.92rem] text-paper disabled:opacity-50" onClick={() => save(path)}>
          {pending ? "Guardando…" : "Guardar firma"}
        </button>
        <button type="button" disabled={!path} className="press min-h-11 rounded-full px-3 text-[0.92rem] text-ink-soft hover:text-ink disabled:opacity-50" onClick={() => setStrokes([])}>
          Borrar
        </button>
        {(saved || current) && (
          <button type="button" className="press min-h-11 rounded-full px-3 text-[0.92rem] text-ink-soft hover:text-ink" onClick={() => { setStrokes([]); setEditing(false); }}>
            Cancelar
          </button>
        )}
      </div>
    </div>
  );
}
