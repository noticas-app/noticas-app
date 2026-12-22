"use client";

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import type { OpeningEffectKind } from "@/lib/types";

type Kind = Exclude<OpeningEffectKind, "ninguno">;
type Particle = { x: number; y: number; vx: number; vy: number; size: number; spin: number; turn: number; phase: number; color: string };

const SECONDS = 2.2;
const FADE = 0.6;
const COUNT: Record<Kind, number> = { confeti: 90, escarcha: 70, petalos: 34 };
const COLORS: Record<Kind, string[]> = {
  confeti: ["#b97963", "#e2bd3f", "#8a9a7e", "#8796ad", "#9a87ad", "#d7808f"],
  escarcha: ["#c9a227", "#e0b94f", "#b97963", "#9a87ad", "#8796ad"],
  petalos: ["#e8a9b4", "#d7808f", "#f0c3ca", "#c98a94"],
};

const between = (min: number, max: number) => min + Math.random() * (max - min);

function spawn(kind: Kind, i: number, w: number, h: number): Particle {
  const colors = COLORS[kind];
  const base = { phase: between(0, Math.PI * 2), turn: between(0, Math.PI * 2), color: colors[i % colors.length] };
  // Confeti: un estallido desde el centro que cae. Escarcha: destellos por toda
  // la pantalla. Pétalos: caen desde arriba meciéndose.
  if (kind === "confeti") {
    return { ...base, x: w / 2 + between(-30, 30), y: h * 0.38, vx: between(-0.6, 0.6) * w, vy: between(-0.75, 0.05) * h, size: between(6, 11), spin: between(-9, 9) };
  }
  if (kind === "escarcha") {
    return { ...base, x: between(0, w), y: between(-0.05, 0.9) * h, vx: between(-10, 10), vy: between(20, 70), size: between(3, 8), spin: between(-2, 2) };
  }
  return { ...base, x: between(0, w), y: between(-0.45, 0.1) * h, vx: between(-25, 25), vy: between(0.28, 0.5) * h, size: between(8, 14), spin: between(-2.5, 2.5) };
}

function paint(ctx: CanvasRenderingContext2D, kind: Kind, p: Particle, t: number) {
  const s = p.size;
  ctx.fillStyle = p.color;
  ctx.beginPath();
  if (kind === "confeti") {
    ctx.rect(-s / 2, -s * 0.3, s, s * 0.6 * Math.abs(Math.cos(p.phase + t * 8)) + 1);
  } else if (kind === "escarcha") {
    ctx.globalAlpha *= 0.35 + 0.65 * Math.abs(Math.sin(p.phase + t * 7));
    ctx.moveTo(0, -s);
    ctx.quadraticCurveTo(0, 0, s, 0);
    ctx.quadraticCurveTo(0, 0, 0, s);
    ctx.quadraticCurveTo(0, 0, -s, 0);
    ctx.quadraticCurveTo(0, 0, 0, -s);
  } else {
    ctx.moveTo(0, -s);
    ctx.bezierCurveTo(s * 0.9, -s * 0.6, s * 0.6, s * 0.7, 0, s);
    ctx.bezierCurveTo(-s * 0.6, s * 0.7, -s * 0.9, -s * 0.6, 0, -s);
  }
  ctx.fill();
}

/**
 * Lo que pasa al abrir una notica por primera vez. Un lienzo encima de todo,
 * unos dos segundos, sin capturar toques ni pedir nada a la red. Quien lo usa
 * no lo monta cuando hay que reducir el movimiento.
 */
export function OpeningEffect({ effect, onDone, container }: { effect: Kind; onDone: () => void; container?: HTMLElement | null }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const done = useRef(onDone);
  useEffect(() => { done.current = onDone; }, [onDone]);

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    // Con 2 basta en un teléfono; más solo gasta batería.
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    el.width = w * dpr;
    el.height = h * dpr;
    const particles = Array.from({ length: COUNT[effect] }, (_, i) => spawn(effect, i, w, h));
    const start = performance.now();
    let last = start;
    let frame = requestAnimationFrame(function draw(now) {
      const t = Math.max(0, (now - start) / 1000);
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      if (t >= SECONDS) { done.current(); return; }
      for (const p of particles) {
        if (effect === "confeti") {
          p.vx *= 1 - 1.8 * dt;
          p.vy = p.vy * (1 - 1.8 * dt) + h * 0.9 * dt;
        }
        p.x += (p.vx + (effect === "petalos" ? Math.sin(p.phase + t * 3) * 45 : 0)) * dt;
        p.y += p.vy * dt;
        p.turn += p.spin * dt;
        ctx.save();
        ctx.globalAlpha = Math.min(1, (SECONDS - t) / FADE);
        ctx.translate(p.x, p.y);
        ctx.rotate(p.turn);
        paint(ctx, effect, p, t);
        ctx.restore();
      }
      frame = requestAnimationFrame(draw);
    });
    return () => cancelAnimationFrame(frame);
  }, [effect]);

  // En el body: ningún contenedor con transformaciones lo puede recortar.
  // Con un <dialog> modal hay que pintarlo dentro, o quedaría debajo de él.
  return createPortal(
    <canvas ref={canvas} aria-hidden="true" className="pointer-events-none fixed inset-0 z-[60] h-full w-full" data-testid="opening-effect" data-effect={effect} />,
    container ?? document.body,
  );
}
