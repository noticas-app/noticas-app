import { ViewTransition } from "react";
import Link from "next/link";
import type { NoteSummary, PaperColor, PaperStyle, SealedNote, Stamp, Viewer } from "@/lib/types";
import { formatLongDate, formatTime, formatWhen } from "@/lib/time";
import { linkMarkKind } from "@/lib/link";
import { isClosed } from "@/lib/opening";
import { readReceipt, receiptLabel } from "@/lib/receipts";
import { Countdown, LockedSurprise } from "./Countdown";
import { LinkPending } from "./LinkPending";
import { ReadReceipt } from "./ReadReceipt";
import { LINK_CARD_LABEL, LinkMark } from "./LinkMark";
import { PostageStamp, Postmark } from "./illustrations";
import { IconPhoto } from "./icons";
import { WaxSeal } from "./WaxSeal";

function hash(id: string) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return Math.abs(h);
}

/** Rotación mínima y estable, derivada del id (entre −max y max grados). */
export function tilt(id: string, max = 1.6) {
  return (((hash(id) % 1000) / 1000) * 2 - 1) * max;
}

const TAPES = ["rayas", "puntos", "kraft", "lisa"] as const;

/**
 * Variaciones de una hoja: cinta (patrón, ángulo, posición, ancho), tamaño
 * de la esquina doblada y desfase del grano. Estables por id, así cada nota
 * se ve igual siempre pero ninguna es idéntica a otra.
 */
export function paperVars(id: string, opts: { maxTilt?: number } = {}): React.CSSProperties {
  const h = hash(id);
  const n = (k: number, mod: number) => Math.floor(h / k) % mod;
  return {
    ["--r" as string]: `${tilt(id, opts.maxTilt ?? 1.6).toFixed(2)}deg`,
    ["--tape-rot" as string]: `${n(7, 13) - 6}deg`,
    ["--tape-x" as string]: `${34 + n(11, 33)}%`,
    ["--tape-w" as string]: `${62 + n(13, 26)}px`,
    ["--curl" as string]: `${16 + n(17, 11)}px`,
    ["--gx" as string]: `${n(19, 180)}px`,
    ["--gy" as string]: `${n(23, 180)}px`,
    ["--stamp-rot" as string]: `${n(29, 11) - 3}deg`,
  };
}
export function tapePattern(id: string) {
  return TAPES[hash(id) % TAPES.length];
}

export function paperClass(style: PaperStyle, color: PaperColor) {
  return `paper p-${style} paper-${color} ${style === "postit" || style === "carta" ? "paper-curl" : ""}`;
}

/** Manuscrita para notas cortas; letra de imprenta para las largas o si la persona lo prefiere. */
export function prefersHand(viewer: Viewer, content: string) {
  return viewer.me.handwriting && content.length <= 320;
}

export function whoLabel(note: NoteSummary, viewer: Viewer) {
  const partner = viewer.partner?.displayName ?? "tu persona";
  return note.authorId === viewer.me.id ? `Para ${partner}` : `De ${partner}`;
}

const FRESH_MS = 90_000;

