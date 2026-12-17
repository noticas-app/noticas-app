import { useId } from "react";
import type { NoteSummary } from "@/lib/types";
import { PostageStamp } from "./illustrations";
import { Envelope, paperClass, paperVars } from "./paper";
import { WaxSeal } from "./WaxSeal";

/**
 * La primera vez, una notica recibida llega cerrada: la carta con sello de
 * lacre, las demás dobladas y los «Abre cuando…» en su sobre. Un solo toque la
 * abre. El contenido no está aquí: el servidor no lo manda hasta que se abre.
 */
export function ClosedNote({
  note, from, opening, calm, onOpen,
}: {
  note: Pick<NoteSummary, "id" | "kind" | "envelopeTitle" | "paperStyle" | "paperColor" | "stamp">;
  from: string;
  opening: boolean;
  /** Con menos movimiento el sello y el doblez no se animan: solo se abre. */
  calm: boolean;
  onOpen: () => void;
}) {
  const hintId = useId();
  const moving = opening && !calm;
  const ritual = note.kind === "abre_cuando" ? "envelope" : note.paperStyle === "carta" ? "seal" : "fold";
  const { label, hint, testId } = {
    envelope: { label: `Abrir el sobre: ${note.envelopeTitle}`, hint: "Toca el sobre para romper el sello y abrirlo.", testId: "open-envelope" },
    seal: { label: `Romper el sello y abrir la carta de ${from}`, hint: "Toca el sello para abrirla.", testId: "break-seal" },
    fold: { label: `Desdoblar la notica de ${from}`, hint: "Está doblada. Tócala para desdoblarla.", testId: "unfold-note" },
  }[ritual];

  return (
    <div className="flex flex-col items-start gap-4" data-testid="closed-note" data-ritual={ritual}>
      <div className="closed-note relative w-full max-w-md" data-opening={moving || undefined}>
        {ritual === "envelope" ? (
          <Envelope color={note.paperColor} testId="open-when-envelope" stamp={note.stamp} uid={note.id} sealBroken={moving}>
            <p className="text-[0.85rem] text-ink-meta">Ábrelo cuando…</p>
            <p className="mt-1 font-serif text-[1.35rem] leading-snug text-ink">{note.envelopeTitle}</p>
          </Envelope>
        ) : (
          <div
            className={`${paperClass(note.paperStyle, note.paperColor)} ${ritual === "seal" ? "closed-letter min-h-60" : "closed-fold min-h-40"} flex flex-col`}
            style={{ ...paperVars(note.id), ["--r" as string]: "0deg" }}
          >
            {note.stamp !== "ninguna" && <PostageStamp kind={note.stamp} size={44} uid={`closed-${note.id}`} className="absolute right-4 top-4 z-[1]" />}
            {ritual === "seal" ? (
              <>
                <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                  <path className="letter-flap" d="M0 0L50 56L100 0z" />
                  <path className="letter-creases" d="M0 100L40 46M100 100L60 46" />
                </svg>
                <span className="absolute left-1/2 top-[56%] -translate-x-1/2 -translate-y-1/2">
                  <WaxSeal size={76} broken={moving} />
                </span>
                <p className="mt-auto p-4 text-center font-serif text-[1.05rem] text-ink">Una carta de {from}</p>
              </>
            ) : (
              <>
                <p className="px-6 pt-5 font-serif text-[1.15rem] text-ink">Una notica de {from}</p>
                <span className="fold-flap" aria-hidden="true" />
              </>
            )}
          </div>
        )}
        <button
          type="button"
          onClick={onOpen}
          aria-label={label}
          aria-describedby={hintId}
          aria-disabled={opening || undefined}
          className="absolute inset-0 z-[2] cursor-pointer rounded-[6px]"
          data-testid={testId}
        />
      </div>
      <p id={hintId} className="text-[0.95rem] text-ink-soft" role="status">{opening ? "Abriendo…" : hint}</p>
    </div>
  );
}
