import "server-only";
import { unstable_cache } from "next/cache";
import { parseSong, type Song, type TikTokShort } from "./song";

const TIMEOUT_MS = 2000;
/** Un enlace corto siempre apunta al mismo video: se guarda el resultado un día. */
const REVALIDATE_SECONDS = 24 * 60 * 60;
/** Los enlaces de compartir de TikTok traen búsquedas largas de seguimiento; solo se lee origen y ruta. */
const MAX_LOCATION = 8192;

/**
 * Resuelve un enlace corto de TikTok (vm./vt.tiktok.com/<código> o tiktok.com/t/<código>)
 * con UNA sola consulta, sin seguir la redirección: se lee `Location` y, de él, SOLO el origen y
 * la ruta (la búsqueda y el fragmento se descartan: son seguimiento y pueden ser largos), que
 * se analizan con el mismo analizador estricto. Solo vale si apunta a tiktok.com/@usuario/video/<id>.
 *
 * La URL consultada se arma con un host de una lista fija y un código validado
 * con regex (`TikTokShort.shortUrl`): lo que escribió la persona nunca llega a `fetch`.
 *
 * Resultado:
 *  - el video, si la redirección lo nombra;
 *  - null, solo si la respuesta es DEFINITIVA y no es un video (redirige a otra página, otro host, o
 *    el enlace ya no existe: 404);
 *  - LANZA ante todo lo demás (403, captcha o 200, 429, 5xx, tiempo agotado, sin red, sin `Location`
 *    o con una forma rara): no sabemos qué es, y así nunca se guarda en caché.
 */
export async function lookupTikTokShort(short: TikTokShort): Promise<Song | null> {
  const res = await fetch(short.shortUrl, {
    redirect: "manual",
    headers: { accept: "text/html" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  await res.body?.cancel().catch(() => {});
  if (res.status >= 300 && res.status < 400) {
    const location = res.headers.get("location");
    if (!location || location.length > MAX_LOCATION) throw new Error("TikTok respondió con un Location inservible");
    let target: URL;
    try {
      target = new URL(location, short.shortUrl);
    } catch {
      throw new Error("TikTok respondió con un Location inválido");
    }
    // `parseSong` exige https, host de tiktok.com y /@usuario/video/<id>: nada más pasa.
    const song = parseSong(`${target.origin}${target.pathname}`);
    return song?.provider === "tiktok" ? song : null;
  }
  if (res.status === 404) return null;
  throw new Error(`TikTok respondió ${res.status}`);
}

/** Lo que no es un video no se guarda en caché (unstable_cache no admite otro plazo por resultado): se lanza. */
class NotCached extends Error {}

const cachedLookup = unstable_cache(
  async (shortUrl: string, host: TikTokShort["host"], code: string) => {
    const song = await lookupTikTokShort({ host, code, shortUrl });
    if (!song) throw new NotCached("sin video");
    return song;
  },
  ["tiktok-short"],
  { revalidate: REVALIDATE_SECONDS },
);

/** El video al que lleva un enlace corto de TikTok, o null (se verá como tarjeta de enlace). Nunca lanza. */
export async function resolveTikTokShort(short: TikTokShort): Promise<Song | null> {
  try {
    return await cachedLookup(short.shortUrl, short.host, short.code);
  } catch {
    return null;
  }
}
