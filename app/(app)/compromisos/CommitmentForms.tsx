"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import {
  editCommitmentAction, proposeCommitmentAction, requestCommitmentChangeAction, signCommitmentAction, withdrawCommitmentAction,
} from "@/app/actions";
import { tapePattern } from "@/components/paper";
import { useToast } from "@/components/Toast";
import { COMMITMENT_CHANGE_MAX, COMMITMENT_DETAIL_MAX, COMMITMENT_TITLE_MAX } from "@/lib/commitments";
import { readDraft, removeDraft, writeDraft } from "@/lib/drafts";
import { feel } from "@/lib/feel";
import { clipCodePoints } from "@/lib/playlist";
import type { Commitment } from "@/lib/types";

const field = "mt-1.5 block min-h-12 w-full rounded-md border border-line bg-paper px-3.5 text-[1rem] outline-none focus:border-ink/40";
const primary = "press min-h-12 rounded-full bg-terracota-ink px-5 font-medium text-paper disabled:opacity-60";
const secondary = "press min-h-12 rounded-full border border-ink/25 px-5 disabled:opacity-60";
const quiet = "press min-h-12 rounded-full px-4 text-ink-soft underline decoration-ink/30 underline-offset-4 hover:text-ink disabled:opacity-60";

/** Manda una acción una sola vez: un segundo toque puede llegar antes de que React repinte el botón. */
function useSend() {
  const [pending, start] = useTransition();
  const sending = useRef(false);
  const send = (task: () => Promise<void>, onCrash: () => void) => {
    if (sending.current) return;
    sending.current = true;
    start(async () => {
      try {
        await task();
      } catch {
        onCrash();
      } finally {
        sending.current = false;
      }
    });
  };
  return [pending, send] as const;
}

type Text = { title: string; detail: string };
/** El borrador de una edición guarda además lo que había a la vista al abrirla. */
type EditDraft = Text & { revision: number; requestRevision: number };

const isText = (v: unknown): v is Text => typeof (v as Text | null)?.title === "string" && typeof (v as Text).detail === "string";
const isEditDraft = (v: unknown): v is EditDraft => isText(v) && typeof (v as EditDraft).revision === "number" && typeof (v as EditDraft).requestRevision === "number";
const isMessage = (v: unknown): v is string => typeof v === "string";

const draftKey = (userId: string, spaceId: string, what: string) => `noticas:compromisos:${userId}:${spaceId}:${what}`;

