"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { editNoteAction } from "@/app/actions";
import { paperClass } from "@/components/paper";
import { SongHint } from "@/components/SongHint";
import { useToast } from "@/components/Toast";
import type { NoteDetail } from "@/lib/types";
import { isMusicUrl } from "@/lib/validation";

const MAX = 4000;

/**
 * Edición de una notica que ya llegó: solo el texto y la canción. El papel, la
 * tinta, las fotos y lo demás quedan como los recibió la otra persona.
 */
export function NoteInlineEditor({
  note, spaceId, hand, onDone,
}: { note: NoteDetail; spaceId: string; hand: boolean; onDone: () => void }) {
  const toast = useToast();
  const [pending, start] = useTransition();
  const [content, setContent] = useState(note.content);
  const [music, setMusic] = useState(note.musicUrl ?? "");
  const [error, setError] = useState<string | null>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  // Al abrir el editor el cursor queda al final del texto, listo para escribir.
  useEffect(() => {
    const el = textarea.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);
  const musicInvalid = music.trim() !== "" && !isMusicUrl(music.trim());
  const left = MAX - content.length;

  function save() {
    setError(null);
    if (!content.trim()) { setError("Escribe algo antes de guardar."); textarea.current?.focus(); return; }
    if (musicInvalid) { setError("Ese enlace no parece de Spotify, Apple Music, YouTube, Deezer o SoundCloud."); return; }
    start(async () => {
      const r = await editNoteAction({ spaceId, id: note.id, content, musicUrl: music.trim() || null });
      if (!r.ok) { setError(r.error); return; }
      toast("Listo, los cambios quedaron guardados.");
      onDone();
    });
  }

  return (
    <div className="flex flex-col gap-4" data-testid="inline-editor">
      <div className={`${paperClass(note.paperStyle, note.paperColor)} ink-${note.ink} px-6 pb-6 pt-8 sm:px-9`} data-style={note.paperStyle}>
        <label htmlFor="edit-content" className="visually-hidden">Texto de tu notica</label>
        <textarea
          id="edit-content"
          ref={textarea}
          value={content}
          onChange={(e) => setContent(e.target.value)}
          maxLength={MAX}
          rows={6}
          className={`${hand ? "hand text-[1.45rem]" : "print-text"} ink-text block min-h-48 w-full resize-none bg-transparent outline-none`}
          style={{ lineHeight: "2rem", fieldSizing: "content" } as React.CSSProperties}
          data-testid="edit-content"
          aria-describedby={error ? "edit-error" : undefined}
        />
        {left < 600 && <p className="mt-2 text-right text-[0.8125rem] text-ink-soft" aria-live="polite">{left} caracteres disponibles</p>}
      </div>

      <label className="block">
        <span className="text-[0.92rem]">Enlace de la canción (opcional)</span>
        <input
          type="url"
          inputMode="url"
          value={music}
          onChange={(e) => setMusic(e.target.value)}
          placeholder="https://open.spotify.com/…"
          aria-invalid={musicInvalid}
          className="mt-1.5 block min-h-12 w-full rounded-md border border-line bg-paper px-3.5 text-[1rem] outline-none focus:border-ink/40 aria-invalid:border-terracota-ink"
          data-testid="edit-music"
        />
        {musicInvalid && <span className="mt-1 block text-[0.85rem] text-terracota-ink">Usa un enlace de Spotify, Apple Music, YouTube, Deezer o SoundCloud.</span>}
        {!musicInvalid && <SongHint value={music} />}
      </label>

      {error && <p id="edit-error" role="alert" className="rounded-md bg-rosa/60 px-4 py-3 text-[0.95rem]" data-testid="edit-error">{error}</p>}

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={pending} onClick={save} className="press min-h-12 rounded-full bg-terracota-ink px-5 font-medium text-paper disabled:opacity-60" data-testid="save-edit">
          {pending ? "Guardando…" : "Guardar cambios"}
        </button>
        <button type="button" disabled={pending} onClick={onDone} className="press min-h-12 rounded-full px-4 text-[0.95rem] text-ink-soft hover:text-ink" data-testid="cancel-edit">
          Cancelar
        </button>
      </div>
    </div>
  );
}
