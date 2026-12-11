/**
 * Canciones en una notica: reconoce enlaces de YouTube y Spotify, deriva la
 * dirección del reproductor incrustado y valida lo que devuelve oEmbed.
 *
 * Seguridad: nada de lo que se construye aquí usa el texto de la persona
 * tal cual. Se analiza la URL de forma estricta (https, sin credenciales ni
 * puerto, host de una lista cerrada) y las direcciones del reproductor y de
 * oEmbed se arman SOLO a partir del tipo y del id ya validados con regex.
 * Sin dependencias: se usa en el navegador, en el servidor y en las pruebas.
 */

export type SongProvider = "youtube" | "spotify";

export type Song = {
  provider: SongProvider;
  /** video | playlist (YouTube); track | album | playlist | episode | show | artist (Spotify). */
  kind: string;
  id: string;
  /** Identifica la canción (no la URL escrita): sirve para casar metadatos con su enlace. */
  key: string;
  /** Dirección del reproductor incrustado (YouTube sin cookies). */
  embedUrl: string;
  /** Dirección canónica para abrirla en la plataforma. */
  openUrl: string;
  /** Consulta oEmbed (solo hosts de la lista cerrada). */
  oembedUrl: string;
};

export type SongMeta = {
  key: string;
  title: string;
  author: string | null;
  thumbnail: { src: string; width: number; height: number } | null;
};

export const SONG_PROVIDER_NAME: Record<SongProvider, string> = { youtube: "YouTube", spotify: "Spotify" };

/** Orígenes de los reproductores: deben coincidir con `frame-src` en next.config.ts. */
export const YOUTUBE_EMBED_ORIGIN = "https://www.youtube-nocookie.com";
export const SPOTIFY_EMBED_ORIGIN = "https://open.spotify.com";

/**
 * Miniaturas que aceptamos de oEmbed. Es la misma lista (host y ruta) que
 * `images.remotePatterns` en next.config.ts: una miniatura fuera de ella nunca
 * llega a next/image. Hay una prueba que las mantiene alineadas.
 */
export const THUMBNAIL_RULES: Record<SongProvider, { host: string; subdomains?: boolean; path: string }[]> = {
  youtube: [
    { host: "i.ytimg.com", path: "/vi/" },
    { host: "i.ytimg.com", path: "/vi_webp/" },
  ],
  spotify: [
    { host: "i.scdn.co", path: "/image/" },
    { host: "mosaic.scdn.co", path: "/" },
    { host: "spotifycdn.com", subdomains: true, path: "/image/" },
  ],
};

const MAX_URL = 500;
// m.youtube.com es lo que pegan los iPhone; las direcciones del reproductor y de oEmbed siempre salen del host canónico.
const YOUTUBE_HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com"]);
const YOUTUBE_VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_LIST_ID = /^[A-Za-z0-9_-]{10,64}$/;
const SPOTIFY_ID = /^[A-Za-z0-9]{22}$/;
const SPOTIFY_INTL = /^intl-[a-z]{2}$/;
const SPOTIFY_TYPES = new Set(["track", "album", "playlist", "episode", "show", "artist"]);

/** https, sin credenciales ni puerto. Devuelve la URL ya normalizada (host en minúsculas) o null. */
function strictUrl(raw: unknown): URL | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  if (!value || value.length > MAX_URL) return null;
  let u: URL;
  try {
    u = new URL(value);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.username || u.password || u.port) return null;
  return u;
}

/** Segmentos del path sin la barra final: "/watch/" → ["watch"]; "//x" deja un segmento vacío (inválido). */
function segments(u: URL): string[] {
  let p = u.pathname;
  if (p.length > 1 && p.endsWith("/")) p = p.slice(0, -1);
  return p.split("/").slice(1);
}

function youtubeSong(kind: "video" | "playlist", id: string): Song {
  const openUrl = kind === "video" ? `https://www.youtube.com/watch?v=${id}` : `https://www.youtube.com/playlist?list=${id}`;
  return {
    provider: "youtube",
    kind,
    id,
    key: `youtube:${kind}:${id}`,
    embedUrl: kind === "video" ? `${YOUTUBE_EMBED_ORIGIN}/embed/${id}` : `${YOUTUBE_EMBED_ORIGIN}/embed/videoseries?list=${id}`,
    openUrl,
    oembedUrl: `https://www.youtube.com/oembed?url=${encodeURIComponent(openUrl)}&format=json`,
  };
}

