import { z } from "zod";
import { INKS, STAMPS, NOTE_KINDS, OPENING_EFFECTS, PAPER_COLORS, PAPER_STYLES, NOTE_REACTIONS, SONG_REACTIONS } from "./types";
import { extractLink, isMusicUrl, linkProblem } from "./link";
import { DEDICATION_MESSAGE_MAX, playlistSong, SONG_COMMENT_MAX } from "./playlist";
import { CARD_BIRTHDAY_MIN, CARD_EXTRAS_MAX, CARD_EXTRA_LABEL_MAX, CARD_EXTRA_VALUE_MAX, CARD_FIELDS, cardFieldMax } from "./card";
import { COMMITMENT_CHANGE_MAX, COMMITMENT_DETAIL_MAX, COMMITMENT_TITLE_MAX } from "./commitments";
import { todayInBogota } from "./time";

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

// Una notica puede llevar CUALQUIER enlace https (una canción, un TikTok, un
// reel de Instagram, un artículo…), pero la columna sigue llamándose
// `notes.music_url` (y `memories.song_url`): fue una canción al principio y
// renombrarla no aporta nada. La base solo exige `^https://` y ≤ 500
// caracteres; las reglas de verdad (host público, sin credenciales ni puerto,
// sin IP ni localhost…) viven aquí, en `parseLink` (lib/link.ts), y no hace falta
// migración. Ver docs/DECISIONS.md.
export { isMusicUrl, isValidLink, linkProblem } from "./link";

const optionalText = (max: number) =>
  z
    .string()
    .transform(cleanText)
    .pipe(z.string().max(max))
    .transform((v) => (v.length ? v : null))
    .nullable()
    .optional()
    .transform((v) => v ?? null);

