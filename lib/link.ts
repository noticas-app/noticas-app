import { parseSong, parseTikTokShort, type Song, type TikTokShort } from "./song";

/**
 * Enlaces en una notica. Cualquier https vale, pero se valida de forma estricta
 * en UNA sola función (`parseLink`) que usan los esquemas de Zod, los formularios
 * del navegador y las tarjetas. Lo que se muestra de un enlace sale siempre de
 * `URL.hostname` (los IDN parecidos a otro sitio salen como `xn--…`), nunca de
 * un texto que escriba la persona. Sin dependencias: sirve en navegador,
 * servidor y pruebas.
 */

export const MAX_LINK_LENGTH = 500;

// Espacios, caracteres de control y marcas bidireccionales (que disfrazan el orden del texto).
const FORBIDDEN_CHARS = /[\s\u0000-\u001F\u007F-\u009F​-‏‪-‮⁦-⁩﻿\\]/;
const BLOCKED_SUFFIXES = [".localhost", ".local", ".internal", ".localdomain", ".lan", ".home.arpa", ".intranet"];
const LABEL = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
const TLD = /^(xn--[a-z0-9-]+|[a-z]{2,})$/;

function validHostname(host: string): boolean {
  if (!host || host.length > 253 || host.endsWith(".")) return false;
  if (host.startsWith("[")) return false; // IPv6
  if (host === "localhost" || BLOCKED_SUFFIXES.some((s) => host.endsWith(s))) return false;
  const labels = host.split(".");
  // Sin punto no es un sitio público; con el último tramo numérico sería una IP (127.0.0.1, 2130706433…).
  if (labels.length < 2 || !labels.every((l) => LABEL.test(l))) return false;
  return TLD.test(labels[labels.length - 1]);
}

/**
 * La URL ya analizada, o null. Reglas: https, máximo 500 caracteres, sin
 * espacios ni caracteres de control, sin usuario ni contraseña, sin puerto
 * (salvo el de siempre), con host de dominio público (con punto, que no sea una
 * IP ni localhost ni *.local / *.internal…).
 */
