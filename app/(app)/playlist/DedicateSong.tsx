"use client";

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState, useTransition } from "react";
import { dedicateSongAction, deleteDedicationAction } from "@/app/actions";
import { IconMusic } from "@/components/icons";
import { LinkField } from "@/components/LinkField";
import { useCalm } from "@/components/Sensory";
import { useToast } from "@/components/Toast";
import { feel } from "@/lib/feel";
import { linkProblem } from "@/lib/link";
import { clipCodePoints, DEDICATION_MESSAGE_MAX, playlistSong } from "@/lib/playlist";
import { SONG_PROVIDER_NAME } from "@/lib/song";

const field = "mt-1.5 block min-h-12 w-full rounded-md border border-line bg-paper px-3.5 text-[1rem] outline-none focus:border-ink/40";

/** Por qué el enlace no sirve para la playlist (el mismo texto que el servidor) o null. */
function songProblem(value: string): string | null {
  if (!value.trim()) return null;
  return linkProblem(value) ?? (playlistSong(value.trim()) ? null : "Solo se pueden dedicar canciones de YouTube o Spotify.");
}

/**
 * «Dedicar una canción»: un enlace de YouTube o Spotify y un mensaje corto. Es un
 * formulario que se abre en la misma página (como el de recuerdos): sin hoja que
 * tape el teclado del teléfono. Del texto pegado se queda con el primer enlace,
 * igual que el editor de noticas.
 */
export function DedicateSong({ spaceId, partnerName }: { spaceId: string; partnerName: string }) {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  // Un segundo envío (Enter dos veces seguidas) puede llegar antes de que React repinte el botón.
  const sending = useRef(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const reduce = useCalm();
  const toast = useToast();

  const problem = songProblem(url);
  const song = url.trim() && !problem ? playlistSong(url.trim()) : null;

  // Al abrir, el foco pasa al campo del enlace; al cerrar vuelve al botón, no se pierde.
  const form = useRef<HTMLFormElement>(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (open) form.current?.querySelector("input")?.focus({ preventScroll: true });
    else if (wasOpen.current) trigger.current?.focus({ preventScroll: true });
    wasOpen.current = open;
  }, [open]);

  const close = () => { setOpen(false); setError(null); };

  const submit = () => {
    if (sending.current) return;
    setError(null);
    if (!url.trim()) { setError("Pega el enlace de una canción de YouTube o Spotify."); return; }
    if (problem) { setError(problem); return; }
    sending.current = true;
    start(async () => {
      try {
        const r = await dedicateSongAction({ spaceId, musicUrl: url, message });
        if (!r.ok) { setError(r.error); return; }
        feel("sello");
        setUrl(""); setMessage("");
        close();
        toast(`Listo. ${partnerName} ya puede escucharla.`);
      } catch {
        setError("No pudimos guardar la canción. Inténtalo nuevamente.");
      } finally {
        sending.current = false;
      }
    });
  };

  return (
    <div>
      {!open && (
        <button
          ref={trigger}
          type="button"
          onClick={() => setOpen(true)}
          className="press inline-flex min-h-12 items-center gap-2 rounded-full bg-terracota-ink px-5 font-medium text-paper hover:bg-[#7a4433]"
          data-testid="dedicate-open"
        >
          <IconMusic size={20} /> Dedicar una canción
        </button>
      )}
      <AnimatePresence initial={false}>
        {open && (
          <motion.form
            ref={form}
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2, ease: [0.23, 1, 0.32, 1] }}
            className="paper paper-crema flex max-w-xl flex-col gap-4 p-6"
            aria-labelledby="dedicar-titulo"
            noValidate
            onSubmit={(e) => { e.preventDefault(); submit(); }}
            onKeyDown={(e) => { if (e.key === "Escape" && !pending) close(); }}
            data-testid="dedicate-form"
          >
            <h2 id="dedicar-titulo" className="font-serif text-[1.25rem] leading-snug">Dedicarle una canción a {partnerName}</h2>
            <div>
              <LinkField
                value={url}
                onChange={setUrl}
                problem={problem}
                label="Enlace de la canción"
                placeholder="Pega el enlace de YouTube o Spotify"
                testId="dedicate-link"
                hint={false}
              />
              {/* La región existe siempre para que el aviso se anuncie cuando aparece. */}
              <span aria-live="polite" className="block">
                {song && (
                  <span className="mt-1 block text-[0.85rem] text-ink-soft" data-testid="dedicate-hint">
                    Es de {SONG_PROVIDER_NAME[song.provider]}: se podrá escuchar aquí mismo.
                  </span>
                )}
              </span>
            </div>
            <label className="block text-[0.95rem]">
              Un mensaje <span className="text-ink-soft">(opcional)</span>
              <textarea
                value={message}
                // Se cuentan puntos de código, como la base: un emoji vale uno (maxLength contaría dos).
                onChange={(e) => setMessage(clipCodePoints(e.target.value, DEDICATION_MESSAGE_MAX))}
                rows={2}
                aria-describedby="dedicar-contador"
                placeholder="Para cuando manejes, para el domingo…"
                className={`${field} py-3`}
                data-testid="dedicate-message"
              />
              <span id="dedicar-contador" className="mt-1 block text-right text-[0.8rem] tabular-nums text-ink-soft">
                {Array.from(message).length}/{DEDICATION_MESSAGE_MAX}
              </span>
            </label>
            {error && <p role="alert" className="rounded-md bg-rosa/60 px-3 py-2 text-[0.92rem]" data-testid="dedicate-error">{error}</p>}
            <div className="flex flex-wrap gap-2">
              <button type="submit" disabled={pending} className="press min-h-12 rounded-full bg-terracota-ink px-5 font-medium text-paper disabled:opacity-60" data-testid="dedicate-send">
                {pending ? "Guardando…" : "Dedicar"}
              </button>
              <button type="button" onClick={close} disabled={pending} className="press min-h-12 rounded-full px-4 text-ink-soft hover:text-ink disabled:opacity-60">
                Cancelar
              </button>
            </div>
          </motion.form>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Quitar una canción dedicada por quien mira (con una confirmación). Las que vienen de una notica no se quitan desde aquí. */
export function DeleteDedication({ id }: { id: string }) {
  const [pending, start] = useTransition();
  const [ask, setAsk] = useState(false);
  const toast = useToast();
  const button = "press inline-flex min-h-11 items-center rounded-full px-3";
  if (!ask) {
    return (
      <button type="button" onClick={() => setAsk(true)} className={`${button} text-ink-soft underline decoration-ink/30 underline-offset-4 hover:text-ink`} data-testid="dedication-remove">
        Quitar
      </button>
    );
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1">
      ¿Seguro?
      <button
        type="button"
        disabled={pending}
        className={`${button} font-medium underline underline-offset-4 disabled:opacity-60`}
        data-testid="dedication-remove-confirm"
        onClick={() => start(async () => {
          const r = await deleteDedicationAction(id);
          if (!r.ok) { toast(r.error, "error"); setAsk(false); }
        })}
      >
        {pending ? "Quitando…" : "Sí, quitar"}
      </button>
      <button type="button" disabled={pending} onClick={() => setAsk(false)} className={`${button} underline underline-offset-4`}>No</button>
    </span>
  );
}
