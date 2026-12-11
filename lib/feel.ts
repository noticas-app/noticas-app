"use client";

/**
 * Retroalimentación sensorial opcional.
 * - Vibración: solo donde el navegador la soporta (Android/Chrome). Safari
 *   en iPhone no expone vibración a la web; allí simplemente no pasa nada.
 * - Sonido: sintetizado con Web Audio (sin archivos), apagado por defecto,
 *   solo se reproduce después de un toque de la persona.
 */
export type Feel = "tap" | "papel" | "doblar" | "sello" | "abrir";

const VIBRATION: Record<Feel, number | number[]> = {
  tap: 6,
  papel: 10,
  doblar: [10, 50, 14],
  sello: [4, 30, 18],
  abrir: 12,
};

function pref(name: "sound" | "haptics") {
  if (typeof document === "undefined") return false;
  return document.documentElement.dataset[name] === "on";
}

let ctx: AudioContext | null = null;
function audio() {
  if (typeof window === "undefined") return null;
  try {
    ctx ??= new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

/** Roce de papel: ruido filtrado con una envolvente corta. */
function rustle(a: AudioContext, at: number, dur = 0.16, freq = 2600, gain = 0.06) {
  const len = Math.floor(a.sampleRate * dur);
  const buf = a.createBuffer(1, len, a.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (0.6 + 0.4 * Math.sin(i / 90));
  const src = a.createBufferSource();
  src.buffer = buf;
  const bp = a.createBiquadFilter();
  bp.type = "bandpass"; bp.frequency.value = freq; bp.Q.value = 0.8;
  const g = a.createGain();
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(gain, at + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  src.connect(bp).connect(g).connect(a.destination);
  src.start(at); src.stop(at + dur + 0.02);
}

/** Golpecito sordo de sello. */
function thump(a: AudioContext, at: number) {
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = "sine";
  o.frequency.setValueAtTime(150, at);
  o.frequency.exponentialRampToValueAtTime(70, at + 0.09);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(0.12, at + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, at + 0.12);
  o.connect(g).connect(a.destination);
  o.start(at); o.stop(at + 0.14);
  rustle(a, at, 0.04, 1800, 0.03);
}

export function feel(kind: Feel) {
  if (pref("haptics") && typeof navigator !== "undefined" && "vibrate" in navigator) {
    try { navigator.vibrate(VIBRATION[kind]); } catch { /* sin soporte */ }
  }
  if (!pref("sound") || kind === "tap") return;
  const a = audio();
  if (!a) return;
  const t = a.currentTime + 0.01;
  if (kind === "papel" || kind === "abrir") rustle(a, t, kind === "abrir" ? 0.26 : 0.16);
  if (kind === "doblar") { rustle(a, t, 0.12, 3000); rustle(a, t + 0.16, 0.14, 2300); }
  if (kind === "sello") thump(a, t);
}
