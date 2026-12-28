"use client";

import Link from "next/link";
import { useEffect, useId, useRef } from "react";
import { IconArchive, IconClose, IconMemories, IconMusic, IconPact, IconPin, IconSpark, IconUs } from "./icons";
import { IlluBox, IlluCamera, IlluPact, IlluPencilNote, IlluRecord, IlluTicket, IlluTwo } from "./illustrations";
import { LinkPending } from "./LinkPending";
import { PendingBadge } from "./PendingBadge";
import type { BadgeKind } from "@/lib/pending";

/** Los rincones de Noticas: la hoja del móvil usa la ilustración y la columna de escritorio, el icono. */
const CORNERS = [
  { href: "/compromisos", label: "Compromisos", Art: IlluPact, Icon: IconPact },
  { href: "/nosotros", label: "Nosotros", Art: IlluTwo, Icon: IconUs },
  { href: "/playlist", label: "Nuestra playlist", Art: IlluRecord, Icon: IconMusic },
  { href: "/vales", label: "Vales de cariño", Art: IlluTicket, Icon: IconSpark },
  { href: "/planes", label: "Cajita de planes", Art: IlluPencilNote, Icon: IconArchive },
  { href: "/recuerdos", label: "Recuerdos", Art: IlluCamera, Icon: IconMemories },
  { href: "/guardadas", label: "Guardadas", Art: IlluBox, Icon: IconPin },
] as const;

/** Which counts belong to each corner. */
export function cornerBadges(href: string, pending: Record<BadgeKind, number>): Partial<Record<BadgeKind, number>> {
  if (href === "/compromisos") return { commitments: pending.commitments };
  return href === "/playlist" ? { songs: pending.songs } : {};
}

export function cornersFor(vales: boolean) {
  return CORNERS.filter((c) => vales || c.href !== "/vales");
}

export function isCurrentCorner(pathname: string, href: string) {
  return pathname.startsWith(href);
}

export function isInCorners(pathname: string) {
  return CORNERS.some((c) => isCurrentCorner(pathname, c.href));
}

/** Hoja inferior para saltar a un rincón sin salir antes de la pantalla actual. */
export function CornersSheet({ id, pathname, vales, pending, onClose }: { id: string; pathname: string; vales: boolean; pending: Record<BadgeKind, number>; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const openedAt = useRef(pathname);
  const titleId = useId();
  const close = () => dialog.current?.close();

  useEffect(() => { dialog.current?.showModal(); }, []);
  // Al llegar a otra página se cierra sola; mientras tanto, lo tocado se ve atenuado.
  useEffect(() => { if (pathname !== openedAt.current) dialog.current?.close(); }, [pathname]);
  // «Atrás» puede cambiar solo la consulta o el ancla, y desde «lg» ya está la
  // columna lateral: en los dos casos la hoja sobra.
  useEffect(() => {
    const dismiss = () => dialog.current?.close();
    const wide = window.matchMedia("(min-width: 64rem)"); // el «lg» de Tailwind
    const onWidth = () => { if (wide.matches) dismiss(); };
    window.addEventListener("popstate", dismiss);
    wide.addEventListener("change", onWidth);
    return () => {
      window.removeEventListener("popstate", dismiss);
      wide.removeEventListener("change", onWidth);
    };
  }, []);

  return (
    // El <dialog> nativo da el foco atrapado y Escape; el foco lo devuelve quien abre.
    <dialog
      id={id}
      ref={dialog}
      onClose={onClose}
      onClick={(e) => { if (e.target === e.currentTarget) close(); }}
      aria-modal="true"
      aria-labelledby={titleId}
      className="sheet-in mx-auto mb-0 mt-auto max-h-[85dvh] w-full max-w-md overflow-y-auto overscroll-contain bg-transparent p-0 backdrop:bg-ink/45"
      data-testid="corners-sheet"
    >
      <div className="paper paper-crema px-4 pb-[calc(1rem+var(--safe-bottom))] pt-3">
        <div className="mb-1 flex items-center justify-between gap-3">
          <h2 id={titleId} className="pl-2 text-[1.35rem] font-[450]">Rincones</h2>
          <button type="button" onClick={close} aria-label="Cerrar" className="press grid size-11 place-items-center rounded-full text-ink-soft hover:text-ink" data-testid="corners-close">
            <IconClose size={20} />
          </button>
        </div>
        <ul className="flex flex-col gap-0.5">
          {cornersFor(vales).map(({ href, label, Art }) => {
            const current = isCurrentCorner(pathname, href);
            return (
              <li key={href}>
                <Link
                  href={href}
                  // En la misma página la ruta no cambia: se cierra ya.
                  onClick={() => { if (href === pathname) close(); }}
                  aria-current={current ? "page" : undefined}
                  className={`press flex min-h-13 items-center gap-3 rounded-lg px-2 py-0.5 text-[1.05rem] ${current ? "bg-mantequilla/60" : ""}`}
                >
                  <span className="grid w-13 shrink-0 place-items-center"><Art size={42} /></span>
                  <span>{label}</span>
                  <PendingBadge {...cornerBadges(href, pending)} className="ml-auto mr-1" />
                  <LinkPending />
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </dialog>
  );
}
