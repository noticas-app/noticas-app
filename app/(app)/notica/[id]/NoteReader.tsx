"use client";

import { motion } from "motion/react";
import { useCalm } from "@/components/Sensory";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useOptimistic, useRef, useState, useTransition, ViewTransition } from "react";
import { archiveNoteAction, deleteNoteAction, favoriteAction, markReadAction, reactAction } from "@/app/actions";
import { IconArchive, IconBack, IconMemories, IconPen, IconPin, IconReply, IconTrash, ReactionIcon } from "@/components/icons";
import { NoteSheet } from "@/components/NoteSheet";
import { Envelope } from "@/components/paper";
import { ReadReceipt } from "@/components/ReadReceipt";
import { useToast } from "@/components/Toast";
import { feel } from "@/lib/feel";
import type { Song, SongMeta } from "@/lib/song";
import { editedLabel, type Receipt } from "@/lib/receipts";
import { NoteInlineEditor } from "./NoteInlineEditor";
import { REACTION_LABEL, REACTIONS, type NoteDetail, type PaperStyle, type ReactionKind } from "@/lib/types";

/*
 * Cómo se abre cada papel la primera vez (Emil: una sola animación
 * protagonista, ease-out, solo transform y opacity):
 * post-it se despega del bloc, la cartica se desdobla, la tarjeta se abre
 * sobre su bisagra y la hoja de cuaderno sube desde abajo.
 */
const OPEN: Record<PaperStyle, { initial: Record<string, number>; origin: string; duration: number }> = {
  postit:   { initial: { rotateX: -28, y: -10, opacity: 0 }, origin: "50% 0%", duration: 0.48 },
  carta:    { initial: { scaleY: 0.34, opacity: 0.4 }, origin: "50% 0%", duration: 0.62 },
  tarjeta:  { initial: { rotateY: -72, opacity: 0.3 }, origin: "0% 50%", duration: 0.58 },
  cuaderno: { initial: { y: 28, opacity: 0 }, origin: "50% 100%", duration: 0.42 },
};

const REACTION_PHRASE: Record<ReactionKind, string> = {
  corazon: "le dejó un corazón",
  abrazo: "te mandó un abrazo",
  sonrisa: "sonrió con tu notica",
  beso: "te mandó un beso",
  ternura: "sintió ternura",
};

