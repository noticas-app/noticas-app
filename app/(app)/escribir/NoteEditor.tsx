"use client";

import { AnimatePresence, motion } from "motion/react";
import { useCalm } from "@/components/Sensory";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { removeDraftImageAction, saveNoteAction } from "@/app/actions";
import { IconBack, IconClose, IconDraw, IconEye, IconLink, IconPhoto } from "@/components/icons";
import { NoteSheet } from "@/components/NoteSheet";
import { NoteThumb } from "@/components/NoteThumb";
import { LinkField } from "@/components/LinkField";
import { OpeningEffect } from "@/components/OpeningEffect";
import { PostageStamp, Signature } from "@/components/illustrations";
import { paperClass } from "@/components/paper";
import { SignaturePad } from "@/components/SignaturePad";
import { feel } from "@/lib/feel";
import { shrinkImage } from "@/lib/shrink-image";
import { parseStrokes, sheetToPng, type Stroke } from "@/lib/drawing";
import { useOnline } from "@/components/OfflineBanner";
import { useToast } from "@/components/Toast";
import {
  bogotaLocalToIso, formatWhen, isoToBogotaInputs, presetToIso, SCHEDULE_LABEL, todayInBogota, type SchedulePreset,
} from "@/lib/time";
import {
  INK_LABEL, INKS, OPENING_EFFECT_LABEL, OPENING_EFFECTS, PAPER_COLOR_LABEL, PAPER_COLORS, PAPER_STYLE_LABEL, PAPER_STYLES, STAMP_LABEL, STAMPS,
  type Attachment, type Ink, type NoteKind, type OpeningEffectKind, type PaperColor, type PaperStyle, type Stamp,
} from "@/lib/types";
import { isValidLink, linkProblem } from "@/lib/validation";
import { DrawingPad } from "./DrawingPad";

export type EditorInitial = {
  id: string | null;
  content: string;
  paperColor: PaperColor;
  paperStyle: PaperStyle;
  ink: Ink;
  stamp: Stamp;
  openingEffect: OpeningEffectKind;
  signed: boolean;
  kind: NoteKind;
  envelopeTitle: string | null;
  musicUrl: string | null;
  scheduledAt: string | null;
  parentNoteId: string | null;
  status: "draft" | "sent";
  /** Images already stored with the note. */
  images?: Attachment[];
};

type Draft = {
  content: string; paperColor: PaperColor; paperStyle: PaperStyle; kind: NoteKind; ink: Ink; stamp: Stamp; signed: boolean;
  openingEffect: OpeningEffectKind; envelopeTitle: string; musicUrl: string; preset: SchedulePreset | "fecha"; date: string; time: string;
};

const NO_STROKES: Stroke[] = [];
const PLACEHOLDERS = ["¿Qué le quieres decir hoy?", "Escribe eso que tienes en mente…", "Un poquito de ti para alguien especial"];
const KIND_LABEL: Record<NoteKind, string> = { notica: "Notica", del_dia: "Notica del día", abre_cuando: "Abre cuando…" };
const KIND_HINT: Record<NoteKind, string> = {
  notica: "Aparece en su tablero.",
  del_dia: "Se queda destacada en su inicio durante un día.",
  abre_cuando: "Un sobre que abre cuando lo necesite.",
};
const INK_SWATCH: Record<Ink, string> = { grafito: "#37332f", azul: "#2b4a78", sepia: "#6a4430", bosque: "#2e5440" };
const SWATCH: Record<PaperColor, string> = {
  mantequilla: "#f5e6a8", rosa: "#e8bfc5", salvia: "#d5e2cf", azul: "#d7e3ef", lavanda: "#e3d9ed", crema: "#fffdf7",
};

