import "server-only";
import { validateOembed, type Song, type SongMeta } from "./song";

const TIMEOUT_MS = 3000;
/** Un día: título y portada de una canción casi nunca cambian y así no molestamos a oEmbed. */
const REVALIDATE_SECONDS = 24 * 60 * 60;
const MAX_BODY_BYTES = 32_768;

/**
 * Título, autor y portada de una canción vía oEmbed, desde el servidor.
 * La consulta usa `song.oembedUrl`, armada solo con el id y el tipo ya
 * validados sobre un host fijo: el texto de la persona nunca llega a `fetch`.
 * Nunca lanza: ante cualquier fallo (red, tiempo, redirección, formato) devuelve
 * null y la notica se ve con la tarjeta sin portada.
 */
export async function fetchSongMeta(song: Song): Promise<SongMeta | null> {
  try {
    const res = await fetch(song.oembedUrl, {
      headers: { accept: "application/json" },
      // Ni redirecciones (un host de la lista no tiene por qué redirigir) ni esperas largas.
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      next: { revalidate: REVALIDATE_SECONDS },
    });
    if (!res.ok) return null;
    const declared = Number(res.headers.get("content-length") ?? 0);
    if (declared > MAX_BODY_BYTES) return null;
    const text = await readCapped(res);
    if (text === null) return null;
    return validateOembed(JSON.parse(text), song);
  } catch {
    return null;
  }
}

/**
 * Lee el cuerpo por trozos y corta al pasar el tope (sin fiarse de
 * content-length, que puede faltar o mentir). null si es muy grande o no hay cuerpo.
 */
async function readCapped(res: Response): Promise<string | null> {
  const reader = res.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

/**
 * Solo vista previa y pruebas: unos metadatos de ejemplo (sin portada) que llegan
 * tras una espera, para comprobar que el reproductor no se reinicia si la persona
 * toca «Reproducir» antes de que lleguen. Nunca sale a la red.
 */
export async function previewSongMeta(song: Song, delayMs: number): Promise<SongMeta> {
  await new Promise((resolve) => setTimeout(resolve, Math.min(Math.max(delayMs, 0), 10_000)));
  return { key: song.key, title: "Canción de ejemplo", author: "Autor de ejemplo", thumbnail: null };
}
