"use client";

import { motion } from "motion/react";
import { useCalm } from "@/components/Sensory";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useOptimistic, useRef, useState, useTransition, ViewTransition } from "react";
import { archiveNoteAction, deleteNoteAction, favoriteAction, openNoteAction, reactAction } from "@/app/actions";
import { IconArchive, IconBack, IconMemories, IconPen, IconPin, IconReply, IconTrash } from "@/components/icons";
import { ClosedNote } from "@/components/ClosedNote";
import { LinkPending } from "@/components/LinkPending";
import { NoteThumb } from "@/components/NoteThumb";
import { NoteSheet } from "@/components/NoteSheet";
import { OpeningEffect } from "@/components/OpeningEffect";
import { ReadReceipt } from "@/components/ReadReceipt";
import { useToast } from "@/components/Toast";
import { feel } from "@/lib/feel";
import type { Song, SongMeta } from "@/lib/song";
import { editedLabel, type Receipt } from "@/lib/receipts";
import { NoteInlineEditor } from "./NoteInlineEditor";
import { NOTE_REACTIONS, REACTION_EMOJI, REACTION_LABEL, type NoteDetail, type NoteReactionKind, type PaperStyle, type ReactionKind } from "@/lib/types";

/*
 * Cómo se abre cada papel la primera vez (Emil: una sola animación
 * protagonista, ease-out, solo transform y opacity):
 * post-it se despega del bloc, la cartica y la hoja de cuaderno se desdoblan y
 * la tarjeta se abre sobre su bisagra.
 */
const OPEN: Record<PaperStyle, { initial: Record<string, number>; origin: string; duration: number }> = {
  postit:   { initial: { rotateX: -28, y: -10, opacity: 0 }, origin: "50% 0%", duration: 0.48 },
  carta:    { initial: { scaleY: 0.34, opacity: 0.4 }, origin: "50% 0%", duration: 0.62 },
  tarjeta:  { initial: { rotateY: -72, opacity: 0.3 }, origin: "0% 50%", duration: 0.58 },
  cuaderno: { initial: { scaleY: 0.5, opacity: 0.4 }, origin: "50% 0%", duration: 0.52 },
};

/** Lo que tarda en romperse el sello o levantarse el doblez antes de pedir el contenido. */
const BREAK_MS = 380;
/** Pasado esto sin contenido, se vuelve a cerrar para poder intentarlo otra vez. */
const OPEN_DEADLINE_MS = 12_000;