function parseYouTube(u: URL): Song | null {
  const parts = segments(u);
  if (u.hostname === "youtu.be") {
    return parts.length === 1 && YOUTUBE_VIDEO_ID.test(parts[0]) ? youtubeSong("video", parts[0]) : null;
  }
  if (!YOUTUBE_HOSTS.has(u.hostname)) return null;
  const music = u.hostname === "music.youtube.com";
  const list = u.searchParams.get("list");

  if (parts.length === 1 && parts[0] === "watch") {
    // Si trae `v` es ese video (aunque traiga también una lista); sin `v`, la lista.
    if (u.searchParams.has("v")) {
      const v = u.searchParams.get("v") ?? "";
      return YOUTUBE_VIDEO_ID.test(v) ? youtubeSong("video", v) : null;
    }
    return list && YOUTUBE_LIST_ID.test(list) ? youtubeSong("playlist", list) : null;
  }
  if (parts.length === 1 && parts[0] === "playlist") {
    return list && YOUTUBE_LIST_ID.test(list) ? youtubeSong("playlist", list) : null;
  }
  if (music) return null;
  // «videoseries» también tiene 11 letras: se descarta antes de tratarlo como id de video.
  if (parts.length === 2 && parts[0] === "embed" && parts[1] === "videoseries") {
    return list && YOUTUBE_LIST_ID.test(list) ? youtubeSong("playlist", list) : null;
  }
  if (parts.length === 2 && ["shorts", "embed", "live"].includes(parts[0]) && YOUTUBE_VIDEO_ID.test(parts[1])) {
    return youtubeSong("video", parts[1]);
  }
  return null;
}

function parseSpotify(u: URL): Song | null {
  if (u.hostname !== "open.spotify.com") return null;
  const parts = segments(u);
  if (parts.length > 0 && SPOTIFY_INTL.test(parts[0])) parts.shift();
  if (parts.length !== 2) return null;
  const [kind, id] = parts;
  if (!SPOTIFY_TYPES.has(kind) || !SPOTIFY_ID.test(id)) return null;
  const openUrl = `https://open.spotify.com/${kind}/${id}`;
  return {
    provider: "spotify",
    kind,
    id,
    key: `spotify:${kind}:${id}`,
    embedUrl: `${SPOTIFY_EMBED_ORIGIN}/embed/${kind}/${id}`,
    openUrl,
    oembedUrl: `https://open.spotify.com/oembed?url=${encodeURIComponent(openUrl)}`,
  };
}

/**
 * Reconoce una canción incrustable de YouTube o Spotify, o devuelve null
 * (cualquier otra plataforma, enlaces cortos como spotify.link, ids mal
 * formados…): en ese caso solo queda el enlace externo.
 */
export function parseSong(raw: unknown): Song | null {
  const u = strictUrl(raw);
  if (!u) return null;
  return parseYouTube(u) ?? parseSpotify(u);
}

// ---------------------------------------------------------------- oEmbed

const MAX_TITLE = 160;
const MAX_AUTHOR = 100;
const MAX_THUMB_URL = 500;
const MAX_DIMENSION = 4000;

/** Quita caracteres de control y marcas bidireccionales, junta espacios y recorta. */
function oneLine(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const text = value
    .normalize("NFC")
    .replace(/[\u0000-\u001F\u007F-\u009F​-‏‪-‮⁦-⁩﻿]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return null;
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

export function isThumbnailUrl(provider: SongProvider, u: URL): boolean {
  return THUMBNAIL_RULES[provider].some(
    (r) => (r.subdomains ? u.hostname.endsWith(`.${r.host}`) : u.hostname === r.host) && u.pathname.startsWith(r.path),
  );
}

function dimension(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isInteger(value) && value > 0 && value <= MAX_DIMENSION ? value : fallback;
}

/**
 * Valida (sin confiar en nada) la respuesta de oEmbed: solo cadenas con
 * límite de largo, y una miniatura únicamente si es https de un host de la
 * lista cerrada del proveedor (así next/image nunca recibe otra cosa).
 * Devuelve null si no hay un título utilizable.
 */
export function validateOembed(raw: unknown, song: Song): SongMeta | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const data = raw as Record<string, unknown>;
  const title = oneLine(data.title, MAX_TITLE);
  if (!title) return null;
  const author = oneLine(data.author_name, MAX_AUTHOR);

  let thumbnail: SongMeta["thumbnail"] = null;
  const thumb = typeof data.thumbnail_url === "string" && data.thumbnail_url.length <= MAX_THUMB_URL ? strictUrl(data.thumbnail_url) : null;
  if (thumb && isThumbnailUrl(song.provider, thumb)) {
    // next.config.ts solo deja pasar la URL sin parámetros; la imagen es la misma.
    thumb.search = "";
    thumb.hash = "";
    const fallback = song.provider === "youtube" ? { width: 480, height: 360 } : { width: 300, height: 300 };
    thumbnail = {
      src: thumb.href,
      width: dimension(data.thumbnail_width, fallback.width),
      height: dimension(data.thumbnail_height, fallback.height),
    };
  }
  return { key: song.key, title, author, thumbnail };
}
