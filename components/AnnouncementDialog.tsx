"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { markAnnouncementSeenAction } from "@/app/actions";
import { OpeningEffect } from "@/components/OpeningEffect";
import { useCalm } from "@/components/Sensory";
import type { Announcement } from "@/lib/types";

/** Si marcarlo como visto no responde en este plazo, se ofrece reintentar. */
const SAVE_DEADLINE_MS = 12_000;

const primary = "press inline-flex min-h-12 items-center rounded-full bg-terracota-ink px-6 font-medium text-paper hover:bg-[#7a4433] disabled:opacity-60";
const quiet = "press min-h-12 rounded-full px-5 text-ink-soft hover:text-ink disabled:opacity-60";

/**
 * El aviso pendiente de quien mira, una sola vez. Vive en el layout: cerrado,
 * no vuelve a salir aunque se navegue.
 *
 * Sin pregunta de confirmación se cierra cuando se quiera y marcarlo como visto
 * no bloquea nada (si falla, saldrá de nuevo en otra carga). Con pregunta no se
 * cierra hasta contestarla: se lee, se confirma y se muestra el cierre.
 */
export function AnnouncementDialog({ announcement }: { announcement: Announcement | null }) {
  const [dismissed, setDismissed] = useState<string | null>(null);
  // Desde que se empieza a contestar se conserva aquí: al quedar visto, el
  // servidor ya no lo devuelve y el cierre tiene que seguir en pantalla.
  const [kept, setKept] = useState<Announcement | null>(null);
  const current = kept ?? announcement;
  if (!current || current.id === dismissed) return null;
  return (
    <Notice
      key={current.id}
      announcement={current}
      onKeep={() => setKept(current)}
      onDismiss={() => { setDismissed(current.id); setKept(null); }}
    />
  );
}

type Step = "read" | "ask" | "done";

function Notice({ announcement, onKeep, onDismiss }: { announcement: Announcement; onKeep: () => void; onDismiss: () => void }) {
  const { confirm, link } = announcement;
  // El nodo en estado (no en un ref): el confeti se pinta dentro del diálogo.
  const [dialog, setDialog] = useState<HTMLDialogElement | null>(null);
  const [open, setOpen] = useState(false);
  const [celebrated, setCelebrated] = useState(false);
  const [step, setStep] = useState<Step>("read");
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const sending = useRef(false);
  /** «Cerrar por ahora»: no se pudo guardar y no se deja a nadie encerrado. */
  const released = useRef(false);
  const firstButton = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const reduce = useCalm();
  const titleId = useId();
  const bodyId = useId();
  const locked = Boolean(confirm) && step !== "done";

  useEffect(() => {
    if (!dialog) return;
    let observer: MutationObserver | null = null;
    // Si ya hay otro diálogo abierto, espera a que se cierre: nunca uno encima de otro.
    const show = () => {
      if (!dialog.open) {
        if (document.querySelector("dialog[open]")) return false;
        dialog.showModal();
        firstButton.current?.focus({ preventScroll: true });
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

  // Al cambiar de paso el foco va al título, no a un botón: un doble Enter no confirma.
  const shown = useRef<Step>("read");
  useEffect(() => {
    if (shown.current === step) return;
    shown.current = step;
    heading.current?.focus({ preventScroll: true });
  }, [step]);

  // Todas las salidas (botón, enlace, Escape) pasan por el cierre del diálogo,
  // que devuelve el foco a donde estaba.
  const closed = () => {
    if (locked && !released.current) {
      // Algún navegador lo cierra aunque se le pida que no: vuelve a abrirse.
      if (dialog?.isConnected && !dialog.open) dialog.showModal();
      return;
    }
    if (!confirm) void markAnnouncementSeenAction(announcement.id).catch(() => {});
    onDismiss();
  };

  const accept = async () => {
    if (sending.current) return;
    sending.current = true;
    setSaving(true);
    setFailed(false);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const late = new Promise<{ ok: boolean }>((resolve) => { timer = setTimeout(() => resolve({ ok: false }), SAVE_DEADLINE_MS); });
      const r = await Promise.race([markAnnouncementSeenAction(announcement.id), late]);
      if (r.ok) setStep("done");
      else setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      clearTimeout(timer);
      sending.current = false;
      setSaving(false);
    }
  };

  const release = () => {
    released.current = true;
    dialog?.close();
  };

  const celebrates = confirm ? step === "done" : true;
  const title = step === "ask" ? confirm!.question : step === "done" ? confirm!.closingTitle ?? "Listo" : announcement.title;
  const body = step === "ask" ? null : step === "done" ? confirm!.closingBody : announcement.body;
  const linkButton = link && (
    <Link href={link.path} onClick={() => dialog?.close()} className={primary} data-testid="announcement-link">
      {link.label}
    </Link>
  );

  return (
    <dialog
      ref={setDialog}
      onClose={closed}
      onCancel={(e) => { if (locked) e.preventDefault(); }}
      onKeyDown={(e) => { if (locked && e.key === "Escape") e.preventDefault(); }}
      // Donde el navegador lo admite, ni Escape ni el gesto de volver lo cierran.
      {...(locked ? { closedby: "none" } : {})}
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={body ? bodyId : undefined}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[min(24rem,calc(100vw-2rem))] max-w-none bg-transparent p-0 backdrop:bg-ink/45"
      data-testid="announcement"
    >
      <div className="paper paper-crema flex flex-col gap-4 p-6">
        <h2 ref={heading} id={titleId} tabIndex={-1} className="break-words font-serif text-[1.5rem] leading-snug outline-none" data-testid="announcement-title">{title}</h2>
        {body && <p id={bodyId} className="whitespace-pre-line break-words text-[1.02rem]" data-testid="announcement-body">{body}</p>}
        {failed && step === "ask" && (
          <p role="alert" className="rounded-md bg-rosa/60 px-3 py-2 text-[0.92rem]" data-testid="announcement-error">
            No pudimos guardar tu respuesta. Puedes intentarlo otra vez.
          </p>
        )}
        <div className="mt-1 flex flex-wrap justify-end gap-2">
          {!confirm ? (
            <>
              <button ref={firstButton} type="button" onClick={() => dialog?.close()} className={quiet} data-testid="announcement-close">
                Cerrar
              </button>
              {linkButton}
            </>
          ) : step === "read" ? (
            <button ref={firstButton} type="button" onClick={() => { onKeep(); setStep("ask"); }} className={primary} data-testid="announcement-accept">
              Aceptar
            </button>
          ) : step === "ask" ? (
            <>
              {failed && (
                <button type="button" onClick={release} className={quiet} data-testid="announcement-later">
                  Cerrar por ahora
                </button>
              )}
              <button type="button" disabled={saving} onClick={() => { setFailed(false); setStep("read"); }} className={quiet} data-testid="announcement-reread">
                Volver a leer
              </button>
              <button type="button" disabled={saving} onClick={() => void accept()} className={primary} data-testid="announcement-confirm">
                {saving ? "Guardando…" : "Sí, acepto"}
              </button>
            </>
          ) : (
            <>
              <button type="button" onClick={() => dialog?.close()} className={quiet} data-testid="announcement-close">
                Cerrar
              </button>
              {linkButton}
            </>
          )}
        </div>
      </div>
      {celebrates && open && !reduce && !celebrated && <OpeningEffect effect="confeti" container={dialog} onDone={() => setCelebrated(true)} />}
    </dialog>
  );
}