const REACTION_PHRASE: Record<ReactionKind, string> = {
  corazon: "le dejó un corazón",
  abrazo: "te mandó un abrazo",
  sonrisa: "sonrió con tu notica",
  beso: "te mandó un beso",
  ternura: "sintió ternura",
  me_encanta: "amó tu notica",
  me_gusta: "le dio me gusta a tu notica",
  me_divierte: "se divirtió con tu notica",
  me_entristece: "se entristeció con tu notica",
  me_enoja: "se enojó con tu notica",
  me_diablito: "reaccionó con «Me 😈»",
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
  // La primera vez llega cerrada y sin contenido (ver lib/opening.ts). Abrirla
  // guarda la lectura y el servidor responde ya con la notica completa.
  const closed = !mine && !note.isRead;
  const [opening, setOpening] = useState(false);
  // Sello, desdoblado, efecto y foco: solo en la pantalla donde se tocó. Si se
  // abre en otro dispositivo, aquí simplemente aparece abierta.
  const firstOpen = opening;
  const [effectDone, setEffectDone] = useState(false);
  const sheet = useRef<HTMLDivElement>(null);
  const [justReacted, setJustReacted] = useState<NoteReactionKind | null>(null);
  const [reaction, setReaction] = useOptimistic(note.reaction);
  // A reaction stored before the current six has no button: it is only shown.
  const previousReaction = reaction && !(NOTE_REACTIONS as readonly ReactionKind[]).includes(reaction) ? reaction : null;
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

  // Recién abierta: un roce de papel (si la persona activó los sonidos) y el
  // foco pasa a la notica, porque el botón que se tocó ya no está.
  useEffect(() => {
    if (!firstOpen || closed) return;
    feel("abrir");
    sheet.current?.focus({ preventScroll: true });
  }, [firstOpen, closed]);

  // Cada toque es un intento; uno vencido que responde tarde no deshace el siguiente.
  const attempt = useRef(0);
  const openNote = async () => {
    if (opening) return;
    const current = ++attempt.current;
    setOpening(true);
    if (!reduce) {
      feel("papel");
      await new Promise((r) => setTimeout(r, BREAK_MS));
    }
    // Fuera de una transición: una petición colgada no retiene la pantalla.
    let problem: string | null = null;
    try {
      const r = await openNoteAction(note.id);
      if (!r.ok) problem = r.error;
    } catch {
      problem = "No pudimos abrirla. Revisa tu conexión e inténtalo nuevamente.";
    }
    if (problem && attempt.current === current) {
      toast(problem, "error");
      setOpening(false);
    }
  };

  // Plazo para que llegue el contenido, responda o no la petición.
  useEffect(() => {
    if (!opening || !closed) return;
    const timer = setTimeout(() => {
      attempt.current += 1;
      setOpening(false);
      toast("Está tardando demasiado. Revisa tu conexión y vuelve a tocarla.", "error");
      // Next envía las acciones de a una, así que la colgada frenaría el
      // reintento. Una navegación la descarta (y trae la notica si alcanzó a
      // abrirse). Solo si el servidor responde, para no caer en «sin conexión».
      const path = `/notica/${note.id}`;
      fetch("/api/space", { cache: "no-store", signal: AbortSignal.timeout(5000) })
        .then((r) => { if (r.ok && window.location.pathname === path) router.replace(path, { scroll: false }); })
        .catch(() => {});
    }, OPEN_DEADLINE_MS);
    return () => clearTimeout(timer);
  }, [opening, closed, note.id, router, toast]);
  const how = OPEN[note.paperStyle];

  const react = (k: NoteReactionKind) =>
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
          {note.parent.excerpt
            ? <>En respuesta a «{note.parent.excerpt}{note.parent.excerpt.length >= 140 ? "…" : ""}»</>
            : note.parent.imageOnly ? <>En respuesta a{" "}<NoteThumb url={note.parent.imageUrl} /></> : "En respuesta a una notica que aún no abres"}
        </Link>
      )}

      {closed ? (
        <ViewTransition name={`note-${note.id}`} share="morph" exit="none">
          <div>
            <ClosedNote note={note} from={signerName} opening={opening} calm={reduce} onOpen={openNote} />
          </div>
        </ViewTransition>
      ) : editing ? (
        <NoteInlineEditor note={note} spaceId={spaceId} hand={hand} onDone={closeEditor} />
      ) : (
        // Recién abierta no hereda la transición desde la lista: la anima el desdoblado.
        <ViewTransition name={firstOpen ? `opened-${note.id}` : `note-${note.id}`} share="morph" enter={firstOpen ? "none" : "auto"}>
          <motion.div
            ref={sheet}
            {...(firstOpen ? { tabIndex: -1, role: "group", "aria-label": `Notica abierta, de ${signerName}` } : {})}
            initial={firstOpen && !reduce ? how.initial : false}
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
              tape={firstOpen}
              musicUrl={note.musicUrl}
              linkPreview={linkPreview}
              listen={!mine && !paused ? { spaceId, source: "note", id: note.id } : undefined}
              images={note.attachments}
            />
          </motion.div>
        </ViewTransition>
      )}

      {firstOpen && !closed && !reduce && !effectDone && note.openingEffect !== "ninguno" && (
        <OpeningEffect effect={note.openingEffect} onDone={() => setEffectDone(true)} />
      )}

      {!closed && !mine && !paused && note.status === "sent" && (
        <section aria-label="Responder con un gesto" className="@container flex flex-col gap-3">
          {previousReaction && (
            <p className="text-[0.92rem] text-ink-soft" data-testid="previous-reaction">
              Tu reacción: <span aria-hidden="true">{REACTION_EMOJI[previousReaction]} </span>{REACTION_LABEL[previousReaction]}
            </p>
          )}
          {/* 3x2; con la letra grande pasa a dos columnas para no partir las palabras (rem sigue al tamaño de letra). */}
          <div className="grid max-w-md grid-cols-2 gap-2 @min-[19rem]:grid-cols-3" role="group" aria-label="Reacciones">
            {NOTE_REACTIONS.map((k) => {
              const active = reaction === k;
              return (
                <button
                  key={k}
                  type="button"
                  onClick={() => react(k)}
                  aria-pressed={active}
                  className={`press flex min-h-16 min-w-0 flex-col items-center justify-center gap-1 rounded-[14px] border py-1.5 shadow-[0_1px_0_rgb(84_62_40/.08)] ${active ? "border-terracota-ink bg-mantequilla/70 text-ink" : "border-ink/12 bg-paper/80 text-ink-soft hover:text-ink"}`}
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
                    <span aria-hidden="true" className="text-[1.6rem] leading-none">{REACTION_EMOJI[k]}</span>
                  </motion.span>
                  <span className="max-w-full px-1 text-center text-[0.72rem] leading-tight [overflow-wrap:anywhere]">{REACTION_LABEL[k]}</span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {mine && note.reaction && (
        <p className="flex items-center gap-2 text-[0.98rem]" data-testid="received-reaction">
          <span aria-hidden="true" className="text-[1.5rem] leading-none">{REACTION_EMOJI[note.reaction]}</span>
          {partnerName} {REACTION_PHRASE[note.reaction]}.
        </p>
      )}

      {!closed && !editing && (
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
  if (href) return <Link href={href} className={cls} data-testid={testId}>{icon} {children}<LinkPending /></Link>;
  return <button ref={buttonRef} type="button" onClick={onClick} aria-pressed={pressed} className={cls} data-testid={testId}>{icon} {children}</button>;
}
