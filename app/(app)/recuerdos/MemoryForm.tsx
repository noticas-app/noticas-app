"use client";

import { NoteThumb } from "@/components/NoteThumb";
import { AnimatePresence, motion } from "motion/react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { createMemoryAction, deleteMemoryAction } from "@/app/actions";
import { useToast } from "@/components/Toast";
import { shrinkImage } from "@/lib/shrink-image";

const field = "mt-1.5 block min-h-12 w-full rounded-md border border-line bg-paper px-3.5 text-[1rem] outline-none focus:border-ink/40";

export function MemoryForm({ spaceId, paused, fromNote }: { spaceId: string; paused: boolean; fromNote: { id: string; excerpt: string; imageOnly: boolean; imageUrl: string | null } | null }) {
  // Si la pausa llega con el formulario abierto, no se cierra: se perdería lo escrito.
  const [open, setOpen] = useState(Boolean(fromNote) && !paused);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  const router = useRouter();

  return (
    <div>
      {!open && !paused && (
        <button type="button" onClick={() => setOpen(true)} className="press min-h-11 rounded-full border border-ink/20 bg-paper px-4 text-[0.95rem] hover:border-ink/40" data-testid="new-memory">
          Guardar un recuerdo
        </button>
      )}
      <AnimatePresence initial={false}>
        {open && (
          <motion.form
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2, ease: [0.23, 1, 0.32, 1] }}
            className="paper paper-crema flex max-w-xl flex-col gap-4 p-6"
            action={(fd) =>
              start(async () => {
                setError(null);
                let photo = fd.get("photo");
                if (photo instanceof File && photo.size > 0) {
                  try {
                    const smaller = await shrinkImage(photo);
                    if (smaller !== photo) {
                      photo = new File([smaller], "foto.jpg", { type: "image/jpeg" });
                      fd.set("photo", photo);
                    }
                  } catch {
                    // The browser cannot decode it: send the original and let the server validate it.
                  }
                }
                if (photo instanceof File && photo.size > 8 * 1024 * 1024) { setError("La foto pesa más de 8 MB."); return; }
                const r = await createMemoryAction(fd);
                if (!r.ok) { setError(r.error); return; }
                toast("Recuerdo guardado.");
                setOpen(false);
                if (fromNote) router.replace("/recuerdos");
              })
            }
          >
            <input type="hidden" name="spaceId" value={spaceId} />
            {fromNote && (
              <>
                <input type="hidden" name="noteId" value={fromNote.id} />
                <p className="text-[0.9rem] text-ink-soft">{fromNote.excerpt ? `Desde la notica «${fromNote.excerpt}…»` : fromNote.imageOnly ? <>Desde la notica{" "}<NoteThumb url={fromNote.imageUrl} /></> : "Desde una notica que aún no abres."}</p>
              </>
            )}
            <label className="block text-[0.95rem]">Nombre del recuerdo
              <input name="title" required maxLength={80} className={field} placeholder="Por ejemplo, la tarde del café" data-testid="memory-title" />
            </label>
            <label className="block text-[0.95rem]">Fecha <span className="text-ink-soft">(opcional)</span>
              <input name="memoryDate" type="date" className={field} />
            </label>
            <label className="block text-[0.95rem]">Una descripción corta <span className="text-ink-soft">(opcional)</span>
              <input name="description" maxLength={2000} className={field} />
            </label>
            <label className="block text-[0.95rem]">La anécdota <span className="text-ink-soft">(opcional)</span>
              <textarea name="anecdote" maxLength={2000} rows={3} className={`${field} py-3`} />
            </label>
            <label className="block text-[0.95rem]">Canción <span className="text-ink-soft">(enlace, opcional)</span>
              <input name="songUrl" type="url" inputMode="url" className={field} placeholder="https://open.spotify.com/…" />
            </label>
            <label className="block text-[0.95rem]">Foto <span className="text-ink-soft">(opcional, hasta 8 MB)</span>
              <input name="photo" type="file" accept="image/jpeg,image/png,image/webp" className="mt-1.5 block w-full text-[0.95rem] file:mr-3 file:min-h-11 file:rounded-full file:border-0 file:bg-ink file:px-4 file:text-paper" />
            </label>
            {error && <p role="alert" className="rounded-md bg-rosa/60 px-3 py-2 text-[0.92rem]">{error}</p>}
            <div className="flex flex-wrap gap-2">
              <button type="submit" disabled={pending} className="press min-h-12 rounded-full bg-terracota-ink px-5 font-medium text-paper disabled:opacity-60">
                {pending ? "Guardando…" : "Guardar recuerdo"}
              </button>
              <button type="button" onClick={() => setOpen(false)} className="press min-h-12 rounded-full px-4 text-ink-soft hover:text-ink">Cancelar</button>
            </div>
          </motion.form>
        )}
      </AnimatePresence>
    </div>
  );
}

export function DeleteMemory({ id }: { id: string }) {
  const [pending, start] = useTransition();
  const [ask, setAsk] = useState(false);
  const toast = useToast();
  if (!ask) return <button type="button" onClick={() => setAsk(true)} className="text-ink-soft underline underline-offset-4">Quitar</button>;
  return (
    <span className="inline-flex items-center gap-2">
      ¿Seguro?
      <button type="button" disabled={pending} className="font-medium underline underline-offset-4"
        onClick={() => start(async () => { const r = await deleteMemoryAction(id); if (!r.ok) toast(r.error, "error"); })}>
        Sí, quitar
      </button>
      <button type="button" onClick={() => setAsk(false)} className="underline underline-offset-4">No</button>
    </span>
  );
}