/** Título y detalle, para proponer y para cambiar. Lo escrito no se pierde si algo falla. */
function TextForm({
  heading, submitLabel, initial, focusOnMount, pending, error, onChange, onSubmit, onCancel, testId,
}: {
  heading: string;
  submitLabel: string;
  initial: Text;
  /** No robar el foco cuando el formulario se abre solo, con un borrador. */
  focusOnMount: boolean;
  pending: boolean;
  error: string | null;
  onChange: (text: Text) => void;
  onSubmit: (title: string, detail: string) => void;
  onCancel: () => void;
  testId: string;
}) {
  const [title, setTitle] = useState(initial.title);
  const [detail, setDetail] = useState(initial.detail);
  const titleInput = useRef<HTMLInputElement>(null);
  const headingId = useId();
  const titleCountId = useId();
  const detailCountId = useId();
  // Solo al abrir.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (focusOnMount) titleInput.current?.focus({ preventScroll: true }); }, []);

  return (
    <form
      noValidate
      aria-labelledby={headingId}
      className="flex flex-col gap-4"
      onSubmit={(e) => { e.preventDefault(); onSubmit(title, detail); }}
      onKeyDown={(e) => { if (e.key === "Escape" && !pending) onCancel(); }}
      data-testid={testId}
    >
      <h2 id={headingId} className="font-serif text-[1.25rem] leading-snug">{heading}</h2>
      <label className="block text-[0.95rem]">
        El compromiso, en pocas palabras
        <input
          ref={titleInput}
          value={title}
          disabled={pending}
          onChange={(e) => { const next = clipCodePoints(e.target.value, COMMITMENT_TITLE_MAX); setTitle(next); onChange({ title: next, detail }); }}
          aria-describedby={titleCountId}
          placeholder="Por ejemplo, decirnos las cosas con calma"
          className={field}
          data-testid="commitment-title"
        />
        <span id={titleCountId} className="mt-1 block text-right text-[0.8rem] tabular-nums text-ink-soft">{Array.from(title).length}/{COMMITMENT_TITLE_MAX}</span>
      </label>
      <label className="block text-[0.95rem]">
        Detalle <span className="text-ink-soft">(opcional)</span>
        <textarea
          value={detail}
          disabled={pending}
          onChange={(e) => { const next = clipCodePoints(e.target.value, COMMITMENT_DETAIL_MAX); setDetail(next); onChange({ title, detail: next }); }}
          aria-describedby={detailCountId}
          rows={4}
          className={`${field} py-3`}
          data-testid="commitment-detail"
        />
        <span id={detailCountId} className="mt-1 block text-right text-[0.8rem] tabular-nums text-ink-soft">{Array.from(detail).length}/{COMMITMENT_DETAIL_MAX}</span>
      </label>
      {error && <p role="alert" className="rounded-md bg-rosa/60 px-3 py-2 text-[0.92rem]" data-testid="commitment-error">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={pending} className={primary} data-testid="commitment-save">{pending ? "Guardando…" : submitLabel}</button>
        <button type="button" onClick={onCancel} disabled={pending} className={quiet}>Cancelar</button>
      </div>
    </form>
  );
}

export function ProposeCommitment({ spaceId, userId, partnerName }: { spaceId: string; userId: string; partnerName: string }) {
  // Nulo: cerrado. `restored` distingue un borrador recuperado de un toque en el botón.
  const [form, setForm] = useState<(Text & { restored: boolean }) | null>(null);
  const open = form !== null;
  const key = draftKey(userId, spaceId, "new");
  const [error, setError] = useState<string | null>(null);
  const [pending, send] = useSend();
  const trigger = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  const toast = useToast();

  useEffect(() => {
    const draft = readDraft(key, isText);
    // Sincronización única con localStorage al montar (no existe en el servidor).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (draft) setForm({ ...draft, restored: true });
  }, [key]);

  // Al cerrar, el foco vuelve al botón: no se pierde.
  useEffect(() => {
    if (!open && wasOpen.current) trigger.current?.focus({ preventScroll: true });
    wasOpen.current = open;
  }, [open]);

  const close = () => { removeDraft(key); setForm(null); setError(null); };
  const submit = (title: string, detail: string) => {
    setError(null);
    if (!title.trim()) { setError("Ponle un título corto al compromiso."); return; }
    send(async () => {
      const r = await proposeCommitmentAction({ spaceId, title, detail });
      if (!r.ok) { setError(r.error); return; }
      close();
      toast(`Listo. Ahora falta la firma de ${partnerName}.`);
    }, () => setError("No pudimos guardar el compromiso. Inténtalo nuevamente."));
  };

  if (!form) {
    return (
      <div>
        <button ref={trigger} type="button" onClick={() => setForm({ title: "", detail: "", restored: false })} className={primary} data-testid="commitment-new">
          Proponer un compromiso
        </button>
      </div>
    );
  }
  return (
    <div className="paper paper-crema max-w-xl p-6">
      <TextForm
        heading={`Proponerle un compromiso a ${partnerName}`} submitLabel="Proponer" initial={form} focusOnMount={!form.restored}
        pending={pending} error={error} onChange={(text) => writeDraft(key, text)} onSubmit={submit} onCancel={close} testId="commitment-form"
      />
    </div>
  );
}

type Mode =
  | { kind: "view" }
  /** `revision` y `requestRevision`: lo que se había visto al abrir la edición. */
  | ({ kind: "edit"; restored: boolean } & EditDraft)
  | { kind: "withdraw" }
  | { kind: "ask" }
  /** La versión que se está por firmar: si cambia, la confirmación se cierra. */
  | { kind: "sign"; revision: number };

/**
 * Un compromiso sin sellar. Quien lo propuso lo cambia o lo retira; la otra
 * persona lo firma o pide un cambio. La base exige lo mismo.
 */
export function PendingCommitment({
  commitment, mine, spaceId, userId, partnerName, paused, hasPartner,
}: {
  commitment: Commitment;
  mine: boolean;
  spaceId: string;
  userId: string;
  partnerName: string;
  paused: boolean;
  hasPartner: boolean;
}) {
  const [mode, setMode] = useState<Mode>({ kind: "view" });
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  // La versión que quien firma ya vio en esta pantalla: un cambio se avisa antes de dejar firmar.
  const [seen, setSeen] = useState(commitment.revision);
  const [pending, send] = useSend();
  const toast = useToast();
  const titleId = useId();
  const messageCountId = useId();
  const confirmRef = useRef<HTMLDivElement>(null);
  const askInput = useRef<HTMLTextAreaElement>(null);

  const editKey = draftKey(userId, spaceId, `${commitment.id}:edit`);
  const askKey = draftKey(userId, spaceId, `${commitment.id}:ask`);

  // Lo que quedó a medias vuelve a abrirse, con lo que se había visto entonces.
  useEffect(() => {
    if (paused || !hasPartner) return;
    if (mine) {
      const draft = readDraft(editKey, isEditDraft);
      // Sincronización única con localStorage al montar (no existe en el servidor).
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (draft) setMode({ kind: "edit", restored: true, ...draft });
      return;
    }
    const draft = readDraft(askKey, isMessage);
    if (draft !== null) {
      setMessage(draft);
      setMode({ kind: "ask" });
    }
    // Solo al montar: después manda lo que hay en pantalla.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const changed = !mine && commitment.revision !== seen;
  // Lo que cambió desde que se abrió la edición (otro teléfono, o un pedido nuevo).
  const stale = mode.kind === "edit" && (mode.revision !== commitment.revision || mode.requestRevision !== commitment.requestRevision);
  const signing = mode.kind === "sign" && mode.revision === commitment.revision && !changed;

  useEffect(() => {
    if (signing || mode.kind === "withdraw") confirmRef.current?.focus({ preventScroll: true });
    if (mode.kind === "ask") askInput.current?.focus({ preventScroll: true });
  }, [signing, mode.kind]);

  const view = () => { setMode({ kind: "view" }); setError(null); };
  const cancelEdit = () => { removeDraft(editKey); view(); };
  const cancelAsk = () => { removeDraft(askKey); view(); };
  const openEdit = () => {
    setError(null);
    setMode({
      kind: "edit", restored: false, title: commitment.title, detail: commitment.detail ?? "",
      revision: commitment.revision, requestRevision: commitment.requestRevision,
    });
  };
  const openAsk = () => {
    setError(null);
    setMessage(readDraft(askKey, isMessage) ?? commitment.changeRequest ?? "");
    setMode({ kind: "ask" });
  };
  const type = (text: Text) => {
    if (mode.kind !== "edit") return;
    writeDraft(editKey, { ...text, revision: mode.revision, requestRevision: mode.requestRevision });
    // Queda en el modo para que «Ya lo vi» no pierda lo escrito.
    setMode({ ...mode, ...text });
  };
  const acknowledge = () => {
    if (mode.kind !== "edit") return;
    const seenNow = { revision: commitment.revision, requestRevision: commitment.requestRevision };
    writeDraft(editKey, { title: mode.title, detail: mode.detail, ...seenNow });
    setMode({ ...mode, ...seenNow });
    setError(null);
  };
  const typeMessage = (next: string) => {
    const clipped = clipCodePoints(next, COMMITMENT_CHANGE_MAX);
    setMessage(clipped);
    writeDraft(askKey, clipped);
  };
  const report = (text: string) => { setError(text); toast(text, "error"); };
  const crashed = () => report("No pudimos completar eso. Inténtalo nuevamente.");

  const save = (title: string, detail: string) => {
    if (mode.kind !== "edit") return;
    setError(null);
    if (!title.trim()) { setError("Ponle un título corto al compromiso."); return; }
    const { revision, requestRevision } = mode;
    send(async () => {
      const r = await editCommitmentAction({ id: commitment.id, revision, requestRevision, title, detail });
      if (!r.ok) { report(r.error); return; }
      cancelEdit();
      toast("Cambios guardados.");
    }, crashed);
  };

  const withdraw = () => send(async () => {
    const r = await withdrawCommitmentAction(commitment.id);
    if (!r.ok) { view(); report(r.error); return; }
    toast("Compromiso retirado.");
  }, crashed);

  const ask = () => {
    setError(null);
    if (!message.trim()) { setError("Cuenta qué cambiarías."); return; }
    send(async () => {
      const r = await requestCommitmentChangeAction({ id: commitment.id, revision: seen, message });
      if (!r.ok) { report(r.error); return; }
      setMessage("");
      cancelAsk();
      toast(`Listo. ${partnerName} verá lo que pediste.`);
    }, crashed);
  };

  const sign = (revision: number) => {
    setError(null);
    send(async () => {
      // Siempre la versión que se confirmó, no la que haya ahora.
      const r = await signCommitmentAction({ id: commitment.id, revision });
      if (!r.ok) { view(); report(r.error); return; }
      feel("sello");
      toast("Firmado. Ya rige entre los dos.");
    }, crashed);
  };

  return (
    <article className="paper paper-mantequilla flex flex-col gap-3 p-5 pt-7" style={{ ["--r" as string]: "0deg" }} aria-labelledby={titleId} data-testid="pending-commitment">
      <span className="tape" data-pattern={tapePattern(commitment.id)} />
      <h3 id={titleId} className="break-words font-serif text-[1.25rem] leading-snug" data-testid="commitment-name">{commitment.title}</h3>
      {commitment.detail && <p className="print-text whitespace-pre-line break-words" data-testid="commitment-text">{commitment.detail}</p>}
      <p className="meta text-[0.85rem]" data-testid="commitment-status">
        {mine
          ? commitment.changeRequest ? `${partnerName} pidió un cambio.` : hasPartner ? `Lo propusiste tú. Falta la firma de ${partnerName}.` : "Lo propusiste tú. La otra persona ya no está en este espacio."
          : commitment.changeRequest ? `Lo propone ${partnerName}. Pediste un cambio.` : `Lo propone ${partnerName}. Falta tu firma.`}
      </p>
      {commitment.changeRequest && (
        <blockquote className="whitespace-pre-line break-words border-l-2 border-terracota pl-3 text-[0.98rem]" data-testid="commitment-request">
          {commitment.changeRequest}
        </blockquote>
      )}
      {changed && (
        <div role="status" className="flex flex-col items-start gap-2 rounded-md bg-paper px-3 py-2 text-[0.92rem]" data-testid="commitment-changed">
          <p>El texto cambió mientras lo mirabas. Léelo de nuevo antes de firmar.</p>
          <button type="button" onClick={() => { setSeen(commitment.revision); view(); }} className={secondary} data-testid="commitment-reread">
            Ya leí la nueva versión
          </button>
        </div>
      )}
      {error && mode.kind !== "edit" && <p role="alert" className="rounded-md bg-rosa/60 px-3 py-2 text-[0.92rem]" data-testid="commitment-error">{error}</p>}

      {stale && !paused && (
        <div role="status" className="flex flex-col items-start gap-2 rounded-md bg-paper px-3 py-2 text-[0.92rem]" data-testid="commitment-stale">
          <p>Algo cambió mientras editabas: revísalo arriba. Lo que escribiste sigue aquí.</p>
          <button type="button" onClick={acknowledge} className={secondary} data-testid="commitment-stale-seen">Ya lo vi</button>
        </div>
      )}

      {paused || changed ? null : mode.kind === "edit" ? (
        <TextForm
          heading="Cambiar la propuesta" submitLabel="Guardar cambios" initial={mode} focusOnMount={!mode.restored}
          pending={pending} error={error} onChange={type} onSubmit={save} onCancel={cancelEdit} testId="commitment-edit-form"
        />
      ) : signing ? (
        <div ref={confirmRef} tabIndex={-1} role="group" aria-label="Confirmar la firma" className="flex flex-col gap-3 rounded-md bg-paper p-4 outline-none" data-testid="sign-confirm">
          <p className="break-words font-serif text-[1.05rem]">Vas a firmar «{commitment.title}».</p>
          <p className="text-[0.95rem]">
            Al firmar queda sellado y rige desde hoy: <strong>nunca se podrá editar ni borrar</strong>, ni por ti ni por {partnerName}. Solo desaparece si se borra el espacio completo.
          </p>
          {commitment.changeRequest && (
            <p className="text-[0.95rem]" data-testid="sign-open-request">
              El cambio que pediste sigue abierto: si firmas, se sella el texto tal como está ahora y tu pedido se descarta.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={pending} onClick={() => sign(mode.revision)} className={primary} data-testid="sign-confirm-yes">
              {pending ? "Firmando…" : "Sí, firmar para siempre"}
            </button>
            <button type="button" disabled={pending} onClick={view} className={quiet}>Todavía no</button>
          </div>
        </div>
      ) : mode.kind === "withdraw" ? (
        <div ref={confirmRef} tabIndex={-1} role="group" aria-label="Confirmar que se retira" className="flex flex-wrap items-center gap-2 outline-none">
          <p className="text-[0.95rem]">¿Retirar esta propuesta?</p>
          <button type="button" disabled={pending} onClick={withdraw} className={secondary} data-testid="commitment-withdraw-confirm">
            {pending ? "Retirando…" : "Sí, retirar"}
          </button>
          <button type="button" disabled={pending} onClick={view} className={quiet}>No</button>
        </div>
      ) : mode.kind === "ask" ? (
        <form
          noValidate
          className="flex flex-col gap-3"
          onSubmit={(e) => { e.preventDefault(); ask(); }}
          onKeyDown={(e) => { if (e.key === "Escape" && !pending) cancelAsk(); }}
          data-testid="change-form"
        >
          <label className="block text-[0.95rem]">
            ¿Qué cambiarías?
            <textarea
              ref={askInput}
              value={message}
              disabled={pending}
              onChange={(e) => typeMessage(e.target.value)}
              aria-describedby={messageCountId}
              rows={3}
              className={`${field} py-3`}
              data-testid="change-message"
            />
            <span id={messageCountId} className="mt-1 block text-right text-[0.8rem] tabular-nums text-ink-soft">{Array.from(message).length}/{COMMITMENT_CHANGE_MAX}</span>
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={pending} className={primary} data-testid="change-send">{pending ? "Enviando…" : "Enviar"}</button>
            <button type="button" disabled={pending} onClick={cancelAsk} className={quiet}>Cancelar</button>
          </div>
        </form>
      ) : mine ? (
        <div className="flex flex-wrap gap-2">
          {hasPartner && <button type="button" onClick={openEdit} className={secondary} data-testid="commitment-edit">Editar</button>}
          <button type="button" onClick={() => setMode({ kind: "withdraw" })} className={quiet} data-testid="commitment-withdraw">Retirar</button>
        </div>
      ) : hasPartner ? (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => { setError(null); setMode({ kind: "sign", revision: commitment.revision }); }} className={primary} data-testid="commitment-sign">Firmar</button>
          <button type="button" onClick={openAsk} className={quiet} data-testid="commitment-ask">
            {commitment.changeRequest ? "Cambiar mi pedido" : "Pedir un cambio"}
          </button>
        </div>
      ) : null}
    </article>
  );
}
