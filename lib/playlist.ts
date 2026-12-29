import { parseSong, type Song } from "./song";
import { SONG_REACTIONS, type PlaylistEntry, type PlaylistNews, type PlaylistPage, type SongFeedback, type SongReactionKind, type SongResponses } from "./types";

/**
 * «Nuestra playlist»: las reglas de qué canciones salen y cómo se juntan. Es la
 * misma lógica que `space_playlist()` en la base (supabase/migrations/
 * 20261221000000_dedicatorias.sql): la vista previa la usa tal cual y el
 * repositorio de Supabase vuelve a pasar por aquí lo que devuelve la base.
 * Sin dependencias del servidor: sirve en navegador, servidor y pruebas.
 */

/** Cuántas canciones se muestran de entrada y cuántas más trae cada «Ver más». */
export const PLAYLIST_PAGE = 100;
/** Lo más que se muestra de una vez (el tope de dedicatorias por espacio). */
export const PLAYLIST_MAX = 500;
/** Lo más que devuelve `space_playlist()` (el doble de lo que se muestra, ver `playlistFetchSize`). */
export const PLAYLIST_FETCH_MAX = 1000;
/** Largo máximo del mensaje de una dedicatoria y de lo que se muestra de una notica. */
export const DEDICATION_MESSAGE_MAX = 140;
/** Maximum length of a song comment (same as the database). */
export const SONG_COMMENT_MAX = 140;

/**
 * Cuántas canciones mostrar: el valor que pide la página (`?mostrar=`), entero y
 * entre una página y el máximo, en pasos de una página. Cualquier otra cosa vale una página.
 */
export function playlistLimit(value: unknown): number {
  const n = typeof value === "string" && /^\d{1,5}$/.test(value) ? Number(value) : PLAYLIST_PAGE;
  return Math.min(Math.max(Math.floor(n / PLAYLIST_PAGE) * PLAYLIST_PAGE, PLAYLIST_PAGE), PLAYLIST_MAX);
}

/**
 * Cuántas filas se piden a la base para mostrar `limit`: el doble, acotado. La
 * base solo descarta por el host del enlace; un enlace de YouTube o Spotify que
 * no se puede incrustar (un canal, un usuario…) se descarta aquí, y no debe
 * comerse el cupo de lo que sí se muestra.
 */
export function playlistFetchSize(limit: number): number {
  return Math.min(Math.max(Math.floor(limit) || PLAYLIST_PAGE, 1), PLAYLIST_MAX) * 2;
}

/** Los «caracteres» de la lista son puntos de código, como `char_length`/`left` en la base: un emoji cuenta uno y no se parte. */
export function clipCodePoints(text: string, max: number): string {
  const points = Array.from(text);
  return points.length > max ? points.slice(0, max).join("") : text;
}

/** El filtro grueso de la base (`space_playlist()` y la tabla): https y host de YouTube o Spotify. */
const SONG_HOST = /^https:\/\/((www\.|m\.|music\.)?youtube\.com|youtu\.be|open\.spotify\.com)\//i;

/**
 * La canción de un enlace, solo si es de YouTube o Spotify y se puede incrustar.
 * Un TikTok, un enlace de otra plataforma o un canal de YouTube no es una
 * canción de la playlist.
 */
export function playlistSong(url: string | null | undefined): Song | null {
  if (!url) return null;
  const song = parseSong(url);
  return song && (song.provider === "youtube" || song.provider === "spotify") ? song : null;
}

/**
 * El inicio del texto de una notica, en una sola línea y de hasta 140 puntos de
 * código (null si no hay texto). Igual que en la base, salvo espacios
 * exóticos (p. ej. el espacio de no separación), que solo `\s` de JavaScript junta.
 */
export function noteMessage(content: string): string | null {
  const line = content.replace(/\s+/g, " ").trim();
  if (!line) return null;
  return Array.from(line).length > DEDICATION_MESSAGE_MAX ? `${clipCodePoints(line, DEDICATION_MESSAGE_MAX - 1).trimEnd()}…` : line;
}

/** Lo que la playlist necesita saber de una notica. */
export type PlaylistNote = {
  id: string;
  authorId: string;
  recipientId: string;
  content: string;
  musicUrl: string | null;
  status: "draft" | "sent";
  deliveredAt: string | null;
};

/**
 * Las canciones de las noticas que `meId` ya puede ver. Solo salen las que:
 *  - ya se entregaron (ni borradores ni programadas, tampoco para quien las escribió);
 *  - llevan un enlace de YouTube o Spotify (como en la base; que se pueda incrustar lo decide `playlistFromRows`);
 *  - son de `meId` (las que escribió), o son para `meId` y ya las abrió
 *    (`opened`): una recibida sin abrir no adelanta su canción ni su texto.
 * Lo ajeno (ni autor ni destinatario) no sale nunca.
 */
