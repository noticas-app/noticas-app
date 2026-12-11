import { parseSong, SONG_PROVIDER_NAME } from "@/lib/song";

/**
 * Una línea bajo el campo del enlace: avisa que, al abrir la notica, ese enlace
 * se verá con reproductor (la vista previa del editor solo muestra el botón). Es
 * una región «polite»: el contenedor existe siempre para que el aviso se anuncie
 * cuando aparece.
 */
export function SongHint({ value }: { value: string }) {
  const song = parseSong(value);
  return (
    <span aria-live="polite" className="block">
      {song && (
        <span className="mt-1 block text-[0.85rem] text-ink-soft" data-testid="song-hint">
          Es un enlace de {SONG_PROVIDER_NAME[song.provider]}: al abrir la notica se verá con su reproductor.
        </span>
      )}
    </span>
  );
}
