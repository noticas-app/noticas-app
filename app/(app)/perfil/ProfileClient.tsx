"use client";

import { useEffect, useState, useTransition } from "react";
import {
  deleteAccountAction, removePushSubscriptionAction, savePushSubscriptionAction, signOutAction,
  updatePreferencesAction, updateProfileAction,
} from "@/app/actions";
import { useToast } from "@/components/Toast";
import type { Preferences } from "@/lib/types";

const field = "mt-1.5 block min-h-12 w-full rounded-md border border-line bg-paper px-3.5 text-[1rem] outline-none focus:border-ink/40";

export function Toggle({ checked, onChange, label, hint, testId }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string; testId?: string }) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-4 py-3">
      <span>
        <span className="block text-[1rem]">{label}</span>
        {hint && <span className="mt-0.5 block text-[0.85rem] text-ink-soft">{hint}</span>}
      </span>
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} className="peer visually-hidden" data-testid={testId} />
      <span aria-hidden="true" className="relative mt-0.5 h-7 w-12 shrink-0 rounded-full bg-ink/20 transition-colors duration-200 peer-checked:bg-terracota-ink peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-terracota-ink after:absolute after:left-1 after:top-1 after:size-5 after:rounded-full after:bg-paper after:shadow after:transition-transform after:duration-200 after:[transition-timing-function:var(--ease-out)] peer-checked:after:translate-x-5" />
    </label>
  );
}

export function ProfileForm({ displayName, handwriting }: { displayName: string; handwriting: boolean }) {
  const [name, setName] = useState(displayName);
  const [hand, setHand] = useState(handwriting);
  const [pending, start] = useTransition();
  const toast = useToast();
  const save = (n: string, h: boolean) => start(async () => {
    const r = await updateProfileAction(n, h);
    toast(r.ok ? "Listo, quedó guardado." : r.error, r.ok ? "calm" : "error");
  });

  return (
    <section aria-labelledby="tu-perfil" className="flex flex-col gap-3">
      <h2 id="tu-perfil" className="text-[1.35rem] font-[450]">Cómo te ven y cómo lees</h2>
      <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); save(name, hand); }}>
        <label className="min-w-0 flex-1 text-[0.95rem]">Tu nombre
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} required className={field} />
        </label>
        <button type="submit" disabled={pending || name.trim() === displayName} className="press min-h-12 rounded-full bg-ink px-5 text-paper disabled:opacity-40">Guardar</button>
      </form>
      <div className="divide-y divide-line">
        <Toggle
          checked={hand}
          onChange={(v) => { setHand(v); save(name, v); }}
          label="Leer las noticas cortas con letra manuscrita"
          hint="Las largas siempre se muestran con letra de imprenta para leerlas cómodo."
        />
      </div>
    </section>
  );
}

