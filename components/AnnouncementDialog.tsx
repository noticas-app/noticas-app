"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { markAnnouncementSeenAction } from "@/app/actions";
import { OpeningEffect } from "@/components/OpeningEffect";
import { useCalm } from "@/components/Sensory";
import type { Announcement } from "@/lib/types";

/**
 * El aviso pendiente de quien mira, una sola vez. Vive en el layout: cerrado,
 * no vuelve a salir aunque se navegue, y marcarlo como visto no bloquea nada
 * (si falla, se cierra igual y saldrá de nuevo en otra carga).
 */
export function AnnouncementDialog({ announcement }: { announcement: Announcement | null }) {
  const [dismissed, setDismissed] = useState<string | null>(null);
  if (!announcement || announcement.id === dismissed) return null;
  return <Notice key={announcement.id} announcement={announcement} onDismiss={() => setDismissed(announcement.id)} />;
}

function Notice({ announcement, onDismiss }: { announcement: Announcement; onDismiss: () => void }) {
  // El nodo en estado (no en un ref): el confeti se pinta dentro del diálogo.
  const [dialog, setDialog] = useState<HTMLDialogElement | null>(null);
  const [open, setOpen] = useState(false);
  const [celebrated, setCelebrated] = useState(false);
  const closeButton = useRef<HTMLButtonElement>(null);
  const reduce = useCalm();
  const titleId = useId();
  const bodyId = useId();

  useEffect(() => {
    if (!dialog) return;
    let observer: MutationObserver | null = null;
    // Si ya hay otro diálogo abierto, espera a que se cierre: nunca uno encima de otro.
    const show = () => {
      if (!dialog.open) {
        if (document.querySelector("dialog[open]")) return false;
        dialog.showModal();
        closeButton.current?.focus({ preventScroll: true });
      }
      setOpen(true);
      return true;
    };
    const frame = requestAnimationFrame(() => {
      if (show()) return;
      observer = new MutationObserver(() => { if (show()) observer?.disconnect(); });
      observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["open"] });
    });
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
    };
  }, [dialog]);

  // Todas las salidas (botón, enlace, Escape) pasan por el cierre del diálogo,
  // que devuelve el foco a donde estaba.
  const closed = () => {
    void markAnnouncementSeenAction(announcement.id).catch(() => {});
    onDismiss();
  };

  return (
    <dialog
      ref={setDialog}
      onClose={closed}
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={bodyId}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[min(24rem,calc(100vw-2rem))] max-w-none bg-transparent p-0 backdrop:bg-ink/45"
      data-testid="announcement"
    >
      <div className="paper paper-crema flex flex-col gap-4 p-6">
        <h2 id={titleId} className="break-words font-serif text-[1.5rem] leading-snug" data-testid="announcement-title">{announcement.title}</h2>
        <p id={bodyId} className="whitespace-pre-line break-words text-[1.02rem]" data-testid="announcement-body">{announcement.body}</p>
        <div className="mt-1 flex flex-wrap justify-end gap-2">
          <button
            ref={closeButton}
            type="button"
            onClick={() => dialog?.close()}
            className="press min-h-12 rounded-full px-5 text-ink-soft hover:text-ink"
            data-testid="announcement-close"
          >
            Cerrar
          </button>
          {announcement.link && (
            <Link
              href={announcement.link.path}
              onClick={() => dialog?.close()}
              className="press inline-flex min-h-12 items-center rounded-full bg-terracota-ink px-6 font-medium text-paper hover:bg-[#7a4433]"
              data-testid="announcement-link"
            >
              {announcement.link.label}
            </Link>
          )}
        </div>
      </div>
      {open && !reduce && !celebrated && <OpeningEffect effect="confeti" container={dialog} onDone={() => setCelebrated(true)} />}
    </dialog>
  );
}