export function NoteEditor({
  me, spaceId, onlySpace, partnerName, hasPartner, initial, parent,
}: {
  me: { id: string; displayName: string; handwriting: boolean; signaturePath: string | null };
  spaceId: string;
  /** Con un solo espacio se pueden recuperar los borradores guardados antes de que hubiera varios. */
  onlySpace: boolean;
  partnerName: string;
  hasPartner: boolean;
  initial: EditorInitial | null;
  parent: { id: string; excerpt: string; imageOnly: boolean; imageUrl: string | null } | null;
}) {
  const router = useRouter();
  const toast = useToast();
  const online = useOnline();
  const reduce = useCalm();
  const [pending, start] = useTransition();

  // Cada espacio guarda sus borradores: lo escrito para alguien no aparece al escribirle a otra persona.
  const draftId = `${initial?.id ?? "nueva"}:${parent?.id ?? ""}`;
  const storageKey = `noticas:borrador:${me.id}:${spaceId}:${draftId}`;
  const legacyKey = onlySpace ? `noticas:borrador:${me.id}:${draftId}` : null;
  const initialSchedule = initial?.scheduledAt ? isoToBogotaInputs(initial.scheduledAt) : null;
  const [d, setD] = useState<Draft>({
    content: initial?.content ?? "",
    paperColor: initial?.paperColor ?? "mantequilla",
    paperStyle: initial?.paperStyle ?? "postit",
    ink: initial?.ink ?? "grafito",
    stamp: initial?.stamp ?? "ninguna",
    openingEffect: initial?.openingEffect ?? "ninguno",
    signed: initial?.signed ?? true,
    kind: initial?.kind ?? "notica",
    envelopeTitle: initial?.envelopeTitle ?? "",
    musicUrl: initial?.musicUrl ?? "",
    preset: initialSchedule ? "fecha" : "ahora",
    date: initialSchedule?.date ?? todayInBogota(),
    time: initialSchedule?.time ?? "07:00",
  });
  const [noteId, setNoteId] = useState<string | null>(initial?.id ?? null);
  /** What came back from this device; "Empezar de cero" discards this and nothing else. */
  const [restored, setRestored] = useState<{ text: string | null; strokes: Stroke[] } | null>(null);
  const [discarding, setDiscarding] = useState(false);
  const [placeholder] = useState(() => PLACEHOLDERS[new Date().getDate() % PLACEHOLDERS.length]);
  const [photo, setPhoto] = useState<{ blob: Blob; url: string } | null>(null);
  const [drawing, setDrawing] = useState<{ strokes: Stroke[]; url: string } | null>(null);
  const [drawingOpen, setDrawingOpen] = useState(false);
  const [removingDrawing, setRemovingDrawing] = useState(false);
  const [saved, setSaved] = useState<Attachment[]>(initial?.images ?? []);
  const [removingSaved, setRemovingSaved] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const [panel, setPanel] = useState<null | "music">(d.musicUrl ? "music" : null);
  const [showPreview, setShowPreview] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [signature, setSignature] = useState<string | null>(me.signaturePath);
  const [details, setDetails] = useState(Boolean(initial && (initial.ink !== "grafito" || initial.stamp !== "ninguna")));
  const [signing, setSigning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Cada elección reproduce una muestra; el número reinicia la animación.
  const [sample, setSample] = useState(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  /** Once sent, a pending autosave must not bring the local draft back. */
  const sent = useRef(false);

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((prev) => ({ ...prev, [k]: v }));

  // The strokes not yet stored with the note stay on this device, like the text.
  const drawingKey = `${storageKey}:dibujo`;
  function keepStrokes(strokes: Stroke[]) {
    try {
      if (strokes.length) localStorage.setItem(drawingKey, JSON.stringify(strokes));
      else localStorage.removeItem(drawingKey);
    } catch {}
  }

  // Recupera un borrador local (si se cerró la app o se perdió la conexión).
  useEffect(() => {
    try {
      let saved = localStorage.getItem(storageKey);
      if (!saved && legacyKey) {
        saved = localStorage.getItem(legacyKey);
        if (saved) {
          localStorage.setItem(storageKey, saved);
          localStorage.removeItem(legacyKey);
        }
      }
      const strokes = parseStrokes(localStorage.getItem(drawingKey));
      if (strokes.length) {
        // Sincronización única con localStorage al montar (no existe en el servidor).
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setDrawing({ strokes, url: sheetToPng(strokes) });
      }
      let text: string | null = null;
      if (saved) {
        const parsed = JSON.parse(saved) as Draft;
        if (parsed.content && parsed.content !== (initial?.content ?? "")) text = parsed.content;
        if (text !== null || strokes.length) setD((prev) => ({ ...prev, ...parsed }));
      }
      if (text !== null || strokes.length) setRestored({ text, strokes });
    } catch {}
  }, [storageKey, legacyKey, drawingKey, initial?.content]);

  useEffect(() => {
    const t = setTimeout(() => {
      try {
        if (!sent.current && (d.content.trim() || drawing)) localStorage.setItem(storageKey, JSON.stringify(d));
      } catch {}
    }, 400);
    return () => clearTimeout(t);
  }, [d, drawing, storageKey]);

  const hand = me.handwriting && d.content.length <= 320;
  const scheduledIso = useMemo(() => {
    if (d.preset === "ahora") return null;
    if (d.preset === "fecha") return d.date && d.time ? bogotaLocalToIso(d.date, d.time) : null;
    return presetToIso(d.preset);
  }, [d.preset, d.date, d.time]);
  const musicProblem = linkProblem(d.musicUrl);
  const images = [
    ...saved,
    ...(photo ? [{ id: "p", url: photo.url, type: "photo" as const }] : []),
    ...(drawing ? [{ id: "d", url: drawing.url, type: "drawing" as const }] : []),
  ];

  const restoredText = restored !== null && restored.text !== null;
  // Still the recovered drawing (maybe with more strokes), not one made afterwards.
  const restoredDrawing = Boolean(drawing && restored?.strokes.some((s) => drawing.strokes.includes(s)));
  const editedSince = (restoredText && d.content !== restored!.text)
    || (restoredDrawing && (drawing!.strokes.length !== restored!.strokes.length || drawing!.strokes.some((s, i) => s !== restored!.strokes[i])));

  function startOver() {
    try { localStorage.removeItem(storageKey); } catch {}
    if (restoredDrawing) { setDrawing(null); keepStrokes([]); }
    if (restoredText) setD((p) => ({ ...p, content: initial?.content ?? "" }));
    setRestored(null);
    setDiscarding(false);
  }

  // Only a draft of one's own: sent and scheduled notes keep their images.
  const canRemoveSaved = noteId !== null && (initial?.status ?? "draft") === "draft";

  async function removeSaved(imageId: string) {
    setError(null);
    setRemoving(true);
    try {
      const r = await removeDraftImageAction(noteId!, imageId);
      if (!r.ok) { setError(r.error); return; }
      setSaved((prev) => prev.filter((img) => img.id !== imageId));
      setRemovingSaved(null);
    } catch {
      setError("No pudimos quitar la imagen. Inténtalo nuevamente.");
    } finally {
      setRemoving(false);
    }
  }

  function submit(send: boolean) {
    setError(null);
    if (send && !d.content.trim() && !images.length) { setError("Escribe algo o agrega una imagen antes de dejarla."); textarea.current?.focus(); return; }
    if (send && d.kind === "abre_cuando" && !d.envelopeTitle.trim()) { setError("Ponle un título al sobre: «Ábrelo cuando…»"); return; }
    if (musicProblem) { setError(musicProblem); return; }
    if (send && scheduledIso && new Date(scheduledIso) <= new Date()) { setError("Esa hora ya pasó. Elige una más adelante o envíala ahora."); return; }
    if (!online) { toast("Por ahora estamos sin conexión. Tu notica queda guardada aquí y la puedes enviar cuando vuelva la señal."); return; }

    const fd = new FormData();
    fd.set("payload", JSON.stringify({
      spaceId,
      ...(noteId ? { id: noteId } : {}),
      content: d.content,
      paperColor: d.paperColor,
      paperStyle: d.paperStyle,
      ink: d.ink,
      stamp: d.stamp,
      openingEffect: d.openingEffect,
      signed: d.signed,
      kind: d.kind,
      envelopeTitle: d.kind === "abre_cuando" ? d.envelopeTitle : null,
      musicUrl: d.musicUrl.trim() || null,
      scheduledAt: scheduledIso,
      parentNoteId: parent?.id ?? initial?.parentNoteId ?? null,
      send,
    }));
    if (photo) fd.set("photo", new File([photo.blob], "foto", { type: photo.blob.type }));

    start(async () => {
      if (drawing) {
        // La CSP no deja que fetch() lea direcciones data:, así que se decodifica aquí.
        const bytes = Uint8Array.from(atob(drawing.url.slice(drawing.url.indexOf(",") + 1)), (c) => c.charCodeAt(0));
        fd.set("drawing", new File([bytes], "dibujo.png", { type: "image/png" }));
      }
      let r: Awaited<ReturnType<typeof saveNoteAction>>;
      try {
        r = await saveNoteAction(fd);
      } catch {
        // The request itself failed: everything stays on screen to try again.
        setError("No pudimos guardar tu notica. Tu mensaje sigue aquí, inténtalo nuevamente.");
        return;
      }
      /** What the server stored is part of the note now: never uploaded again. */
      const keepStored = (noteId: string, imageIds: string[]) => {
        setNoteId(noteId);
        // Same order as they were sent; only the first `imageIds.length` made it.
        const sentImages = [
          ...(photo ? [{ url: photo.url, type: "photo" as const }] : []),
          ...(drawing ? [{ url: drawing.url, type: "drawing" as const }] : []),
        ];
        const uploaded = imageIds.map((id, i) => ({ ...sentImages[i], id }));
        setSaved((prev) => [...prev, ...uploaded]);
        // Something chosen while the request was on its way stays.
        if (uploaded.some((img) => img.type === "photo")) setPhoto((current) => (current === photo ? null : current));
        if (uploaded.some((img) => img.type === "drawing")) {
          setDrawing((current) => (current === drawing ? null : current));
          keepStrokes([]);
        }
      };
      if (!r.ok) {
        if (r.draft) keepStored(r.draft.id, r.draft.imageIds);
        setError(r.error);
        return;
      }
      keepStored(r.id, r.imageIds);
      setRestored(null);
      setDiscarding(false);
      if (!send) { toast("Guardada en tus borradores."); return; }
      sent.current = true;
      try { localStorage.removeItem(storageKey); } catch {}
      setLeaving(true);
      feel("doblar");
      setTimeout(() => feel("sello"), reduce ? 0 : 640);
      setTimeout(() => {
        toast(r.scheduled && scheduledIso ? `Quedó lista. Le llegará ${formatWhen(scheduledIso)}.` : "Un poquito de ti acaba de llegar a su rinconcito");
        router.push("/inicio");
      }, reduce ? 0 : 820);
    });
  }

  if (!hasPartner) {
    return (
      <div className="paper paper-crema flex max-w-md flex-col items-start gap-4 p-6">
        <p className="font-serif">Cuando haya otra persona en este espacio vas a poder dejarle noticas.</p>
        <Link href="/inicio" className="press inline-flex min-h-11 items-center rounded-full border border-ink/20 px-4 text-[0.95rem]">Volver al inicio</Link>
      </div>
    );
  }

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6">
      <header className="flex items-center justify-between gap-3">
        <Link href="/inicio" className="press -ml-2 inline-flex min-h-11 items-center gap-1 rounded-full px-2 text-[0.95rem] text-ink-soft hover:text-ink">
          <IconBack size={20} /> Volver
        </Link>
        <button
          type="button"
          onClick={() => setShowPreview((v) => !v)}
          aria-pressed={showPreview}
          className="press inline-flex min-h-11 items-center gap-2 rounded-full px-3 text-[0.95rem] text-ink-soft hover:text-ink"
        >
          <IconEye size={20} /> {showPreview ? "Seguir escribiendo" : "Ver cómo se verá"}
        </button>
      </header>

      <div>
        <h1 className="text-[1.9rem] font-[420] leading-tight">{initial?.id ? (initial.status === "draft" ? "Tu borrador" : "Editar notica") : "Dejar una notica"}</h1>
        <p className="mt-1 text-ink-soft">De {me.displayName}, para {partnerName}.</p>
      </div>

      {parent && (
        <p className="border-l-0 text-[0.92rem] text-ink-soft">
          {parent.excerpt
            ? <>Respondiendo a: <span className="italic">«{parent.excerpt}{parent.excerpt.length >= 120 ? "…" : ""}»</span></>
            : parent.imageOnly ? <>Respondiendo a{" "}<NoteThumb url={parent.imageUrl} /></> : "Respondiendo a una notica que aún no abres."}
        </p>
      )}

      {(restoredText || restoredDrawing) && (
        <div className="flex flex-wrap items-center gap-3 rounded-md bg-salvia/60 px-4 py-3 text-[0.92rem]" role="status" data-testid="draft-restored">
          {restoredText && restoredDrawing ? "Recuperamos lo que estabas escribiendo y tu dibujo."
            : restoredText ? "Recuperamos lo que estabas escribiendo." : "Recuperamos tu dibujo."}
          {!discarding ? (
            <button type="button" className="underline" onClick={() => (restoredDrawing || editedSince ? setDiscarding(true) : startOver())}>
              Empezar de cero
            </button>
          ) : (
            <span className="flex w-full flex-wrap items-center gap-2" data-testid="confirm-start-over">
              <span>
                {restoredText && restoredDrawing ? "¿Descartar el texto y el dibujo recuperados?" : restoredDrawing ? "¿Descartar el dibujo recuperado?" : "¿Descartar el texto recuperado?"}
                {editedSince ? " También se va lo que cambiaste después." : ""}
              </span>
              <button type="button" className="press min-h-11 rounded-full bg-ink px-4 text-paper" onClick={startOver}>Sí, descartar</button>
              <button type="button" className="press min-h-11 rounded-full px-3" onClick={() => setDiscarding(false)}>No</button>
            </span>
          )}
        </div>
      )}

      {/* Al enviar: la hoja se dobla en tres (como una carta) y sale volando hacia su rinconcito. */}
      <motion.div
        data-testid="paper-stage"
        data-leaving={leaving || undefined}
        animate={leaving
          ? (reduce
            ? { opacity: 0, transition: { duration: 0.15 } }
            : {
                scaleY: [1, 0.34, 0.34, 0.34],
                rotateX: [0, 18, 0, 0],
                y: [0, 0, -6, -120],
                x: [0, 0, 0, 60],
                scale: [1, 1, 0.92, 0.5],
                rotate: [0, 0, -2, -9],
                opacity: [1, 1, 1, 0],
                transition: { duration: 0.82, times: [0, 0.42, 0.55, 1], ease: [0.23, 1, 0.32, 1] },
              })
          : { scaleY: 1, rotateX: 0, x: 0, y: 0, scale: 1, rotate: 0, opacity: 1 }}
        style={{ transformPerspective: 900, transformOrigin: "50% 50%" }}
      >
        <AnimatePresence mode="wait" initial={false}>
          {showPreview ? (
            <motion.div key="preview" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
              {d.kind === "abre_cuando" && (
                <p className="mb-3 font-serif text-[1.1rem]">Sobre: «{d.envelopeTitle || "Ábrelo cuando…"}»</p>
              )}
              <NoteSheet
                uid={noteId ?? "nueva"}
                content={d.content.trim() ? d.content : images.length ? "" : "…"}
                paperColor={d.paperColor}
                paperStyle={d.paperStyle}
                ink={d.ink}
                stamp={d.stamp}
                hand={hand}
                signerName={me.displayName}
                signaturePath={d.signed ? signature : null}
                dateLabel={scheduledIso ? `Llegará ${formatWhen(scheduledIso)}` : "Llegará ahora"}
                musicUrl={isValidLink(d.musicUrl.trim()) ? d.musicUrl.trim() : null}
                images={images}
              />
            </motion.div>
          ) : (
            <motion.div key="edit" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}
              className={`${paperClass(d.paperStyle, d.paperColor)} ink-${d.ink} ${d.paperStyle === "cuaderno" ? "pr-6 pb-6 pt-8" : "px-6 pb-6 pt-8 sm:px-9"}`}
              data-style={d.paperStyle}>
              {d.paperStyle !== "cuaderno" && <span className="tape" data-pattern="rayas" />}
              {d.stamp !== "ninguna" && <PostageStamp kind={d.stamp} size={44} uid="editor" className="absolute right-4 top-4" />}
              <label htmlFor="content" className="visually-hidden">Tu notica para {partnerName}</label>
              <textarea
                id="content"
                ref={textarea}
                value={d.content}
                onChange={(e) => set("content", e.target.value)}
                placeholder={images.length ? "Si quieres, agrega unas palabras" : placeholder}
                maxLength={4000}
                rows={d.paperStyle === "carta" ? 10 : 6}
                className={`${hand ? "hand text-[1.45rem]" : "print-text"} ink-text block min-h-48 w-full resize-none bg-transparent outline-none placeholder:text-ink/55 ${d.stamp !== "ninguna" ? "pr-12" : ""}`}
                style={{ lineHeight: d.paperStyle === "cuaderno" ? "1.9rem" : "2rem", fontSize: d.paperStyle === "cuaderno" && hand ? "1.32rem" : undefined, fieldSizing: "content" } as React.CSSProperties}
                data-testid="note-content"
                suppressHydrationWarning
              />
              <div className="mt-4 flex items-center justify-between gap-3 text-[0.8125rem] text-ink-soft">
                {d.signed && signature
                  ? <Signature path={signature} label={me.displayName} className="h-9" />
                  : <span className={`${hand ? "hand text-[1.1rem]" : "font-serif italic"} ink-text`}>{me.displayName}</span>}
                {d.content.length > 3400 && <span aria-live="polite">{4000 - d.content.length} caracteres disponibles</span>}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>

      {/* Adjuntos ya elegidos */}
      {images.length > 0 && (
        <div className="flex flex-wrap items-start gap-4" data-testid="chosen-images">
          {saved.map((img) => (
            <figure key={img.id} className="relative w-32 bg-paper p-2 shadow-[var(--paper-shadow)]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={img.url} alt={img.type === "photo" ? "Foto guardada" : "Dibujo guardado"} className="h-24 w-full object-contain" />
              <figcaption className="mt-1 text-center text-[0.75rem] text-ink-soft">Ya guardada</figcaption>
              {canRemoveSaved && (
                <button type="button" onClick={() => setRemovingSaved(img.id)} className="absolute -right-2 -top-2 grid size-8 place-items-center rounded-full bg-ink text-paper" aria-label={img.type === "photo" ? "Quitar foto guardada" : "Quitar dibujo guardado"}><IconClose size={16} /></button>
              )}
            </figure>
          ))}
          {canRemoveSaved && saved.some((img) => img.id === removingSaved) && (
            <span className="flex flex-wrap items-center gap-2 self-center rounded-2xl bg-rosa/50 py-1 pl-4 pr-1 text-[0.92rem]" data-testid="confirm-remove-saved">
              ¿Quitamos esta imagen del borrador?
              <button type="button" disabled={removing} className="press min-h-11 rounded-full bg-ink px-4 text-paper disabled:opacity-50" onClick={() => removeSaved(removingSaved!)}>Sí, quitar</button>
              <button type="button" className="press min-h-11 rounded-full px-3" onClick={() => setRemovingSaved(null)}>No</button>
            </span>
          )}
          {photo && (
            <figure className="relative w-32 rotate-[-1.5deg] bg-paper p-2 pb-5 shadow-[var(--paper-shadow)]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={photo.url} alt="Foto elegida" className="aspect-square w-full object-cover" />
              <button type="button" onClick={() => setPhoto(null)} className="absolute -right-2 -top-2 grid size-8 place-items-center rounded-full bg-ink text-paper" aria-label="Quitar foto"><IconClose size={16} /></button>
            </figure>
          )}
          {drawing && (
            <figure className="relative w-32 bg-paper p-2 shadow-[var(--paper-shadow)]">
              <button type="button" onClick={() => setDrawingOpen(true)} className="press block w-full" aria-label="Seguir dibujando">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={drawing.url} alt="Tu dibujo" className="h-32 w-full object-contain" />
              </button>
              <button type="button" onClick={() => setRemovingDrawing(true)} className="absolute -right-2 -top-2 grid size-8 place-items-center rounded-full bg-ink text-paper" aria-label="Quitar dibujo"><IconClose size={16} /></button>
            </figure>
          )}
          {drawing && removingDrawing && (
            <span className="flex flex-wrap items-center gap-2 self-center rounded-full bg-rosa/50 py-1 pl-4 pr-1 text-[0.92rem]">
              ¿Quitamos el dibujo?
              <button type="button" className="press min-h-11 rounded-full bg-ink px-4 text-paper" data-testid="confirm-remove-drawing"
                onClick={() => { setDrawing(null); keepStrokes([]); setRemovingDrawing(false); }}>Sí, quitar</button>
              <button type="button" className="press min-h-11 rounded-full px-3" onClick={() => setRemovingDrawing(false)}>No</button>
            </span>
          )}
        </div>
      )}

      {/* Herramientas */}
      <div className="flex flex-col gap-6">
        <fieldset>
          <legend className="mb-2.5 text-[0.95rem] font-medium">Papel</legend>
          <div className="flex flex-wrap items-center gap-2.5">
            {PAPER_COLORS.map((c) => (
              <label key={c} className="press relative cursor-pointer">
                <input type="radio" name="color" value={c} checked={d.paperColor === c} onChange={() => set("paperColor", c)} className="peer visually-hidden" />
                <span
                  className="block size-10 rounded-[3px] shadow-[var(--paper-shadow)] ring-ink ring-offset-2 ring-offset-ground peer-checked:ring-2 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-terracota-ink"
                  style={{ background: SWATCH[c], rotate: `${(PAPER_COLORS.indexOf(c) % 2 ? 1 : -1) * 2}deg` }}
                  title={PAPER_COLOR_LABEL[c]}
                />
                <span className="visually-hidden">{PAPER_COLOR_LABEL[c]}</span>
              </label>
            ))}
            <span className="ml-1 text-[0.85rem] text-ink-soft">{PAPER_COLOR_LABEL[d.paperColor]}</span>
          </div>
        </fieldset>

        <Segmented legend="Estilo" value={d.paperStyle} options={PAPER_STYLES.map((s) => ({ value: s, label: PAPER_STYLE_LABEL[s] }))} onChange={(v) => { feel("papel"); set("paperStyle", v); }} />

        <div>
          <Segmented
            legend="Al abrirla"
            value={d.openingEffect}
            options={OPENING_EFFECTS.map((e) => ({ value: e, label: OPENING_EFFECT_LABEL[e] }))}
            onChange={(v) => { feel("tap"); set("openingEffect", v); setSample((n) => n + 1); }}
          />
          <p className="mt-2 text-[0.85rem] text-ink-soft">
            {/* `reduce` solo se sabe en el navegador: cambia el texto después de elegir, nunca en el primer pintado. */}
            {reduce && sample > 0 ? "Con menos movimiento aquí no se muestra la muestra." : "Se ve una sola vez, cuando la abre por primera vez."}
          </p>
          {sample > 0 && !reduce && d.openingEffect !== "ninguno" && (
            <OpeningEffect key={sample} effect={d.openingEffect} onDone={() => setSample(0)} />
          )}
        </div>

        {/* Detallitos: tinta, estampilla y firma. Plegado para no volver el editor una herramienta de diseño. */}
        <div>
          <button
            type="button"
            aria-expanded={details}
            aria-controls="detallitos"
            onClick={() => setDetails((v) => !v)}
            className="press inline-flex min-h-11 items-center gap-2 text-[0.95rem] font-medium"
            data-testid="details-toggle"
          >
            Detallitos
            <span className="text-[0.85rem] font-normal text-ink-soft">{INK_LABEL[d.ink]}{d.stamp !== "ninguna" ? `, ${STAMP_LABEL[d.stamp].toLowerCase()}` : ""}{d.signed && signature ? ", con firma" : ""}</span>
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" className={`transition-transform duration-200 ${details ? "rotate-180" : ""}`}><path d="M3 5l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
          </button>
          {details && (
            <div id="detallitos" className="mt-3 flex flex-col gap-5">
              <fieldset>
                <legend className="mb-2 text-[0.9rem] text-ink-soft">Tinta</legend>
                <div className="flex flex-wrap gap-2">
                  {INKS.map((k) => (
                    <button key={k} type="button" aria-pressed={d.ink === k} onClick={() => set("ink", k)} data-testid={`ink-${k}`}
                      className={`press inline-flex min-h-11 items-center gap-2 rounded-full border px-3.5 text-[0.9rem] ${d.ink === k ? "border-ink bg-paper" : "border-ink/15 bg-paper/60 hover:border-ink/35"}`}>
                      <span aria-hidden="true" className="block size-4 rounded-full" style={{ background: INK_SWATCH[k], boxShadow: "inset 0 -2px 2px rgb(0 0 0 / .25)" }} />
                      {INK_LABEL[k]}
                    </button>
                  ))}
                </div>
              </fieldset>
              <fieldset>
                <legend className="mb-2 text-[0.9rem] text-ink-soft">Estampilla</legend>
                <div className="flex flex-wrap gap-2">
                  {STAMPS.map((k) => (
                    <button key={k} type="button" aria-pressed={d.stamp === k} onClick={() => { feel("tap"); set("stamp", k); }} aria-label={STAMP_LABEL[k]} title={STAMP_LABEL[k]} data-testid={`stamp-${k}`}
                      className={`press grid size-12 place-items-center rounded-md border ${d.stamp === k ? "border-ink bg-paper" : "border-transparent hover:border-ink/25"}`}>
                      {k === "ninguna" ? <span className="text-[0.75rem] leading-tight text-ink-soft">Sin</span> : <PostageStamp kind={k} size={30} uid={`pick-${k}`} />}
                    </button>
                  ))}
                </div>
              </fieldset>
              <fieldset>
                <legend className="mb-2 text-[0.9rem] text-ink-soft">Firma</legend>
                <label className="flex min-h-11 cursor-pointer items-center gap-3">
                  <input type="checkbox" checked={d.signed} onChange={(e) => set("signed", e.target.checked)} className="size-5 accent-[var(--color-terracota-ink)]" data-testid="signed-toggle" />
                  <span className="text-[0.95rem]">{signature ? "Firmar con mi firma" : "Firmar con mi nombre"}</span>
                </label>
                {!signing ? (
                  <button type="button" className="press mt-1 min-h-11 text-[0.92rem] text-ink-soft underline decoration-ink/30 underline-offset-4 hover:text-ink" onClick={() => setSigning(true)}>
                    {signature ? "Cambiar mi firma" : "Dibujar mi firma"}
                  </button>
                ) : (
                  <div className="mt-2 max-w-md">
                    <SignaturePad name={me.displayName} current={null} onSaved={(p) => { setSignature(p); setSigning(false); }} />
                  </div>
                )}
              </fieldset>
            </div>
          )}
        </div>

        <div>
          <Segmented legend="Tipo" value={d.kind} options={(["notica", "del_dia", "abre_cuando"] as const).map((k) => ({ value: k, label: KIND_LABEL[k] }))} onChange={(v) => set("kind", v)} />
          <p className="mt-2 text-[0.85rem] text-ink-soft">{KIND_HINT[d.kind]}</p>
          {d.kind === "abre_cuando" && (
            <label className="mt-3 block">
              <span className="text-[0.92rem]">Ábrelo cuando…</span>
              <input
                value={d.envelopeTitle}
                onChange={(e) => set("envelopeTitle", e.target.value)}
                maxLength={80}
                placeholder="Escribe el título del sobre"
                className="mt-1.5 block min-h-12 w-full rounded-md border border-line bg-paper px-3.5 text-[1rem] outline-none focus:border-ink/40"
                data-testid="envelope-title"
              />
            </label>
          )}
        </div>

        <fieldset>
          <legend className="mb-2.5 text-[0.95rem] font-medium">Agregar</legend>
          <div className="flex flex-wrap gap-2">
            <ToolButton onClick={() => fileInput.current?.click()} icon={<IconPhoto size={20} />} label={photo ? "Cambiar foto" : "Foto"} />
            <ToolButton onClick={() => { textarea.current?.blur(); setRemovingDrawing(false); setDrawingOpen(true); }} icon={<IconDraw size={20} />} label="Dibujo" />
            <ToolButton onClick={() => setPanel(panel === "music" ? null : "music")} icon={<IconLink size={20} />} label="Enlace" pressed={panel === "music"} />
          </div>
          <input
            ref={fileInput}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/heic"
            className="visually-hidden"
            tabIndex={-1}
            aria-hidden="true"
            data-testid="photo-input"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              try {
                const blob = await shrinkImage(f);
                if (blob.size > 8 * 1024 * 1024) { setError("La imagen pesa más de 8 MB."); return; }
                setPhoto({ blob, url: URL.createObjectURL(blob) });
              } catch {
                setError("No pudimos leer esa imagen. Prueba con otra.");
              }
            }}
          />
          {drawingOpen && (
            <DrawingPad
              initial={drawing?.strokes ?? NO_STROKES}
              onChange={keepStrokes}
              onDone={(strokes, url) => { setDrawing({ strokes, url }); keepStrokes(strokes); setDrawingOpen(false); }}
              onClose={() => { keepStrokes(drawing?.strokes ?? []); setDrawingOpen(false); }}
            />
          )}
          {panel === "music" && (
            <LinkField className="mt-4" value={d.musicUrl} onChange={(v) => set("musicUrl", v)} problem={musicProblem} testId="note-music" />
          )}
        </fieldset>

        <fieldset>
          <legend className="mb-2.5 text-[0.95rem] font-medium">¿Cuándo le llega?</legend>
          <div className="flex flex-wrap gap-2">
            {(["ahora", "despiertes", "manana", "termine_dia"] as const).map((p) => (
              <Chip key={p} active={d.preset === p} onClick={() => set("preset", p)}>{SCHEDULE_LABEL[p]}</Chip>
            ))}
            <Chip active={d.preset === "fecha"} onClick={() => set("preset", "fecha")}>Elegir fecha</Chip>
          </div>
          {d.preset === "fecha" && (
            <div className="mt-3 flex flex-wrap gap-3">
              <label className="flex flex-col gap-1 text-[0.85rem] text-ink-soft">
                Día
                <input type="date" value={d.date} min={todayInBogota()} onChange={(e) => set("date", e.target.value)}
                  className="min-h-12 rounded-md border border-line bg-paper px-3 text-[1rem] text-ink" data-testid="schedule-date" />
              </label>
              <label className="flex flex-col gap-1 text-[0.85rem] text-ink-soft">
                Hora
                <input type="time" value={d.time} onChange={(e) => set("time", e.target.value)}
                  className="min-h-12 rounded-md border border-line bg-paper px-3 text-[1rem] text-ink" data-testid="schedule-time" />
              </label>
            </div>
          )}
          {scheduledIso && <p className="mt-2 text-[0.85rem] text-ink-soft">Le llegará {formatWhen(scheduledIso)} (hora de Colombia). Hasta entonces verá un sobre cerrado.</p>}
        </fieldset>
      </div>

      {error && <p role="alert" className="rounded-md bg-rosa/60 px-4 py-3 text-[0.95rem]" data-testid="editor-error">{error}</p>}

      <div className="sticky bottom-0 -mx-5 flex items-center justify-end gap-2 border-t border-line/70 bg-ground/95 px-5 py-4 pb-[calc(1rem+var(--safe-bottom))] backdrop-blur sm:-mx-8 sm:px-8 lg:static lg:mx-0 lg:border-0 lg:bg-transparent lg:px-0">
        {(initial?.status ?? "draft") === "draft" && (
          <button type="button" disabled={pending || removing} onClick={() => submit(false)} className="press min-h-12 whitespace-nowrap rounded-full px-2 text-[0.92rem] text-ink-soft hover:text-ink disabled:opacity-50">
            Guardar borrador
          </button>
        )}
        <button
          type="button"
          disabled={pending || removing}
          onClick={() => submit(true)}
          className="press min-h-12 flex-1 whitespace-nowrap rounded-full bg-terracota-ink px-5 text-[1.02rem] font-medium text-paper shadow-[0_10px_20px_-10px_rgb(139_79_60/.8)] hover:bg-[#7a4433] disabled:opacity-60 sm:flex-none"
          data-testid="send-note"
        >
          {pending ? "Dejándola…" : initial?.status === "sent" ? "Guardar cambios" : "Dejarle esta notica"}
        </button>
      </div>
    </div>
  );
}

function Segmented<T extends string>({ legend, value, options, onChange }: { legend: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <fieldset>
      <legend className="mb-2.5 text-[0.95rem] font-medium">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => <Chip key={o.value} active={value === o.value} onClick={() => onChange(o.value)}>{o.label}</Chip>)}
      </div>
    </fieldset>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`press min-h-11 rounded-full border px-4 text-[0.92rem] ${active ? "border-ink bg-ink text-paper" : "border-ink/15 bg-paper/70 text-ink hover:border-ink/35"}`}
    >
      {children}
    </button>
  );
}

function ToolButton({ onClick, icon, label, pressed }: { onClick: () => void; icon: React.ReactNode; label: string; pressed?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={pressed}
      className={`press inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-[0.92rem] ${pressed ? "border-ink/40 bg-paper" : "border-ink/15 bg-paper/70 hover:border-ink/35"}`}
    >
      {icon} {label}
    </button>
  );
}
