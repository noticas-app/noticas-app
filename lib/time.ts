// Fechas presentadas en America/Bogota. Colombia no usa horario de
// verano (UTC−5 todo el año), lo que permite convertir horas locales a
// UTC con un desfase fijo de forma segura.
export const TZ = "America/Bogota";
const OFFSET = "-05:00";

const dateFmt = new Intl.DateTimeFormat("es-CO", { timeZone: TZ, day: "numeric", month: "long" });
const dateYearFmt = new Intl.DateTimeFormat("es-CO", { timeZone: TZ, day: "numeric", month: "long", year: "numeric" });
const timeFmt = new Intl.DateTimeFormat("es-CO", { timeZone: TZ, hour: "numeric", minute: "2-digit", hour12: true });
const weekdayFmt = new Intl.DateTimeFormat("es-CO", { timeZone: TZ, weekday: "long" });
const partsFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });

export function bogotaParts(d: Date = new Date()) {
  const p = Object.fromEntries(partsFmt.formatToParts(d).map((x) => [x.type, x.value]));
  return { y: Number(p.year), m: Number(p.month), d: Number(p.day), h: Number(p.hour) % 24, min: Number(p.minute) };
}

function dayKey(d: Date) {
  const p = bogotaParts(d);
  return Date.UTC(p.y, p.m - 1, p.d);
}

export function formatTime(iso: string) {
  return timeFmt.format(new Date(iso)).replace(/\s/g, " ");
}

/** «hoy, 7:12 p. m.», «ayer», «el martes», «3 de diciembre». */
export function formatWhen(iso: string, now: Date = new Date()) {
  const d = new Date(iso);
  const diff = Math.round((dayKey(d) - dayKey(now)) / 86400000);
  if (diff === 0) return `hoy, ${formatTime(iso)}`;
  if (diff === -1) return `ayer, ${formatTime(iso)}`;
  if (diff === 1) return `mañana, ${formatTime(iso)}`;
  if (diff > 1 && diff < 7) return `el ${weekdayFmt.format(d)}, ${formatTime(iso)}`;
  if (diff < -1 && diff > -7) return `el ${weekdayFmt.format(d)}`;
  return bogotaParts(d).y === bogotaParts(now).y ? dateFmt.format(d) : dateYearFmt.format(d);
}

const dayNumFmt = new Intl.DateTimeFormat("es-CO", { timeZone: TZ, day: "numeric" });
const monthShortFmt = new Intl.DateTimeFormat("es-CO", { timeZone: TZ, month: "short" });

/** «11 dic, 3:20 p. m.» (con el año si no es el actual), para textos de ayuda y títulos. */
export function formatStamp(iso: string, now: Date = new Date()) {
  const d = new Date(iso);
  const month = monthShortFmt.format(d).replace(".", "");
  const year = bogotaParts(d).y === bogotaParts(now).y ? "" : ` ${bogotaParts(d).y}`;
  return `${dayNumFmt.format(d)} ${month}${year}, ${formatTime(iso)}`;
}

export function formatLongDate(iso: string) {
  return dateYearFmt.format(new Date(iso));
}

/** «Faltan 2 d 4 h», «Faltan 4 h 12 min», «Faltan 45 s»: más fino a medida que se acerca. */
export function formatRemaining(ms: number) {
  const total = Math.ceil(ms / 1000);
  if (total <= 0) return "Ya casi se abre";
  const d = Math.floor(total / 86400);
  const h = Math.floor((total % 86400) / 3600);
  const min = Math.floor((total % 3600) / 60);
  const units: [number, string][] = d ? [[d, "d"], [h, "h"]] : h ? [[h, "h"], [min, "min"]] : [[min, "min"], [total % 60, "s"]];
  const shown = units.filter(([n]) => n > 0);
  return `${shown[0][0] === 1 ? "Falta" : "Faltan"} ${shown.map(([n, unit]) => `${n} ${unit}`).join(" ")}`;
}

export function formatDateOnly(date: string) {
  return dateYearFmt.format(new Date(`${date}T12:00:00${OFFSET}`));
}

export function greeting(name: string, now: Date = new Date()) {
  const h = bogotaParts(now).h;
  if (h >= 5 && h < 12) return `Buenos días, ${name}.`;
  if (h >= 12 && h < 19) return `Buenas tardes, ${name}.`;
  return `Hola, ${name}.`;
}

/** Hora local de Bogotá (yyyy-mm-dd, hh:mm) → ISO con desfase. */
export function bogotaLocalToIso(date: string, time: string) {
  return new Date(`${date}T${time}:00${OFFSET}`).toISOString();
}

function addDays(p: { y: number; m: number; d: number }, n: number) {
  const t = new Date(Date.UTC(p.y, p.m - 1, p.d + n));
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, "0")}-${String(t.getUTCDate()).padStart(2, "0")}`;
}

export type SchedulePreset = "ahora" | "despiertes" | "manana" | "termine_dia";

export const SCHEDULE_LABEL: Record<SchedulePreset, string> = {
  ahora: "Ahora",
  despiertes: "Para cuando despiertes",
  manana: "Para mañana",
  termine_dia: "Para cuando termine tu día",
};

export function presetToIso(preset: SchedulePreset, now: Date = new Date()): string | null {
  const p = bogotaParts(now);
  const today = addDays(p, 0);
  const tomorrow = addDays(p, 1);
  switch (preset) {
    case "ahora":
      return null;
    case "despiertes":
      return bogotaLocalToIso(p.h < 6 ? today : tomorrow, "06:30");
    case "manana":
      return bogotaLocalToIso(tomorrow, "09:00");
    case "termine_dia":
      return bogotaLocalToIso(p.h < 20 ? today : tomorrow, "21:00");
  }
}

export function todayInBogota() {
  return addDays(bogotaParts(), 0);
}

/** El instante (ISO) en que empezó en Bogotá el día de `now`. */
export function startOfDayInBogota(now: Date = new Date()) {
  return bogotaLocalToIso(addDays(bogotaParts(now), 0), "00:00");
}

/** «1 vez», «3 veces». */
export function formatTimes(n: number) {
  return n === 1 ? "1 vez" : `${n} veces`;
}

export function isoToBogotaInputs(iso: string) {
  const p = bogotaParts(new Date(iso));
  return { date: addDays(p, 0), time: `${String(p.h).padStart(2, "0")}:${String(p.min).padStart(2, "0")}` };
}
