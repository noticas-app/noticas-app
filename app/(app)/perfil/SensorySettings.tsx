"use client";

import { useState, useTransition } from "react";
import { setSensoryAction } from "@/app/actions";
import { useToast } from "@/components/Toast";
import { feel } from "@/lib/feel";
import type { SensoryPrefs } from "@/lib/sensory";
import { Toggle } from "./ProfileClient";

/**
 * Sensaciones: todo lo decorativo y sensorial se puede apagar. Se guarda en
 * este dispositivo (cada teléfono puede tener lo suyo).
 */
export function SensorySettings({ initial, canVibrate }: { initial: SensoryPrefs; canVibrate?: boolean }) {
  const [p, setP] = useState(initial);
  const [, start] = useTransition();
  const toast = useToast();

  const update = (patch: Partial<SensoryPrefs>) => {
    const next = { ...p, ...patch };
    setP(next);
    // Se aplica de una vez en la página, sin esperar al servidor.
    const html = document.documentElement;
    html.dataset.sound = next.sound ? "on" : "off";
    html.dataset.haptics = next.haptics ? "on" : "off";
    if (next.motion === "calma") html.dataset.motion = "calma"; else delete html.dataset.motion;
    if (next.decor) delete html.dataset.decor; else html.dataset.decor = "off";
    if (!next.ambient) delete html.dataset.ambient;
    if (patch.sound) feel("papel");
    if (patch.haptics) feel("sello");
    start(async () => {
      const r = await setSensoryAction(next);
      if (!r.ok) toast("No pudimos guardar eso. Inténtalo nuevamente.", "error");
    });
  };

  return (
    <section aria-labelledby="sensaciones" className="flex flex-col gap-1">
      <h2 id="sensaciones" className="text-[1.35rem] font-[450]">Sensaciones</h2>
      <p className="mb-1 text-[0.92rem] text-ink-soft">Se guardan solo en este dispositivo.</p>
      <div className="divide-y divide-line">
        <Toggle
          checked={p.motion === "calma"}
          onChange={(v) => update({ motion: v ? "calma" : "sistema" })}
          label="Menos movimiento"
          hint="Las noticas aparecen sin doblarse ni desplegarse. Si tu teléfono ya pide reducir el movimiento, Noticas lo respeta siempre."
          testId="pref-calma"
        />
        <Toggle
          checked={p.sound}
          onChange={(v) => update({ sound: v })}
          label="Sonidos de papel"
          hint="Un roce suave al abrir y doblar, y un golpecito al sellar. Apagados por defecto."
          testId="pref-sound"
        />
        <Toggle
          checked={p.haptics}
          onChange={(v) => update({ haptics: v })}
          label="Vibración suave"
          hint={canVibrate === false ? "Este navegador no permite vibrar (en iPhone, Safari no lo soporta)." : "Un toquecito al enviar y al reaccionar, donde el teléfono lo permita."}
          testId="pref-haptics"
        />
        <Toggle
          checked={p.ambient}
          onChange={(v) => update({ ambient: v })}
          label="Luz según la hora"
          hint="Amanecer, día, atardecer y bajo la luna, con la hora de Colombia."
          testId="pref-ambient"
        />
        <Toggle
          checked={p.decor}
          onChange={(v) => update({ decor: v })}
          label="Detalles decorativos"
          hint="Cintas, estampillas, ilustraciones y el giro de cada papel."
          testId="pref-decor"
        />
        <Toggle
          checked={p.vales}
          onChange={(v) => update({ vales: v })}
          label="Vales de cariño"
          hint="Mostrar la colección de vales en el inicio, en recuerdos y en el menú."
          testId="pref-vales"
        />
      </div>
    </section>
  );
}