export function NoteCard({
  note, viewer, size = "md", mural = false,
}: { note: NoteSummary; viewer: Viewer; size?: "md" | "lg"; mural?: boolean }) {
  const unread = !note.isRead;
  const hand = prefersHand(viewer, note.content);
  // Recibida y sin abrir: se ve cerrada (y el contenido ni siquiera llega hasta aquí).
  const closed = isClosed(note, viewer.me.id);
  const sealedOpenWhen = note.kind === "abre_cuando" && closed;
  // Sent without words: the card shows the picture instead of an empty sheet.
  const imageOnly = !closed && !note.content;
  const delivered = note.deliveredAt ?? note.createdAt;
  // eslint-disable-next-line react-hooks/purity -- marca de "recién llegada", se recalcula en cada render del servidor
  const fresh = unread && Date.now() - new Date(delivered).getTime() < FRESH_MS;
  // Solo las que escribió quien mira y ya llegaron (ver lib/receipts.ts).
  const receipt = readReceipt(note, viewer.me.id);
  // Una notica con canción o enlace lo avisa (cerrada no: sería adelantar la sorpresa).
  const markKind = note.musicUrl && !closed ? linkMarkKind(note.musicUrl) : null;
  const pad = note.paperStyle === "tarjeta" ? "p-6 pt-7" : size === "lg" ? "p-6 pt-7" : "p-5 pt-6";
  return (
    <Link
      href={`/notica/${note.id}`}
      className={`group block rounded-[3px] outline-none ${fresh ? "fresh" : ""}`}
      style={paperVars(note.id, { maxTilt: mural ? 2.6 : 1.6 })}
      aria-label={`${whoLabel(note, viewer)}, ${formatWhen(delivered)}${unread ? ", sin abrir" : ""}${imageOnly ? ", solo una imagen" : ""}${markKind ? `, ${LINK_CARD_LABEL[markKind]}` : ""}${receipt ? `, ${receiptLabel(receipt).toLowerCase()}` : ""}`}
      data-testid="note-card"
      data-unread={unread || undefined}
      data-style={note.paperStyle}
    >
      <ViewTransition name={`note-${note.id}`} share="morph">
        <article
          className={`${paperClass(note.paperStyle, note.paperColor)} ink-${note.ink} lift ${size === "lg" ? "min-h-52" : mural ? "min-h-32" : "min-h-40"} ${pad} flex flex-col`}
        >
          {unread && <span className="tape" data-pattern={tapePattern(note.id)} />}
          {note.stamp !== "ninguna" && !sealedOpenWhen && (
            <PostageStamp kind={note.stamp} size={mural ? 30 : 38} uid={note.id} className="absolute right-3 top-3" />
          )}
          {sealedOpenWhen ? (
            <SealedFace title={note.envelopeTitle ?? "Ábrelo cuando…"} />
          ) : closed ? (
            <ClosedFace style={note.paperStyle} />
          ) : imageOnly ? (
            <ImageFace url={note.previewUrl} className={`${size === "lg" ? "h-56" : "h-40"} ${note.stamp !== "ninguna" ? "mt-6" : ""}`} />
          ) : (
            <p
              className={`note-text ink-text ${hand ? "hand text-[1.32rem] leading-[1.32]" : "print-text text-[1rem]"} ${mural ? "line-clamp-6" : "line-clamp-5"} whitespace-pre-line ${note.stamp !== "ninguna" ? "pr-10" : ""}`}
              style={hand ? undefined : { lineHeight: 1.6 }}
            >
              {note.content}
            </p>
          )}
          <footer className="meta mt-auto flex flex-wrap items-end justify-between gap-x-3 gap-y-0.5 pt-4 text-[0.8125rem]">
            <span className="whitespace-nowrap">{whoLabel(note, viewer)}</span>
            {/* La fecha no se parte; si con las marcas (canción o enlace, visto) no cabe en una columna angosta,
                las marcas bajan a su propia línea en vez de salirse de la hoja. */}
            <span className="inline-flex flex-wrap items-center justify-end gap-x-1.5 gap-y-0.5 tabular-nums">
              <span className="whitespace-nowrap">{formatWhen(delivered)}</span>
              {markKind && <LinkMark kind={markKind} />}
              {receipt && <ReadReceipt receipt={receipt} />}
            </span>
          </footer>
        </article>
      </ViewTransition>
      <LinkPending />
    </Link>
  );
}

function SealedFace({ title }: { title: string }) {
  return (
    <div className="flex flex-1 flex-col items-start gap-2">
      <span className="meta text-[0.8125rem]">Un sobre para</span>
      <p className="font-serif text-[1.3rem] leading-snug text-ink">{title}</p>
    </div>
  );
}

/**
 * The picture of an image-only note, whole (a drawing is never cropped), in a
 * fixed box so lazy loading does not move the list. Whoever uses it names it.
 */
export function ImageFace({ url, className = "h-40" }: { url?: string | null; className?: string }) {
  return (
    <div className={`flex w-full shrink-0 items-center justify-center ${className}`} data-testid="image-face">
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element -- signed, temporary Storage address
        <img src={url} alt="" className="max-h-full max-w-full rounded-[3px] object-contain shadow-[var(--paper-shadow)]" loading="lazy" decoding="async" />
      ) : (
        <span className="grid size-full place-items-center rounded-[3px] bg-ink/5 text-ink/35" data-testid="image-placeholder">
          <IconPhoto size={32} />
        </span>
      )}
    </div>
  );
}

