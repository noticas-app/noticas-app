"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { saveProfileCardAction } from "@/app/actions";
import { useToast } from "@/components/Toast";
import {
  CARD_BIRTHDAY_MIN, CARD_EXTRAS_GROUP, CARD_EXTRAS_MAX, CARD_EXTRA_LABEL_MAX, CARD_EXTRA_VALUE_MAX, cardFieldMax, mergeExtras, type CardGroup,
} from "@/lib/card";
import { readDraft, removeDraft, writeDraft } from "@/lib/drafts";
import { clipCodePoints } from "@/lib/playlist";
import type { CardExtra } from "@/lib/types";
import { Answers, CardSheet } from "./CardSheet";

const field = "mt-1.5 block min-h-12 w-full rounded-md border border-line bg-paper px-3.5 text-[1rem] outline-none focus:border-ink/40";
const primary = "press min-h-12 rounded-full bg-terracota-ink px-5 font-medium text-paper disabled:opacity-60";
const openButton = "press inline-flex min-h-11 items-center self-start rounded-full border border-ink/25 px-4 text-[0.95rem]";
const quiet = "press min-h-12 rounded-full px-4 text-ink-soft underline decoration-ink/30 underline-offset-4 hover:text-ink disabled:opacity-60";

/** Lo que se está editando y, para saber qué cambió, lo que había al abrir. */
type Editing<T> = { base: T; values: T };

/**
 * Abrir, editar y guardar una hoja. Lo escrito queda además en el teléfono
 * (clave `noticas:`, se borra al guardar, al cancelar y al cerrar sesión), así
 * que cambiar de pantalla sin querer no lo pierde.
 */