// El enlace de la notica (columna `music_url`): cualquier https válido.
const musicUrlSchema = z
  .string()
  .trim()
  .optional()
  .nullable()
  // El esquema se guarda en minúsculas: el teclado del teléfono suele escribir «Https://» y la columna
  // exige `^https://` (distingue mayúsculas), así que sin esto guardar fallaba con un error genérico.
  .transform((v) => (v ? v.replace(/^https:\/\//i, "https://") : null))
  // El motivo concreto (sin https, muy largo, espacios, dirección no permitida…) sale de `linkProblem`,
  // el mismo que muestran los formularios.
  .superRefine((v, ctx) => {
    const problem = v === null ? null : linkProblem(v);
    if (problem) ctx.addIssue({ code: "custom", message: problem });
  });

// Sending needs text or an image. Only the repository knows about images already
// stored with the note, so that rule lives there and in the database.
export const noteInputSchema = z
  .object({
    spaceId: z.uuid(),
    id: z.uuid().optional(),
    content: z.string().transform(cleanText).pipe(z.string().max(4000, "Tu notica es muy larga (máximo 4.000 caracteres).")),
    paperColor: z.enum(PAPER_COLORS),
    paperStyle: z.enum(PAPER_STYLES),
    ink: z.enum(INKS).default("grafito"),
    stamp: z.enum(STAMPS).default("ninguna"),
    openingEffect: z.enum(OPENING_EFFECTS).default("ninguno"),
    signed: z.boolean().default(true),
    kind: z.enum(NOTE_KINDS),
    envelopeTitle: optionalText(80),
    musicUrl: musicUrlSchema,
    scheduledAt: z.iso.datetime({ offset: true }).nullable().optional().transform((v) => v ?? null),
    parentNoteId: z.uuid().nullable().optional().transform((v) => v ?? null),
    send: z.boolean(),
  })
  .superRefine((v, ctx) => {
    if (v.send && v.kind === "abre_cuando" && !v.envelopeTitle)
      ctx.addIssue({ code: "custom", message: "Ponle un título al sobre: «Ábrelo cuando…»", path: ["envelopeTitle"] });
    if (v.scheduledAt && new Date(v.scheduledAt).getTime() > Date.now() + 366 * 24 * 3600e3)
      ctx.addIssue({ code: "custom", message: "Elige una fecha dentro del próximo año.", path: ["scheduledAt"] });
  });

/**
 * Editar una notica ya entregada: solo el texto y la canción, con los mismos
 * límites que al crearla. El texto puede quedar vacío solo si la notica tiene
 * una imagen: eso lo comprueban el repositorio y la base.
 */
export const noteEditSchema = z
  .object({
    spaceId: z.uuid(),
    id: z.uuid(),
    content: z
      .string()
      .transform(cleanText)
      .pipe(z.string().max(4000, "Tu notica es muy larga (máximo 4.000 caracteres).")),
    musicUrl: musicUrlSchema,
    // Un enlace guardado antes de las reglas actuales puede no pasar la validación: si no se toca, el
    // formulario manda `keepLink` y el enlace se deja como está (`musicUrl: undefined` = sin cambio).
    keepLink: z.boolean().optional(),
  })
  .transform(({ keepLink, ...rest }) => (keepLink ? { ...rest, musicUrl: undefined as string | null | undefined } : rest));

export const noteReactionSchema = z.enum(NOTE_REACTIONS).nullable();
export const songReactionSchema = z.enum(SONG_REACTIONS).nullable();

/** The playlist song being acted on. */
export const songTargetSchema = z.object({ spaceId: z.uuid(), source: z.enum(["dedication", "note"]), id: z.uuid() });

/** A song comment: a single line of up to 140 code points. Empty removes it (null). */
export const songCommentSchema = z
  .string()
  .nullable()
  .transform((v) => cleanText(v ?? "").replace(/\s*\n\s*/g, " "))
  .pipe(z.string().refine((v) => Array.from(v).length <= SONG_COMMENT_MAX, `El comentario puede tener hasta ${SONG_COMMENT_MAX} caracteres.`))
  .transform((v) => v || null);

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

/**
 * Dedicar una canción: un enlace de YouTube o Spotify y, si se quiere, un
 * mensaje corto. Del texto pegado se saca el primer enlace (lo que mandan los
 * botones de compartir, igual que en el editor de noticas) y se guarda su forma
 * canónica: ni parámetros de seguimiento ni lo que escribió la persona.
 */
export const dedicationSchema = z.object({
  spaceId: z.uuid(),
  musicUrl: z
    .string()
    .transform((v) => extractLink(v).trim().replace(/^https:\/\//i, "https://"))
    .pipe(
      z
        .string()
        .superRefine((v, ctx) => {
          const problem = v ? linkProblem(v) : "Pega el enlace de una canción de YouTube o Spotify.";
          if (problem) ctx.addIssue({ code: "custom", message: problem });
          else if (!playlistSong(v)) ctx.addIssue({ code: "custom", message: "Solo se pueden dedicar canciones de YouTube o Spotify." });
        })
        .transform((v) => playlistSong(v)?.openUrl ?? v),
    ),
  message: z
    .string()
    .transform((v) => cleanText(v).replace(/\s*\n\s*/g, " "))
    .pipe(z.string().refine((v) => Array.from(v).length <= DEDICATION_MESSAGE_MAX, `El mensaje puede tener hasta ${DEDICATION_MESSAGE_MAX} caracteres.`))
    .transform((v) => (v.length ? v : null))
    .nullable()
    .optional()
    .transform((v) => v ?? null),
});

// ------------------------------------------------- Compromisos y Nosotros

/** Se cuentan puntos de código, como char_length en la base: un emoji vale uno. */
const fits = (value: string, max: number) => Array.from(value).length <= max;
const oneLine = (value: string) => cleanText(value).replace(/\s*\n\s*/g, " ");

const commitmentTitle = z
  .string()
  .transform(oneLine)
  .pipe(
    z.string()
      .min(1, "Ponle un título corto al compromiso.")
      .refine((v) => fits(v, COMMITMENT_TITLE_MAX), `El título puede tener hasta ${COMMITMENT_TITLE_MAX} caracteres.`),
  );

const commitmentDetail = z
  .string()
  .transform(cleanText)
  .pipe(z.string().refine((v) => fits(v, COMMITMENT_DETAIL_MAX), `El detalle puede tener hasta ${COMMITMENT_DETAIL_MAX} caracteres.`))
  .transform((v) => (v.length ? v : null))
  .nullable()
  .optional()
  .transform((v) => v ?? null);

const revision = z.int().positive();

export const commitmentSchema = z.object({ spaceId: z.uuid(), title: commitmentTitle, detail: commitmentDetail });
export const commitmentEditSchema = z.object({
  id: z.uuid(), revision, requestRevision: z.int().nonnegative(), title: commitmentTitle, detail: commitmentDetail,
});
export const commitmentSignSchema = z.object({ id: z.uuid(), revision });
export const commitmentChangeSchema = z.object({
  id: z.uuid(),
  revision,
  message: z
    .string()
    .transform(cleanText)
    .pipe(
      z.string()
        .min(1, "Cuenta qué cambiarías.")
        .refine((v) => fits(v, COMMITMENT_CHANGE_MAX), `El mensaje puede tener hasta ${COMMITMENT_CHANGE_MAX} caracteres.`),
    ),
});

const cardExtras = z.array(z.object({ label: z.string().max(400), value: z.string().max(1000) })).max(50).nullable().optional();
const cleanExtras = (list: { label: string; value: string }[]) =>
  list.map((e) => ({ label: oneLine(e.label), value: cleanText(e.value) })).filter((e) => e.label || e.value);

/**
 * Una parte de la ficha: solo claves conocidas, cada una con su medida (vacío la
 * quita), y la lista completa de lo inventado si se editó, junto con la que
 * había al abrir.
 */
export const profileCardSchema = z
  .object({
    spaceId: z.uuid(),
    fields: z.record(z.string(), z.string().max(4000)).default({}),
    extras: cardExtras,
    extrasBase: cardExtras,
  })
  .transform((input, ctx) => {
    const fail = (message: string) => { ctx.addIssue({ code: "custom", message }); };
    const fields: Record<string, string> = {};
    for (const [key, raw] of Object.entries(input.fields)) {
      const spec = CARD_FIELDS.get(key);
      if (!spec) { fail("Ese dato no existe en la ficha."); continue; }
      const value = spec.long ? cleanText(raw) : oneLine(raw);
      if (spec.date) {
        if (value && !(z.iso.date().safeParse(value).success && value >= CARD_BIRTHDAY_MIN && value <= todayInBogota())) {
          fail("Revisa la fecha de cumpleaños.");
        }
      } else if (!fits(value, cardFieldMax(spec))) {
        fail(`«${spec.label}» puede tener hasta ${cardFieldMax(spec)} caracteres.`);
      }
      fields[key] = value;
    }
    let extras: { label: string; value: string }[] | null = null;
    if (input.extras) {
      extras = cleanExtras(input.extras);
      if (extras.some((e) => !e.label || !e.value)) fail("Completa el nombre y la respuesta de cada dato tuyo.");
      if (extras.length > CARD_EXTRAS_MAX) fail(`Puedes agregar hasta ${CARD_EXTRAS_MAX} datos tuyos.`);
      if (extras.some((e) => !fits(e.label, CARD_EXTRA_LABEL_MAX))) fail(`El nombre puede tener hasta ${CARD_EXTRA_LABEL_MAX} caracteres.`);
      if (extras.some((e) => !fits(e.value, CARD_EXTRA_VALUE_MAX))) fail(`La respuesta puede tener hasta ${CARD_EXTRA_VALUE_MAX} caracteres.`);
    }
    return { spaceId: input.spaceId, fields, extras, extrasBase: input.extrasBase ? cleanExtras(input.extrasBase) : null };
  });