export function parseLink(raw: unknown): URL | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  if (!value || value.length > MAX_LINK_LENGTH || FORBIDDEN_CHARS.test(value)) return null;
  // «https://» seguido del anfitrión, sin «@» antes de la primera barra (ni siquiera vacío).
  const authority = /^https:\/\/([^/?#]*)/i.exec(value);
  if (!authority || authority[1].includes("@")) return null;
  let u: URL;
  try {
    u = new URL(value);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.username || u.password || u.port) return null;
  return validHostname(u.hostname) ? u : null;
}

export function isValidLink(raw: unknown): boolean {
  return parseLink(raw) !== null;
}

// ------------------------------------------------------ motivo del rechazo

/** Los motivos por los que un enlace no pasa `parseLink`, en español y en una sola frase. */
export const LINK_PROBLEMS = {
  noHttps: "Ese enlace no parece válido. Debe empezar por https://",
  bareWww: "Falta https:// al principio. Prueba con https://www.…",
  http: "Ese enlace usa http://. Debe empezar por https://",
  tooLong: `Ese enlace es demasiado largo (máximo ${MAX_LINK_LENGTH} caracteres).`,
  spaces: "El enlace no puede tener espacios.",
  characters: "El enlace tiene caracteres que no se permiten.",
  forbiddenAddress: "Esa dirección no está permitida (no se aceptan IP, localhost, puertos ni usuario@).",
  badDomain: "Ese dominio no parece válido.",
} as const;

/**
 * Por qué un texto no es un enlace válido (null si lo es o si está vacío). Es el ÚNICO lugar donde
 * se decide el motivo: lo usan el esquema de Zod (servidor) y los formularios (navegador), así que
 * el mensaje es el mismo en ambos. `parseLink` sigue siendo quien decide si vale.
 */
export function linkProblem(raw: unknown): string | null {
  if (typeof raw !== "string") return LINK_PROBLEMS.noHttps;
  const value = raw.trim();
  if (!value) return null;
  if (parseLink(value)) return null;
  if (value.length > MAX_LINK_LENGTH) return LINK_PROBLEMS.tooLong;
  if (/\s/.test(value)) return LINK_PROBLEMS.spaces;
  if (FORBIDDEN_CHARS.test(value)) return LINK_PROBLEMS.characters;
  if (!/^https:\/\//i.test(value)) {
    if (/^http:\/\//i.test(value)) return LINK_PROBLEMS.http;
    if (/^www\./i.test(value)) return LINK_PROBLEMS.bareWww;
    return LINK_PROBLEMS.noHttps;
  }
  let u: URL | null = null;
  try {
    u = new URL(value);
  } catch {
    return LINK_PROBLEMS.badDomain;
  }
  const authority = /^https:\/\/([^/?#]*)/i.exec(value)?.[1] ?? "";
  if (authority.includes("@") || u.username || u.password || u.port) return LINK_PROBLEMS.forbiddenAddress;
  const host = u.hostname;
  if (host.startsWith("[") || host === "localhost" || BLOCKED_SUFFIXES.some((x) => host.endsWith(x))) return LINK_PROBLEMS.forbiddenAddress;
  const labels = host.split(".");
  if (/^\d+$/.test(labels[labels.length - 1] ?? "")) return LINK_PROBLEMS.forbiddenAddress; // IP
  return LINK_PROBLEMS.badDomain;
}

const TRAILING_PUNCTUATION = /[)\]}>,.;:!?'"»”’]+$/;

/**
 * Si lo pegado trae más texto que un enlace («Mira esto https://vm.tiktok.com/ZM… ¡qué risa!», lo que
 * mandan los botones de compartir), devuelve solo el primer https:// sin la puntuación del final.
 * Si ya es un enlace solo, o no hay ninguno, devuelve el texto tal cual (para no tocar lo que se escribe).
 */
export function extractLink(text: string): string {
  const trimmed = text.trim();
  if (/^https:\/\/\S*$/i.test(trimmed)) return text;
  const found = /https:\/\/[^\s<>"'`]+/i.exec(trimmed);
  if (!found) return text;
  return found[0].replace(TRAILING_PUNCTUATION, "");
}

// ----------------------------------------------------------------- música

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

// Un enlace de plataforma de música puede ser válido y no incrustable: lib/song.ts
// (`parseSong`) solo reconoce videos y listas de YouTube y pistas, álbumes, listas,
// episodios, podcasts y artistas de open.spotify.com. Lo demás (canales, búsquedas,
// spotify.link, ids mal formados, Apple Music, Deezer, SoundCloud…) se acepta y queda
// como tarjeta de enlace. Es una brecha intencional.
/** Un enlace de una plataforma de música (para las memorias y para el icono de nota musical). */
export function isMusicUrl(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === "https:" && MUSIC_HOSTS.includes(u.hostname) && value.length <= MAX_LINK_LENGTH;
  } catch {
    return false;
  }
}

/** Icono de las tarjetas de las listas: nota musical para música, enlace para lo demás (TikTok incluido). */
export type LinkMarkKind = "song" | "link";
/** null si el valor guardado ya no pasa la validación (un enlace antiguo): la lista no lo marca, la lectura lo dice. */
export function linkMarkKind(raw: string): LinkMarkKind | null {
  const u = parseLink(raw);
  if (!u) return null;
  return isMusicUrl(raw.trim()) ? "song" : "link";
}

// --------------------------------------------------------------- etiquetas

/**
 * Sitios conocidos: solo para ponerles un nombre amable. El host real se muestra siempre aparte.
 * Sin acortadores (t.co, fb.watch, pin.it, spotify.link, deezer.page.link…): esos esconden el destino
 * y conservan el aviso «Enlace externo».
 */
const KNOWN_HOSTS: [domain: string, label: string][] = [
  ["instagram.com", "Instagram"],
  ["facebook.com", "Facebook"],
  ["fb.com", "Facebook"],
  ["x.com", "X"],
  ["twitter.com", "X"],
  ["pinterest.com", "Pinterest"],
  ["open.spotify.com", "Spotify"],
  ["music.apple.com", "Apple Music"],
  ["deezer.com", "Deezer"],
  ["soundcloud.com", "SoundCloud"],
  ["youtube.com", "YouTube"],
  ["youtu.be", "YouTube"],
  ["tiktok.com", "TikTok"],
  ["reddit.com", "Reddit"],
  ["threads.net", "Threads"],
  ["linkedin.com", "LinkedIn"],
  ["twitch.tv", "Twitch"],
  ["vimeo.com", "Vimeo"],
  ["wikipedia.org", "Wikipedia"],
];

/** Nombre amable de un host conocido (el dominio exacto o un subdominio suyo), o null. */
export function hostLabel(hostname: string): string | null {
  for (const [domain, label] of KNOWN_HOSTS) {
    if (hostname === domain || hostname.endsWith(`.${domain}`)) return label;
  }
  return null;
}

const PATH_UNSAFE = /[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;
const MAX_PATH_SEGMENT = 20;

/**
 * El inicio de la ruta, TAL COMO está guardada: «/reel/Cxyz…» → «/reel/…». No se decodifica (un
 * `%E2%80%AE` o un `%2F%2F` se ven como texto, nunca como un carácter de dirección ni como una
 * dirección falsa), se reemplazan los caracteres de control o bidi por si algún día llegaran crudos
 * y solo se muestra el primer tramo, recortado.
 */
export function trimPath(u: URL): string {
  const parts = u.pathname.split("/").filter(Boolean);
  if (parts.length === 0) return "";
  const first = parts[0].replace(PATH_UNSAFE, "�");
  const head = first.length > MAX_PATH_SEGMENT ? `${first.slice(0, MAX_PATH_SEGMENT - 1)}…` : first;
  return parts.length > 1 || u.search ? `/${head}/…` : `/${head}`;
}

// Sufijos de dos niveles frecuentes: en ellos el dominio registrable lleva tres etiquetas.
const TWO_LEVEL_SUFFIXES = new Set([
  "co.uk", "org.uk", "ac.uk", "gov.uk", "com.co", "net.co", "org.co", "com.br", "net.br", "org.br", "com.ar", "com.mx",
  "com.pe", "com.ec", "com.ve", "com.uy", "com.bo", "com.py", "com.cl", "com.au", "net.au", "org.au", "co.nz", "co.jp",
  "co.in", "co.za", "com.tr", "com.cn", "com.hk", "com.sg", "com.ph", "com.es",
  // Alojamiento compartido: cualquiera publica una página en «<nombre>.github.io». Se resalta el nombre
  // elegido, no la plataforma, para que no parezca que esta respalda el sitio.
  "github.io", "gitlab.io", "vercel.app", "netlify.app", "pages.dev", "workers.dev", "web.app", "firebaseapp.com",
  "herokuapp.com", "onrender.com", "blogspot.com", "wordpress.com", "weebly.com", "wixsite.com", "notion.site",
  "glitch.me", "repl.co", "appspot.com", "azurewebsites.net", "framer.app", "carrd.co",
]);

/**
 * Parte un host para resaltar su dominio real: «accounts.google.com.verify.evil.xyz» →
 * {prefix: «accounts.google.com.verify.», domain: «evil.xyz»}. Aproximación (sin la lista pública de
 * sufijos): las dos últimas etiquetas, o las tres si terminan en un sufijo frecuente de dos niveles.
 * Solo es de presentación: el host completo se muestra siempre.
 */
export function splitHost(host: string): { prefix: string; domain: string } {
  const labels = host.split(".");
  const two = labels.slice(-2).join(".");
  const keep = labels.length >= 3 && TWO_LEVEL_SUFFIXES.has(two) ? 3 : 2;
  if (labels.length <= keep) return { prefix: "", domain: host };
  const domain = labels.slice(-keep).join(".");
  return { prefix: host.slice(0, host.length - domain.length), domain };
}

/** Lo que se muestra de un enlace válido: el host real (`URL.hostname`), su nombre amable si lo hay y el inicio de la ruta. */
export function describeLink(raw: string): { host: string; label: string | null; path: string } | null {
  const u = parseLink(raw);
  return u ? { host: u.hostname, label: hostLabel(u.hostname), path: trimPath(u) } : null;
}

// ---------------------------------------------------------- clasificación

export type LinkInfo =
  /** YouTube, Spotify o un TikTok con su dirección completa: tarjeta con reproductor. */
  | { kind: "song"; url: string; song: Song; host: string }
  /** Un enlace corto de TikTok: el servidor lo resuelve (si puede) para saber el video. */
  | { kind: "tiktok-short"; url: string; short: TikTokShort; host: string }
  /** Cualquier otro enlace: tarjeta simple que se abre fuera. */
  | { kind: "link"; url: string; host: string; label: string | null; path: string };

/** Qué es un enlace guardado en la notica, o null si no es válido. */
export function classifyLink(raw: string): LinkInfo | null {
  const u = parseLink(raw);
  if (!u) return null;
  const url = raw.trim();
  const song = parseSong(url);
  if (song) return { kind: "song", url, song, host: u.hostname };
  const short = parseTikTokShort(url);
  if (short) return { kind: "tiktok-short", url, short, host: u.hostname };
  return { kind: "link", url, host: u.hostname, label: hostLabel(u.hostname), path: trimPath(u) };
}
