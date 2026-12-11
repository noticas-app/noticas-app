import { z } from "zod";
import { INKS, STAMPS, NOTE_KINDS, PAPER_COLORS, PAPER_STYLES, REACTIONS } from "./types";

// Quita caracteres de control (salvo saltos de línea y tabulaciones),
// normaliza Unicode y recorta. React ya escapa el HTML al renderizar;
// nunca usamos dangerouslySetInnerHTML.
export function cleanText(value: string): string {
  return value
    .normalize("NFC")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F‪-‮⁦-⁩]/g, "")
    .replace(/\r\n?/g, "\n")
    .replace(/\n{4,}/g, "\n\n\n")
    .trim();
}

// Un enlace válido no siempre se puede incrustar: lib/song.ts (`parseSong`) solo
// reconoce videos y listas de YouTube y pistas, álbumes, listas, episodios,
// podcasts y artistas de open.spotify.com. Lo demás (canales, búsquedas,
// spotify.link, ids mal formados, Apple Music, Deezer, SoundCloud…) se acepta
// aquí y se queda con el enlace externo de siempre. Es una brecha intencional.
const MUSIC_HOSTS = [
  "open.spotify.com",
  "spotify.link",
  "music.apple.com",
  "www.youtube.com",
  "youtube.com",
  "music.youtube.com",
  "m.youtube.com",
  "youtu.be",
  "www.deezer.com",
  "deezer.com",
  "deezer.page.link",
  "soundcloud.com",
  "on.soundcloud.com",
];

export function isMusicUrl(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === "https:" && MUSIC_HOSTS.includes(u.hostname) && value.length <= 500;
  } catch {
    return false;
  }
}

const optionalText = (max: number) =>
  z
    .string()
    .transform(cleanText)
    .pipe(z.string().max(max))
    .transform((v) => (v.length ? v : null))
    .nullable()
    .optional()
    .transform((v) => v ?? null);

const musicUrlSchema = z
  .string()
  .trim()
  .optional()
  .nullable()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || isMusicUrl(v), "Ese enlace no parece de Spotify, Apple Music, YouTube, Deezer o SoundCloud.");

export const noteInputSchema = z
  .object({
    spaceId: z.uuid(),
    id: z.uuid().optional(),
    content: z.string().transform(cleanText).pipe(z.string().max(4000, "Tu notica es muy larga (máximo 4.000 caracteres).")),
    paperColor: z.enum(PAPER_COLORS),
    paperStyle: z.enum(PAPER_STYLES),
    ink: z.enum(INKS).default("grafito"),
    stamp: z.enum(STAMPS).default("ninguna"),
    signed: z.boolean().default(true),
    kind: z.enum(NOTE_KINDS),
    envelopeTitle: optionalText(80),
    musicUrl: musicUrlSchema,
    scheduledAt: z.iso.datetime({ offset: true }).nullable().optional().transform((v) => v ?? null),
    parentNoteId: z.uuid().nullable().optional().transform((v) => v ?? null),
    send: z.boolean(),
  })
  .superRefine((v, ctx) => {
    if (v.send && v.content.length === 0) ctx.addIssue({ code: "custom", message: "Escribe algo antes de dejarla.", path: ["content"] });
    if (v.send && v.kind === "abre_cuando" && !v.envelopeTitle)
      ctx.addIssue({ code: "custom", message: "Ponle un título al sobre: «Ábrelo cuando…»", path: ["envelopeTitle"] });
    if (v.scheduledAt && new Date(v.scheduledAt).getTime() > Date.now() + 366 * 24 * 3600e3)
      ctx.addIssue({ code: "custom", message: "Elige una fecha dentro del próximo año.", path: ["scheduledAt"] });
  });

/**
 * Editar una notica ya entregada: solo el texto y la canción, con los mismos
 * límites que al crearla. Una notica enviada no puede quedar vacía.
 */
export const noteEditSchema = z.object({
  spaceId: z.uuid(),
  id: z.uuid(),
  content: z
    .string()
    .transform(cleanText)
    .pipe(z.string().min(1, "Escribe algo antes de guardar.").max(4000, "Tu notica es muy larga (máximo 4.000 caracteres).")),
  musicUrl: musicUrlSchema,
});

export const reactionSchema = z.enum(REACTIONS).nullable();

export const memorySchema = z.object({
  spaceId: z.uuid(),
  title: z.string().transform(cleanText).pipe(z.string().min(1, "Ponle un nombre al recuerdo.").max(80)),
  description: optionalText(2000),
  anecdote: optionalText(2000),
  memoryDate: z.iso.date().nullable().optional().transform((v) => v ?? null),
  songUrl: z
    .string()
    .trim()
    .optional()
    .nullable()
    .transform((v) => (v ? v : null))
    .refine((v) => v === null || isMusicUrl(v), "Ese enlace no parece de una plataforma de música."),
  noteId: z.uuid().nullable().optional().transform((v) => v ?? null),
});

export const planSchema = z.string().transform(cleanText).pipe(z.string().min(1).max(200));
export const displayNameSchema = z.string().transform(cleanText).pipe(z.string().min(1).max(40));

// Imágenes: se valida el tipo real por la firma del archivo, no por la extensión.
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
export function sniffImage(bytes: Uint8Array): "image/jpeg" | "image/png" | "image/webp" | null {
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (
    bytes.length > 12 &&
    String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" &&
    String.fromCharCode(...bytes.slice(8, 12)) === "WEBP"
  )
    return "image/webp";
  return null;
}

/**
 * Firma: un único trazo SVG con solo M, L, Q y números, en un lienzo de
 * 300 × 100. Se reconstruye desde los números para no guardar nada más.
 */
export function cleanSignaturePath(raw: string): string | null {
  const tokens = raw.trim().match(/[MLQ]|-?\d+(?:\.\d+)?/g);
  if (!tokens || tokens[0] !== "M") return null;
  const out: string[] = [];
  for (const t of tokens) {
    if (t === "M" || t === "L" || t === "Q") { out.push(t); continue; }
    const n = Math.round(Math.min(320, Math.max(-20, Number(t))) * 10) / 10;
    out.push(String(n));
  }
  const path = out.join(" ");
  if (path.length < 4 || path.length > 8000 || !/^[MLQ0-9 .,-]+$/.test(path)) return null;
  return path;
}

export const voucherSchema = z.object({
  title: z.string().transform(cleanText).pipe(z.string().min(1, "Ponle un nombre al vale.").max(60, "Máximo 60 caracteres.")),
  detail: optionalText(240),
  paperColor: z.enum(PAPER_COLORS),
  stamp: z.enum(STAMPS),
});