export function notePlaylistEntries(notes: PlaylistNote[], meId: string, opened: ReadonlySet<string>, now = Date.now()): PlaylistEntry[] {
  const entries: PlaylistEntry[] = [];
  for (const n of notes) {
    if (n.status !== "sent" || !n.deliveredAt || new Date(n.deliveredAt).getTime() > now) continue;
    if (!n.musicUrl || !SONG_HOST.test(n.musicUrl)) continue;
    const mine = n.authorId === meId;
    if (!mine && !(n.recipientId === meId && opened.has(n.id))) continue;
    entries.push({
      id: n.id, source: "note", noteId: n.id, authorId: n.authorId, musicUrl: n.musicUrl!,
      message: noteMessage(n.content), at: n.deliveredAt,
    });
  }
  return entries;
}

/** Un instante con la precisión de la base: milisegundos y los microsegundos que sobran. */
function instant(iso: string): [number, number] {
  const fraction = /\.(\d+)/.exec(iso)?.[1] ?? "";
  return [new Date(iso).getTime(), Number(fraction.padEnd(6, "0").slice(3, 6))];
}

/**
 * Lo más nuevo primero; a igual instante (al microsegundo), por id. Es el mismo
 * orden de `order by created_at desc, id` en la base: los ids son uuid en
 * minúsculas, que se ordenan igual como texto y como bytes.
 */
function newestFirst(a: { id: string; at: string }, b: { id: string; at: string }) {
  const [am, au] = instant(a.at);
  const [bm, bu] = instant(b.at);
  return bm - am || bu - au || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/** Una fila de `space_playlist()`. */
export type PlaylistRow = {
  source: string;
  id: string;
  note_id: string | null;
  author_id: string;
  music_url: string;
  message: string | null;
  created_at: string;
};

/**
 * Lo que devolvería `space_playlist()` para estas entradas ya visibles: las más
 * nuevas, tantas como `playlistFetchSize(limit)`. La vista previa pasa por aquí
 * y luego por `playlistFromRows`, igual que el repositorio de Supabase.
 */
export function playlistRowsFor(entries: PlaylistEntry[], limit: number): PlaylistRow[] {
  return entries
    .filter((e) => SONG_HOST.test(e.musicUrl))
    .sort((a, b) => newestFirst(a, b))
    .slice(0, playlistFetchSize(limit))
    .map((e) => ({
      source: e.source, id: e.id, note_id: e.noteId, author_id: e.authorId, music_url: e.musicUrl, message: e.message, created_at: e.at,
    }));
}

/**
 * Las filas que devuelve la base, como una página de la lista. La base ya aplicó
 * las reglas de quién ve qué; aquí se descarta, por si acaso, lo que no sea una
 * canción de YouTube o Spotify que se pueda incrustar o venga con una forma
 * inesperada, se ordena y se recorta a lo pedido. `more` dice que puede haber
 * más (sobraron canciones, o la base devolvió todo lo que se le pidió).
 */
export function playlistFromRows(rows: PlaylistRow[] | null | undefined, limit = PLAYLIST_PAGE): PlaylistPage {
  const size = Math.min(Math.max(Math.floor(limit) || PLAYLIST_PAGE, 1), PLAYLIST_MAX);
  const list = rows ?? [];
  const songs: PlaylistEntry[] = [];
  for (const r of list) {
    if (r.source !== "dedication" && r.source !== "note") continue;
    if (typeof r.id !== "string" || typeof r.author_id !== "string" || typeof r.music_url !== "string" || typeof r.created_at !== "string") continue;
    if (Number.isNaN(new Date(r.created_at).getTime()) || !playlistSong(r.music_url)) continue;
    songs.push({
      id: r.id, source: r.source, noteId: r.source === "note" ? (r.note_id ?? r.id) : null, authorId: r.author_id,
      musicUrl: r.music_url,
      message: typeof r.message === "string" && r.message ? clipCodePoints(r.message, DEDICATION_MESSAGE_MAX) : null,
      at: r.created_at,
    });
  }
  songs.sort(newestFirst);
  return { entries: songs.slice(0, size), more: songs.length > size || list.length >= playlistFetchSize(size) };
}

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

/** The `song_responses()` result, dropping malformed entries. Null if it cannot be understood. */
export function songResponsesFromJson(data: unknown): SongResponses | null {
  const body = record(data);
  if (!body || !Array.isArray(body.feedback) || !Array.isArray(body.heard)) return null;
  const feedback: SongFeedback[] = [];
  for (const item of body.feedback) {
    const f = record(item);
    if (!f || (f.source !== "dedication" && f.source !== "note") || typeof f.song_id !== "string" || typeof f.user_id !== "string") continue;
    const reaction = SONG_REACTIONS.includes(f.reaction as SongReactionKind) ? (f.reaction as SongReactionKind) : null;
    const comment = typeof f.comment === "string" && f.comment ? clipCodePoints(f.comment, SONG_COMMENT_MAX) : null;
    if (reaction || comment) feedback.push({ source: f.source, songId: f.song_id, userId: f.user_id, reaction, comment });
  }
  return { feedback, heard: body.heard.filter((id): id is string => typeof id === "string") };
}

/** The `playlist_news()` result. Null if it cannot be understood: never a made-up count. */
export function playlistNewsFromJson(data: unknown): PlaylistNews | null {
  const body = record(data);
  const count = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null);
  const newSongs = count(body?.new_songs);
  const newReplies = count(body?.new_replies);
  return newSongs === null || newReplies === null || typeof body?.checked_at !== "string" ? null : { newSongs, newReplies, checkedAt: body.checked_at };
}