/** La cara de una notica sin abrir: carta con sello o papel doblado. */
function ClosedFace({ style }: { style: PaperStyle }) {
  const letter = style === "carta";
  return (
    <div className="flex flex-1 flex-col items-start gap-2" data-testid="closed-face">
      {letter ? (
        <WaxSeal size={40} />
      ) : (
        <svg width="40" height="40" viewBox="0 0 40 40" aria-hidden="true" className="text-ink">
          <path d="M7 6h26v17H7z" fill="rgb(255 255 255 / .45)" stroke="currentColor" strokeOpacity=".45" strokeWidth="1.4" />
          <path d="M7 23h26l-4 11H11z" fill="rgb(84 62 40 / .14)" stroke="currentColor" strokeOpacity=".45" strokeWidth="1.4" strokeLinejoin="round" />
        </svg>
      )}
      <p className="font-serif text-[1.15rem] leading-snug text-ink">{letter ? "Una carta sellada para ti" : "Una notica doblada para ti"}</p>
    </div>
  );
}

const ENVELOPE_BG: Record<PaperColor, string> = {
  crema: "#f3ecdd", rosa: "#efd3d6", mantequilla: "#f3e6b6", salvia: "#dbe5d5", azul: "#dce6f0", lavanda: "#e6ddee",
};

/** Sobre cerrado con solapa, sello de lacre, estampilla y matasellos. */
export function Envelope({
  color, children, href, label, testId, stamp = "ninguna", postmark, uid = "", sealBroken = false,
}: {
  color: PaperColor; children: React.ReactNode; href?: string; label?: string; testId?: string;
  stamp?: Stamp; postmark?: string; uid?: string; sealBroken?: boolean;
}) {
  const body = (
    <div
      className="relative overflow-hidden rounded-[3px] px-5 pb-5 pt-[5.25rem] shadow-[var(--paper-shadow)]"
      style={{ background: ENVELOPE_BG[color], backgroundImage: "var(--grain)" }}
    >
      {/* Solapa */}
      <svg className="absolute inset-x-0 top-0 h-[58px] w-full" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0 0h100L54 36c-2.4 1.8-5.6 1.8-8 0L0 0z" fill="rgb(255 255 255 / .35)" stroke="rgb(55 51 47 / .14)" strokeWidth=".5" vectorEffect="non-scaling-stroke" />
      </svg>
      {/* Pliegues inferiores, apenas insinuados */}
      <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0 100L42 58M100 100L58 58" stroke="rgb(55 51 47 / .07)" strokeWidth=".5" vectorEffect="non-scaling-stroke" fill="none" />
      </svg>
      <span className="absolute left-1/2 top-[34px] -translate-x-1/2">
        <WaxSeal size={36} broken={sealBroken} />
      </span>
      {stamp !== "ninguna" && <PostageStamp kind={stamp} size={34} uid={`env-${uid}`} className="absolute right-3 top-3" />}
      {postmark && <Postmark label={postmark} size={70} uid={uid} className="absolute right-1 top-[3.1rem] -rotate-6" />}
      <div className="relative">{children}</div>
    </div>
  );
  if (!href) return <div aria-label={label} data-testid={testId}>{body}</div>;
  return (
    <Link href={href} aria-label={label} className="press block" data-testid={testId}>
      {body}
      <LinkPending />
    </Link>
  );
}

const DAY_FMT = new Intl.DateTimeFormat("es-CO", { timeZone: "America/Bogota", day: "numeric", month: "short" });

export function SealedCard({ sealed, viewer }: { sealed: SealedNote; viewer: Viewer }) {
  const when = formatWhen(sealed.deliveredAt);
  // eslint-disable-next-line react-hooks/purity -- hora del servidor para el primer pintado de la cuenta regresiva
  const now = Date.now();
  return (
    <LockedSurprise
      unlockAt={sealed.deliveredAt}
      now={now}
      from={viewer.partner?.displayName ?? "tu persona"}
      href={`/notica/${sealed.id}`}
      whenLabel={when}
      dateText={formatLongDate(sealed.deliveredAt)}
      timeText={formatTime(sealed.deliveredAt)}
    >
      <Envelope
        color={sealed.paperColor}
        testId="sealed-note"
        postmark={DAY_FMT.format(new Date(sealed.deliveredAt)).replace(".", "")}
        uid={sealed.id}
      >
        <p className="font-serif text-[1.05rem] leading-snug text-ink">Una pequeña sorpresa te espera</p>
        <p className="mt-1 text-[0.8125rem] text-ink-meta">Se abre {when}</p>
        <Countdown unlockAt={sealed.deliveredAt} now={now} className="mt-1 block text-[0.95rem] font-medium tabular-nums text-ink" />
      </Envelope>
    </LockedSurprise>
  );
}