export function NoteReader({
  note, mine, delivered, receipt, linkPreview, spaceId, paused, hand, signerName, heading, dateLabel, partnerName,
}: {
  note: NoteDetail; mine: boolean;
  /** Ya llegó a la otra persona (desde ahí solo se edita el texto y el enlace). */
  delivered: boolean;
  /** Solo para quien la escribió: enviada o vista. */
  receipt: Receipt | null;
  /** Lo que el servidor averigua del enlace para su tarjeta (ver NoteSheet). */
  linkPreview?: { song: Song | null; meta: Promise<SongMeta | null> };
  spaceId: string;
  paused: boolean; hand: boolean; signerName: string; heading: string; dateLabel: string; partnerName: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const reduce = useCalm();
  const [pending, start] = useTransition();
  const sealedEnvelope = !mine && note.kind === "abre_cuando" && !note.isRead;
  const [opened, setOpened] = useState(!sealedEnvelope);
  const [opening, setOpening] = useState(false);
  const [justReacted, setJustReacted] = useState<ReactionKind | null>(null);
  const [firstOpen] = useState(!note.isRead && !mine);
  const [reaction, setReaction] = useOptimistic(note.reaction);
  const [favorite, setFavorite] = useOptimistic(note.isFavorite);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editing, setEditing] = useState(false);
  // Al cerrar el editor (guardar o cancelar) el foco vuelve al botón «Editar»,
  // que se vuelve a montar al salir de la edición.
  const editButton = useRef<HTMLButtonElement>(null);
  const focusEditButton = useRef(false);
  const closeEditor = () => { focusEditButton.current = true; setEditing(false); };
  useEffect(() => {
    if (!editing && focusEditButton.current) {
      focusEditButton.current = false;
      editButton.current?.focus();
    }
  }, [editing]);

  useEffect(() => {
    if (!mine && !note.isRead && opened) markReadAction(note.id);
  }, [mine, note.id, note.isRead, opened]);

  // Primera lectura: un roce de papel (si la persona activó los sonidos).
  useEffect(() => {
    if (firstOpen && opened) feel("abrir");
  }, [firstOpen, opened]);

  const openEnvelope = () => {
    if (reduce) { setOpened(true); return; }
    feel("papel");
    setOpening(true);
    setTimeout(() => setOpened(true), 380);
  };
  const how = OPEN[note.paperStyle];

  const react = (k: ReactionKind) =>
    start(async () => {
      const next = reaction === k ? null : k;
      if (next) { feel("sello"); setJustReacted(next); }
      setReaction(next);
      const r = await reactAction(note.id, next);
      if (!r.ok) toast(r.error, "error");
    });

  const toggleFavorite = () =>
    start(async () => {
      setFavorite(!favorite);
      const r = await favoriteAction(note.id, !favorite);
      if (!r.ok) toast(r.error, "error");
      else toast(!favorite ? "Guardada. Hay palabras que uno quiere guardar cerquita." : "La quitaste de tus cositas guardadas.");
    });

  return (
    <article className="mx-auto flex max-w-2xl flex-col gap-7">
      <header className="flex items-center justify-between gap-3">
        <button type="button" onClick={() => (history.length > 1 ? router.back() : router.push("/inicio"))}
          className="press -ml-2 inline-flex min-h-11 items-center gap-1 rounded-full px-2 text-[0.95rem] text-ink-soft hover:text-ink">
          <IconBack size={20} /> Volver
        </button>
        <span className="flex flex-wrap items-center justify-end gap-x-2 text-[0.85rem] text-ink-soft">
          {receipt && <ReadReceipt receipt={receipt} size={16} />}
          {dateLabel}
          {note.editedAt && (
            // Una marca apenas visible: la fecha exacta va en el título y para lectores de pantalla.
            <time dateTime={note.editedAt} title={editedLabel(note.editedAt)} className="text-[0.75rem] text-ink-meta" data-testid="edited-mark">
              <span aria-hidden="true">· editada</span>
              <span className="visually-hidden">{editedLabel(note.editedAt)}</span>
            </time>
          )}
        </span>
      </header>

      <h1 className="text-[1.9rem] font-[420] leading-tight">{heading}</h1>

      {note.parent && (
        <Link href={`/notica/${note.parent.id}`} className="text-[0.92rem] text-ink-soft underline decoration-ink/25 underline-offset-4 hover:text-ink">
          En respuesta a «{note.parent.excerpt}{note.parent.excerpt.length >= 140 ? "…" : ""}»
        </Link>
      )}

      {!opened ? (
        <div className="flex flex-col items-start gap-5">
          <motion.div
            className="w-full max-w-md"
            animate={opening ? { y: 26, rotate: -2, opacity: 0 } : { y: 0, rotate: 0, opacity: 1 }}
            transition={{ duration: 0.36, ease: [0.23, 1, 0.32, 1] }}
          >
            <Envelope color={note.paperColor} label={`Sobre: ${note.envelopeTitle}`} testId="open-when-envelope" stamp={note.stamp} uid={note.id}>
              <p className="text-[0.85rem] text-ink-meta">Ábrelo cuando…</p>
              <p className="mt-1 font-serif text-[1.35rem] leading-snug text-ink">{note.envelopeTitle}</p>
            </Envelope>
          </motion.div>
          <button type="button" onClick={openEnvelope} disabled={opening} className="press min-h-12 rounded-full bg-ink px-6 text-paper" data-testid="open-envelope">
            Abrirlo ahora
          </button>
        </div>
      ) : editing ? (
        <NoteInlineEditor note={note} spaceId={spaceId} hand={hand} onDone={closeEditor} />
      ) : (
        <ViewTransition name={`note-${note.id}`} share="morph">
          <motion.div
            initial={(firstOpen || sealedEnvelope) && !reduce ? how.initial : false}
            animate={{ opacity: 1, scaleY: 1, rotateX: 0, rotateY: 0, y: 0 }}
            transition={{ duration: how.duration, ease: [0.23, 1, 0.32, 1] }}
            style={{ transformOrigin: how.origin, transformPerspective: 1100 }}
            data-testid="reader-paper"
          >
            {note.kind === "abre_cuando" && <p className="mb-3 font-serif text-[1.05rem] text-ink-soft">Ábrelo cuando… {note.envelopeTitle}</p>}
            <NoteSheet
              uid={note.id}
              content={note.content}
              paperColor={note.paperColor}
              paperStyle={note.paperStyle}
              ink={note.ink}
              stamp={note.stamp}
              hand={hand}
              signerName={signerName}
              signaturePath={note.signaturePath}
              tape={!note.isRead && !mine}
              musicUrl={note.musicUrl}
              linkPreview={linkPreview}
              images={note.attachments}
            />
          </motion.div>
        </ViewTransition>
      )}

      {opened && !mine && !paused && note.status === "sent" && (
        <section aria-label="Responder con un gesto" className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Reacciones">
            {REACTIONS.map((k) => {
              const active = reaction === k;
              return (
                <button
                  key={k}
                  type="button"
                  onClick={() => react(k)}
                  aria-pressed={active}
                  aria-label={REACTION_LABEL[k]}
                  title={REACTION_LABEL[k]}
                  className={`press grid size-12 place-items-center rounded-[14px] border bg-paper/80 shadow-[0_1px_0_rgb(84_62_40/.08)] ${active ? "border-terracota-ink text-terracota-ink" : "border-ink/12 text-ink-soft hover:text-ink"}`}
                  data-testid={`react-${k}`}
                >
                  {/* Como un sello de tinta: cae un poquito girado y se asienta. */}
                  <motion.span
                    key={active ? "on" : "off"}
                    initial={active && justReacted === k && !reduce ? { scale: 1.35, rotate: -14, opacity: 0.4 } : false}
                    animate={{ scale: 1, rotate: 0, opacity: 1 }}
                    transition={{ type: "spring", duration: 0.32, bounce: 0.25 }}
                    className="grid place-items-center"
                  >
                    <ReactionIcon kind={k} filled={active} size={24} />
                  </motion.span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {mine && note.reaction && (
        <p className="flex items-center gap-2 text-[0.98rem]" data-testid="received-reaction">
          <span className="text-terracota-ink"><ReactionIcon kind={note.reaction} filled size={22} /></span>
          {partnerName} {REACTION_PHRASE[note.reaction]}.
        </p>
      )}

      {opened && !editing && (
        <div className="flex flex-wrap gap-2 border-t border-line pt-5">
          {!mine && !paused && (
            <Action href={`/escribir?responder=${note.id}`} icon={<IconReply size={20} />}>Responder con otra notica</Action>
          )}
          {note.status === "sent" && (
            <Action onClick={toggleFavorite} icon={<IconPin size={20} filled={favorite} />} pressed={favorite} testId="favorite">
              {favorite ? "Guardada" : "Guardar"}
            </Action>
          )}
          {!paused && note.status === "sent" && <Action href={`/recuerdos?desde=${note.id}`} icon={<IconMemories size={20} />}>Convertir en recuerdo</Action>}
          {/* Ya entregada: edición en el sitio (texto y enlace). Borrador o programada: el editor completo. */}
          {mine && !paused && delivered && <Action onClick={() => { setConfirmDelete(false); setEditing(true); }} icon={<IconPen size={20} />} testId="edit-note" buttonRef={editButton}>Editar</Action>}
          {mine && !paused && !delivered && <Action href={`/escribir?editar=${note.id}`} icon={<IconPen size={20} />} testId="edit-note">Editar</Action>}
          {mine && !paused && note.status === "sent" && (
            <Action
              icon={<IconArchive size={20} />}
              onClick={() => start(async () => {
                const r = await archiveNoteAction(note.id, !note.archived);
                toast(r.ok ? (note.archived ? "Volvió a tus enviadas." : "Archivada. La encuentras en tu archivo.") : r.error, r.ok ? "calm" : "error");
              })}
            >
              {note.archived ? "Sacar del archivo" : "Archivar"}
            </Action>
          )}
          {mine && !paused && !confirmDelete && <Action icon={<IconTrash size={20} />} onClick={() => setConfirmDelete(true)}>Borrar</Action>}
          {mine && !paused && confirmDelete && (
            <span className="flex flex-wrap items-center gap-2 rounded-full bg-rosa/50 py-1 pl-4 pr-1 text-[0.92rem]">
              ¿La borramos para los dos?
              <button type="button" disabled={pending} className="press min-h-10 rounded-full bg-ink px-4 text-paper" data-testid="confirm-delete"
                onClick={() => start(async () => {
                  const r = await deleteNoteAction(note.id);
                  if (r.ok) { toast("La notica se borró."); router.replace("/noticas?ver=enviadas"); }
                  else toast(r.error, "error");
                })}>Sí, borrar</button>
              <button type="button" className="press min-h-10 rounded-full px-3" onClick={() => setConfirmDelete(false)}>No</button>
            </span>
          )}
        </div>
      )}
    </article>
  );
}

function Action({ children, icon, href, onClick, pressed, testId, buttonRef }: {
  children: React.ReactNode; icon: React.ReactNode; href?: string; onClick?: () => void; pressed?: boolean; testId?: string;
  buttonRef?: React.Ref<HTMLButtonElement>;
}) {
  const cls = "press inline-flex min-h-11 items-center gap-2 rounded-full border border-ink/15 bg-paper/70 px-4 text-[0.92rem] hover:border-ink/35";
  if (href) return <Link href={href} className={cls} data-testid={testId}>{icon} {children}</Link>;
  return <button ref={buttonRef} type="button" onClick={onClick} aria-pressed={pressed} className={cls} data-testid={testId}>{icon} {children}</button>;
}
