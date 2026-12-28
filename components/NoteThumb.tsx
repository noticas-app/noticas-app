/**
 * A small copy of an image-only note, where a sentence would quote its words.
 * The name stays as alt text, also when there is no address to show.
 */
export function NoteThumb({ url }: { url: string | null }) {
  return url ? (
    // eslint-disable-next-line @next/next/no-img-element -- signed, temporary Storage address
    <img src={url} alt="una imagen" className="inline-block h-14 w-auto max-w-24 rounded-[3px] object-contain align-middle shadow-[var(--paper-shadow)]" loading="lazy" decoding="async" />
  ) : (
    <span className="inline-block size-10 rounded-[3px] bg-ink/10 align-middle">
      <span className="visually-hidden">una imagen</span>
    </span>
  );
}