function urlBase64ToUint8Array(base64: string) {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

export function NotificationSettings({ initial, vapidKey, partnerName }: { initial: Preferences; vapidKey: string; partnerName: string }) {
  const [prefs, setPrefs] = useState(initial);
  const [pushState, setPushState] = useState<"unsupported" | "denied" | "off" | "on" | "loading">("loading");
  const [, start] = useTransition();
  const toast = useToast();

  useEffect(() => {
    (async () => {
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !vapidKey) return setPushState("unsupported");
      if (Notification.permission === "denied") return setPushState("denied");
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      setPushState(sub ? "on" : "off");
    })().catch(() => setPushState("unsupported"));
  }, [vapidKey]);

  const update = (p: Preferences) => {
    setPrefs(p);
    start(async () => {
      const r = await updatePreferencesAction(p);
      if (!r.ok) toast(r.error, "error");
    });
  };

  async function enablePush() {
    try {
      setPushState("loading");
      const permission = await Notification.requestPermission();
      if (permission !== "granted") return setPushState(permission === "denied" ? "denied" : "off");
      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(vapidKey) });
      const r = await savePushSubscriptionAction(sub.toJSON());
      if (!r.ok) throw new Error(r.error);
      setPushState("on");
      toast("Listo. Te avisaremos con discreción.");
    } catch {
      setPushState("off");
      toast("No pudimos activar las notificaciones en este dispositivo.", "error");
    }
  }

  async function disablePush() {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    if (sub) {
      await removePushSubscriptionAction(sub.endpoint);
      await sub.unsubscribe();
    }
    setPushState("off");
  }

  return (
    <section aria-labelledby="avisos" className="flex flex-col gap-3">
      <h2 id="avisos" className="text-[1.35rem] font-[450]">Avisos</h2>
      <p className="text-[0.95rem] text-ink-soft">Los avisos nunca muestran lo que dice una notica, ni siquiera con la pantalla bloqueada.</p>
      <div>
        {pushState === "on" && <button type="button" onClick={disablePush} className="press min-h-11 rounded-full border border-ink/20 px-4 text-[0.95rem]">Desactivar avisos en este dispositivo</button>}
        {pushState === "off" && <button type="button" onClick={enablePush} className="press min-h-11 rounded-full bg-ink px-4 text-[0.95rem] text-paper">Activar avisos en este dispositivo</button>}
        {pushState === "denied" && <p className="text-[0.95rem]">Bloqueaste los avisos para Noticas. Puedes permitirlos desde los ajustes del navegador.</p>}
        {pushState === "unsupported" && (
          <p className="text-[0.95rem] text-ink-soft">
            {vapidKey ? "Este navegador no admite avisos. En iPhone, primero agrega Noticas a la pantalla de inicio." : "Los avisos todavía no están configurados en el servidor."}
          </p>
        )}
      </div>
      <div className="divide-y divide-line">
        <Toggle checked={prefs.newNotes} onChange={(v) => update({ ...prefs, newNotes: v })} label="Cuando me dejen una notica" testId="pref-new" />
        <Toggle checked={prefs.surprises} onChange={(v) => update({ ...prefs, surprises: v })} label="Cuando una sorpresa se pueda abrir" />
        <Toggle checked={prefs.reactions} onChange={(v) => update({ ...prefs, reactions: v })} label="Cuando reaccionen a mis noticas" />
        <Toggle
          checked={prefs.thinkingOfYou}
          onChange={(v) => update({ ...prefs, thinkingOfYou: v })}
          label="«Pensé en ti»"
          hint={`Un aviso discreto cuando ${partnerName} piense en ti. Apagado hasta que tú lo decidas.`}
          testId="pref-thinking"
        />
      </div>
    </section>
  );
}

export function AccountSection({ preview }: { preview: boolean }) {
  const [confirm, setConfirm] = useState("");
  const [asking, setAsking] = useState(false);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const clearLocal = () => {
    try {
      Object.keys(localStorage).filter((k) => k.startsWith("noticas:")).forEach((k) => localStorage.removeItem(k));
    } catch {}
  };

  return (
    <section aria-labelledby="cuenta" className="flex flex-col gap-4">
      <h2 id="cuenta" className="text-[1.35rem] font-[450]">Tu cuenta y tus datos</h2>
      <div className="flex flex-wrap gap-2">
        <a href="/api/export" download className="press inline-flex min-h-11 items-center rounded-full border border-ink/20 px-4 text-[0.95rem]">Descargar mis datos</a>
        <form action={() => { clearLocal(); return signOutAction(); }}>
          <button type="submit" className="press min-h-11 rounded-full border border-ink/20 px-4 text-[0.95rem]" data-testid="sign-out">Cerrar sesión</button>
        </form>
      </div>
      {!asking ? (
        <button type="button" onClick={() => setAsking(true)} className="w-fit text-[0.92rem] text-terracota-ink underline underline-offset-4">Borrar mi cuenta y lo que he escrito</button>
      ) : (
        <form
          className="flex max-w-md flex-col gap-3 rounded-md bg-rosa/40 p-4"
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              clearLocal();
              const r = await deleteAccountAction(confirm);
              if (r && !r.ok) setError(r.error);
            });
          }}
        >
          <p className="text-[0.95rem]">Se borrarán tu perfil, las noticas que escribiste, tus fotos, favoritos y reacciones. No se puede deshacer. Descarga tus datos antes si quieres conservarlos.</p>
          <label className="text-[0.95rem]">Escribe «borrar» para confirmar
            <input value={confirm} onChange={(e) => setConfirm(e.target.value)} className={field} autoComplete="off" />
          </label>
          {error && <p role="alert" className="text-[0.92rem] text-terracota-ink">{error}</p>}
          {preview && <p className="text-[0.85rem] text-ink-soft">En la vista previa no se borran cuentas.</p>}
          <div className="flex gap-2">
            <button type="submit" disabled={pending || confirm.trim().toLowerCase() !== "borrar"} className="press min-h-11 rounded-full bg-ink px-4 text-paper disabled:opacity-40">Borrar definitivamente</button>
            <button type="button" onClick={() => setAsking(false)} className="press min-h-11 rounded-full px-4">Cancelar</button>
          </div>
        </form>
      )}
    </section>
  );
}
