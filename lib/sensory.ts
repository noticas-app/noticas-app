/**
 * Preferencias sensoriales de cada dispositivo: movimiento, sonido,
 * ambientación por hora, decoración y vista de las noticas. Se guardan en
 * una cookie (no son datos personales sensibles) para que el servidor pinte
 * la página ya con ellas, sin parpadeos.
 */
export const SENSORY_COOKIE = "noticas_sentidos";

export type SensoryPrefs = {
  /** "sistema" respeta la configuración del teléfono; "calma" reduce el movimiento siempre. */
  motion: "sistema" | "calma";
  sound: boolean;
  haptics: boolean;
  ambient: boolean;
  decor: boolean;
  view: "mural" | "lista";
  /** Mostrar la colección de vales de cariño. */
  vales: boolean;
};

export const DEFAULT_SENSORY: SensoryPrefs = {
  motion: "sistema", sound: false, haptics: true, ambient: true, decor: true, view: "mural", vales: true,
};

export function parseSensory(raw: string | undefined | null): SensoryPrefs {
  if (!raw) return DEFAULT_SENSORY;
  try {
    const v = JSON.parse(raw) as Partial<SensoryPrefs>;
    return {
      motion: v.motion === "calma" ? "calma" : "sistema",
      sound: v.sound === true,
      haptics: v.haptics !== false,
      ambient: v.ambient !== false,
      decor: v.decor !== false,
      view: v.view === "lista" ? "lista" : "mural",
      vales: v.vales !== false,
    };
  } catch {
    return DEFAULT_SENSORY;
  }
}

export type Ambient = "amanecer" | "dia" | "atardecer" | "luna";

export const AMBIENT_LABEL: Record<Ambient, string> = {
  amanecer: "Amanecer",
  dia: "De día",
  atardecer: "Atardecer",
  luna: "Bajo la luna",
};

/** Hora de Bogotá (UTC−5 fijo, sin horario de verano). */
export function bogotaMinutes(now = new Date()) {
  const m = (now.getUTCHours() * 60 + now.getUTCMinutes() - 5 * 60 + 24 * 60) % (24 * 60);
  return m;
}

/** 5:00–8:30 amanecer · 8:30–17:00 día · 17:00–19:00 atardecer · resto bajo la luna. */
export function ambientAt(now = new Date()): Ambient {
  const m = bogotaMinutes(now);
  if (m >= 300 && m < 510) return "amanecer";
  if (m >= 510 && m < 1020) return "dia";
  if (m >= 1020 && m < 1140) return "atardecer";
  return "luna";
}