function useSheet<T>(draftKey: string, paused: boolean, isValue: (v: unknown) => v is T, rebase: (draft: Editing<T>) => Editing<T>) {
  const [editing, setEditing] = useState<Editing<T> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const sending = useRef(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const focus = useRef<"form" | "trigger" | null>(null);
  const toast = useToast();

  useEffect(() => {
    if (paused) return;
    const draft = readDraft(draftKey, (v): v is Editing<T> => {
      const d = v as Editing<T> | null;
      return Boolean(d) && isValue(d!.base) && isValue(d!.values);
    });
    // Sincronización única con localStorage al montar (no existe en el servidor).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (draft) setEditing(rebase(draft));
    // Solo al montar: después manda lo que hay en pantalla.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftKey]);

  // El foco sigue a lo que se abre o se cierra, pero solo si lo pidió la persona.
  useEffect(() => {
    if (focus.current === "form") form.current?.querySelector<HTMLElement>("input, textarea, button")?.focus({ preventScroll: true });
    if (focus.current === "trigger") trigger.current?.focus({ preventScroll: true });
    focus.current = null;
  }, [editing]);

  const change = (values: T) => {
    if (!editing) return;
    const next = { base: editing.base, values };
    setEditing(next);
    writeDraft(draftKey, next);
  };
  const openSheet = (next: Editing<T>) => { focus.current = "form"; setEditing(next); };
  const close = () => { removeDraft(draftKey); setError(null); focus.current = "trigger"; setEditing(null); };
  const save = (patch: object) => {
    if (sending.current) return;
    sending.current = true;
    setError(null);
    start(async () => {
      try {
        const r = await saveProfileCardAction(patch);
        if (!r.ok) { setError(r.error); return; }
        toast("Guardado.", "calm");
        close();
      } catch {
        setError("No pudimos guardar. Lo que escribiste sigue aquí, inténtalo nuevamente.");
      } finally {
        sending.current = false;
      }
    });
  };

  return { editing: paused ? null : editing, error, pending, trigger, form, change, openSheet, close, save };
}

function Actions({ pending, error, onCancel }: { pending: boolean; error: string | null; onCancel: () => void }) {
  return (
    <>
      {error && <p role="alert" className="rounded-md bg-rosa/60 px-3 py-2 text-[0.92rem]" data-testid="card-error">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={pending} className={primary} data-testid="card-save">{pending ? "Guardando…" : "Guardar"}</button>
        <button type="button" onClick={onCancel} disabled={pending} className={quiet}>Cancelar</button>
      </div>
    </>
  );
}

const isValues = (v: unknown): v is Record<string, string> =>
  Boolean(v) && typeof v === "object" && !Array.isArray(v) && Object.values(v as object).every((x) => typeof x === "string");

const isExtras = (v: unknown): v is CardExtra[] =>
  Array.isArray(v) && v.every((e) => typeof e?.label === "string" && typeof e?.value === "string");

/** Un grupo de la ficha propia: se lee y, al abrirlo, se llena. */
export function GroupEditor({
  group, values, spaceId, userId, paused, today,
}: {
  group: CardGroup;
  values: Record<string, string>;
  spaceId: string;
  userId: string;
  paused: boolean;
  today: string;
}) {
  const saved = Object.fromEntries(group.fields.map((f) => [f.key, values[f.key] ?? ""]));
  // Un borrador recuperado: lo que se cambió se conserva; lo demás muestra lo guardado ahora.
  const rebase = (draft: { base: Record<string, string>; values: Record<string, string> }) => {
    const changed = (key: string) => (draft.values[key] ?? "") !== (draft.base[key] ?? "");
    const pick = (from: Record<string, string>) => Object.fromEntries(group.fields.map((f) => [f.key, changed(f.key) ? from[f.key] ?? "" : saved[f.key]]));
    return { base: pick(draft.base), values: pick(draft.values) };
  };
  const { trigger, form, ...sheet } = useSheet(`noticas:nosotros:${userId}:${spaceId}:${group.id}`, paused, isValues, rebase);
  const answers = group.fields.filter((f) => saved[f.key]).map((f) => ({ label: f.label, value: saved[f.key], date: f.date }));
  const editing = sheet.editing;

  return (
    <CardSheet id={group.id} title={group.title}>
      {editing ? (
        <form
          ref={form}
          noValidate
          className="flex flex-col gap-4"
          aria-label={`Editar ${group.title}`}
          onSubmit={(e) => {
            e.preventDefault();
            // Una fecha a medio escribir llega vacía: sin este alto borraría la guardada.
            const date = e.currentTarget.querySelector<HTMLInputElement>('input[type="date"]');
            if (date?.validity.badInput) { date.reportValidity(); return; }
            // Solo lo que cambió desde que se abrió: así no se pisa lo guardado desde otro teléfono.
            const fields = Object.fromEntries(
              group.fields.map((f) => [f.key, editing.values[f.key] ?? ""]).filter(([key, value]) => value !== (editing.base[key] ?? "")),
            );
            if (!Object.keys(fields).length) { sheet.close(); return; }
            sheet.save({ spaceId, fields });
          }}
          onKeyDown={(e) => { if (e.key === "Escape" && !sheet.pending) sheet.close(); }}
        >
          {group.fields.map((f) => {
            const value = editing.values[f.key] ?? "";
            const set = (next: string) => sheet.change({ ...editing.values, [f.key]: f.date ? next : clipCodePoints(next, cardFieldMax(f)) });
            return (
              <label key={f.key} className="block text-[0.95rem]">
                {f.label}
                {f.date ? (
                  <input type="date" min={CARD_BIRTHDAY_MIN} max={today} value={value} disabled={sheet.pending} onChange={(e) => set(e.target.value)} className={field} data-testid={`field-${f.key}`} />
                ) : f.long ? (
                  <textarea rows={2} value={value} disabled={sheet.pending} onChange={(e) => set(e.target.value)} className={`${field} py-3`} data-testid={`field-${f.key}`} />
                ) : (
                  <input value={value} disabled={sheet.pending} onChange={(e) => set(e.target.value)} className={field} data-testid={`field-${f.key}`} />
                )}
              </label>
            );
          })}
          <Actions pending={sheet.pending} error={sheet.error} onCancel={sheet.close} />
        </form>
      ) : (
        <>
          {answers.length ? <Answers answers={answers} /> : <p className="text-[0.95rem] text-ink-soft">Nada todavía.</p>}
          {!paused && (
            <button ref={trigger} type="button" onClick={() => sheet.openSheet({ base: saved, values: saved })} className={openButton} data-testid={`edit-${group.id}`}>
              {answers.length ? "Editar" : "Completar"}<span className="visually-hidden"> {group.title}</span>
            </button>
          )}
        </>
      )}
    </CardSheet>
  );
}

/** «Lo tuyo»: pares de nombre y respuesta que cada quien se inventa. */
export function ExtrasEditor({ extras, spaceId, userId, paused }: { extras: CardExtra[]; spaceId: string; userId: string; paused: boolean }) {
  const { id, title } = CARD_EXTRAS_GROUP;
  const blank = [{ label: "", value: "" }];
  // Un borrador recuperado se junta con lo que se haya guardado desde entonces.
  const rebase = (draft: { base: CardExtra[]; values: CardExtra[] }) => {
    const values = mergeExtras(extras, draft.base, draft.values);
    return { base: extras, values: values.length ? values : blank };
  };
  const { trigger, form, ...sheet } = useSheet(`noticas:nosotros:${userId}:${spaceId}:${id}`, paused, isExtras, rebase);
  const editing = sheet.editing;

  return (
    <CardSheet id={id} title={title}>
      {editing ? (
        <form
          ref={form}
          noValidate
          className="flex flex-col gap-5"
          aria-label={`Editar ${title}`}
          onSubmit={(e) => { e.preventDefault(); sheet.save({ spaceId, fields: {}, extras: editing.values, extrasBase: editing.base }); }}
          onKeyDown={(e) => { if (e.key === "Escape" && !sheet.pending) sheet.close(); }}
        >
          {editing.values.map((row, i) => {
            const set = (patch: Partial<CardExtra>) => sheet.change(editing.values.map((r, j) => (j === i ? { ...r, ...patch } : r)));
            return (
              <fieldset key={i} className="flex flex-col gap-2">
                <legend className="visually-hidden">Dato {i + 1}</legend>
                <label className="block text-[0.95rem]">
                  Nombre
                  <input value={row.label} disabled={sheet.pending} onChange={(e) => set({ label: clipCodePoints(e.target.value, CARD_EXTRA_LABEL_MAX) })} placeholder="Por ejemplo, mi equipo" className={field} data-testid="extra-label" />
                </label>
                <label className="block text-[0.95rem]">
                  Respuesta
                  <input value={row.value} disabled={sheet.pending} onChange={(e) => set({ value: clipCodePoints(e.target.value, CARD_EXTRA_VALUE_MAX) })} className={field} data-testid="extra-value" />
                </label>
                <button type="button" disabled={sheet.pending} onClick={() => sheet.change(editing.values.filter((_, j) => j !== i))} className={`${quiet} self-start`}>
                  Quitar<span className="visually-hidden"> el dato {i + 1}</span>
                </button>
              </fieldset>
            );
          })}
          {editing.values.length < CARD_EXTRAS_MAX ? (
            <button type="button" disabled={sheet.pending} onClick={() => sheet.change([...editing.values, { label: "", value: "" }])} className={openButton} data-testid="extra-add">
              Agregar otro dato
            </button>
          ) : (
            <p className="text-[0.9rem] text-ink-soft">Puedes tener hasta {CARD_EXTRAS_MAX} datos tuyos.</p>
          )}
          <Actions pending={sheet.pending} error={sheet.error} onCancel={sheet.close} />
        </form>
      ) : (
        <>
          {extras.length ? <Answers answers={extras} /> : <p className="text-[0.95rem] text-ink-soft">Lo que quieras contar y no esté arriba.</p>}
          {!paused && (
            <button ref={trigger} type="button" onClick={() => sheet.openSheet({ base: extras, values: extras.length ? extras : blank })} className={openButton} data-testid={`edit-${id}`}>
              {extras.length ? "Editar" : "Agregar"}<span className="visually-hidden"> {title}</span>
            </button>
          )}
        </>
      )}
    </CardSheet>
  );
}
