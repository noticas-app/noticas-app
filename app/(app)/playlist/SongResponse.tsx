"use client";

import { useEffect, useOptimistic, useRef, useState, useTransition } from "react";
import { setSongCommentAction, setSongReactionAction } from "@/app/actions";
import { useToast } from "@/components/Toast";
import { feel } from "@/lib/feel";
import { clipCodePoints, SONG_COMMENT_MAX } from "@/lib/playlist";
import { REACTION_EMOJI, REACTION_LABEL, SONG_REACTIONS, type SongReactionKind, type SongTarget } from "@/lib/types";

type Response = { reaction: SongReactionKind | null; comment: string | null };

const quiet = "press inline-flex min-h-11 items-center rounded-full px-2.5 text-[0.85rem] text-ink-soft underline decoration-ink/25 underline-offset-4 hover:text-ink disabled:opacity-60";

/** One person's line: their reaction, their comment or both. */
function Said({ who, reaction, comment, testId }: Response & { who: string; testId: string }) {
  return (
    <p className="min-w-0 break-words text-[0.92rem]" data-testid={testId}>
      <span className="text-ink-soft">{who}: </span>
      {reaction && (
        <>
          <span aria-hidden="true">{REACTION_EMOJI[reaction]} </span>
          <span className="font-medium">{REACTION_LABEL[reaction]}</span>
        </>
      )}
      {reaction && comment && <br />}
      {comment}
    </p>
  );
}

/**
 * Under each song: the heard signal, what the partner left and, for the viewer,
 * the five reactions and a short comment (just one, this is not a chat). While
 * paused (`canRespond` false) it is read-only.
 */
export function SongResponse({ song, partnerName, heard, mine, theirs, canRespond }: {
  song: SongTarget; partnerName: string; heard: boolean; mine: Response | null; theirs: Response | null; canRespond: boolean;
}) {
  const [, start] = useTransition();
  const [saving, startSaving] = useTransition();
  const toast = useToast();
  const [reaction, setReaction] = useOptimistic(mine?.reaction ?? null);
  const comment = mine?.comment ?? null;
  /** The draft being typed; null while the form is closed. */
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // A second submit can arrive before React repaints the button.
  const sending = useRef(false);
  const open = draft !== null && canRespond;
  // With the buttons on screen, the pressed one already says which reaction is mine.
  const shownReaction = canRespond ? null : reaction;

  // Opening moves focus to the field; closing returns it to the button that opened it.
  const field = useRef<HTMLTextAreaElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (open) field.current?.focus();
    else if (wasOpen.current) trigger.current?.focus({ preventScroll: true });
    wasOpen.current = open;
  }, [open]);

  if (!canRespond && !heard && !theirs && !comment && !reaction) return null;

  const close = () => { setDraft(null); setError(null); };

  const react = (kind: SongReactionKind) =>
    start(async () => {
      const next = reaction === kind ? null : kind;
      if (next) feel("sello");
      setReaction(next);
      try {
        const r = await setSongReactionAction(song, next);
        if (!r.ok) toast(r.error, "error");
      } catch {
        toast("No pudimos guardar tu reacción. Inténtalo nuevamente.", "error");
      }
    });

  const save = (value: string | null) => {
    if (sending.current) return;
    sending.current = true;
    setError(null);
    startSaving(async () => {
      try {
        const r = await setSongCommentAction(song, value);
        if (r.ok) close();
        else setError(r.error);
      } catch {
        setError("No pudimos guardar tu comentario. Lo que escribiste sigue aquí, inténtalo nuevamente.");
      } finally {
        sending.current = false;
      }
    });
  };

  return (
    <div className="flex flex-col gap-2 border-t border-dashed border-ink/20 pt-2.5" data-testid="song-response">
      {heard && <p className="text-[0.8125rem] text-ink-soft" data-testid="song-heard">{partnerName} ya la escuchó</p>}

      {theirs && <Said who={partnerName} reaction={theirs.reaction} comment={theirs.comment} testId="song-partner-response" />}

      {(comment || shownReaction) && !open && <Said who="Tú" reaction={shownReaction} comment={comment} testId="song-my-response" />}

      {canRespond && !open && (
        <div className="flex flex-col gap-1">
          <div className="grid grid-cols-5 gap-1" role="group" aria-label="Reaccionar a la canción">
            {SONG_REACTIONS.map((kind) => {
              const active = reaction === kind;
              return (
                <button
                  key={kind}
                  type="button"
                  onClick={() => react(kind)}
                  aria-pressed={active}
                  className={`press flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 rounded-[14px] border py-1 ${active ? "border-terracota-ink bg-mantequilla/70 text-ink" : "border-ink/12 text-ink-soft hover:text-ink"}`}
                  data-testid={`song-react-${kind}`}
                >
                  <span aria-hidden="true" className="text-[1.5rem] leading-none">{REACTION_EMOJI[kind]}</span>
                  <span className="text-[0.7rem] leading-tight">{REACTION_LABEL[kind]}</span>
                </button>
              );
            })}
          </div>
          <button ref={trigger} type="button" onClick={() => setDraft(comment ?? "")} className={`${quiet} -ml-2 self-start`} data-testid="song-comment-open">
            {comment ? "Editar comentario" : "Comentar…"}
          </button>
        </div>
      )}

      {open && (
        <form
          className="flex scroll-mb-32 flex-col gap-1.5"
          noValidate
          onSubmit={(e) => { e.preventDefault(); save(draft.trim() || null); }}
          onKeyDown={(e) => { if (e.key === "Escape" && !saving) close(); }}
          data-testid="song-comment-form"
        >
          <label className="block text-[0.85rem] text-ink-soft">
            Tu comentario
            <textarea
              ref={field}
              value={draft}
              // Count code points, like the database: an emoji counts as one.
              onChange={(e) => setDraft(clipCodePoints(e.target.value, SONG_COMMENT_MAX))}
              rows={2}
              className="mt-1 block w-full rounded-md border border-line bg-paper px-3 py-2 text-[1rem] text-ink outline-none focus:border-ink/40"
              data-testid="song-comment-input"
            />
          </label>
          <span className="text-right text-[0.8rem] tabular-nums text-ink-soft">{Array.from(draft).length}/{SONG_COMMENT_MAX}</span>
          {error && <p role="alert" className="rounded-md bg-rosa/60 px-3 py-2 text-[0.88rem]" data-testid="song-comment-error">{error}</p>}
          <div className="flex flex-wrap items-center gap-1">
            <button type="submit" disabled={saving} className="press min-h-11 rounded-full bg-ink px-4 text-[0.92rem] text-paper disabled:opacity-60" data-testid="song-comment-save">
              {saving ? "Guardando…" : "Guardar"}
            </button>
            <button type="button" onClick={close} disabled={saving} className={quiet}>Cancelar</button>
            {comment && (
              <button type="button" onClick={() => save(null)} disabled={saving} className={`${quiet} ml-auto`} data-testid="song-comment-remove">
                Quitar comentario
              </button>
            )}
          </div>
        </form>
      )}
    </div>
  );
}
