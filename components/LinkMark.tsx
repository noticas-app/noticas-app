import { IconLink, IconMusic } from "@/components/icons";
import type { LinkMarkKind } from "@/lib/link";

/** Texto de la marca (título y lectores de pantalla) y su versión para el aria-label de la tarjeta. */
export const LINK_LABEL: Record<LinkMarkKind, string> = {
  song: "Tiene una canción",
  link: "Tiene un enlace",
};
export const LINK_CARD_LABEL: Record<LinkMarkKind, string> = {
  song: "con una canción",
  link: "con un enlace",
};

/**
 * Marca discreta en el pie de una tarjeta: la notica trae una canción o un
 * enlace. Igual que ReadReceipt, la discreción viene del tamaño y del trazo
 * fino, no de un contraste bajo: color plano `ink-meta` (≥ 5:1 sobre cualquier
 * papel), sin opacidad. No depende solo del color: la nota musical y el eslabón
 * se distinguen por forma y llevan su texto.
 */
export function LinkMark({ kind, size = 14 }: { kind: LinkMarkKind; size?: number }) {
  return (
    <span
      role="img"
      aria-label={LINK_LABEL[kind]}
      title={LINK_LABEL[kind]}
      data-testid="link-mark"
      data-kind={kind}
      className="inline-flex shrink-0 items-center text-ink-meta"
    >
      {kind === "song" ? <IconMusic size={size} /> : <IconLink size={size} />}
    </span>
  );
}
