import { IconMusic } from "@/components/icons";

/** Texto de la marca (título y lectores de pantalla) y su versión para el aria-label de la tarjeta. */
export const SONG_LABEL = "Tiene una canción";
export const SONG_CARD_LABEL = "con una canción";

/**
 * Marca discreta en el pie de una tarjeta: la notica trae una canción. Igual
 * que ReadReceipt, la discreción viene del tamaño y del trazo fino, no de un
 * contraste bajo: color plano `ink-meta` (≥ 5:1 sobre cualquier papel), sin
 * opacidad. No depende solo del color: es una nota musical con su texto.
 */
export function SongMark({ size = 14 }: { size?: number }) {
  return (
    <span role="img" aria-label={SONG_LABEL} title={SONG_LABEL} data-testid="song-mark" className="inline-flex shrink-0 items-center text-ink-meta">
      <IconMusic size={size} />
    </span>
  );
}
