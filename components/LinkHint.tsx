import { classifyLink } from "@/lib/link";

/**
 * Lo que se detectó en el campo, como texto FIJO por tipo (no nombra el sitio): así la región «polite» no
 * cambia con cada letra que se escribe y no se anuncia una y otra vez. El sitio se ve en la tarjeta.
 */
export function linkHintText(value: string): string | null {
  const info = classifyLink(value);
  if (!info) return null;
  if (info.kind === "song") {
    return info.song.provider === "tiktok"
      ? "Es un TikTok: al abrir la notica se verá con su reproductor."
      : "Es una canción: al abrir la notica se verá con su reproductor.";
  }
  // El enlace corto se resuelve al abrir la notica y TikTok puede no responder.
  if (info.kind === "tiktok-short") return "Es un TikTok: se verá con su reproductor si TikTok lo permite.";
  return "Es un enlace: se abrirá con un toque.";
}

/**
 * Una línea bajo el campo del enlace que dice qué detectó (canción, TikTok u otro enlace). La vista previa
 * del editor solo muestra la tarjeta; el reproductor aparece al abrir la notica. Es una región «polite» que
 * existe siempre (para que el aviso se anuncie cuando aparece) y va FUERA de la etiqueta del campo: si no,
 * pasaría a formar parte de su nombre accesible.
 */
export function LinkHint({ value }: { value: string }) {
  const text = linkHintText(value);
  return (
    <span aria-live="polite" className="block">
      {text && (
        <span className="mt-1 block text-[0.85rem] text-ink-soft" data-testid="link-hint">
          {text}
        </span>
      )}
    </span>
  );
}
