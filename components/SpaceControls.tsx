"use client";

import { useState, useTransition } from "react";
import {
  approveSpaceDeletionAction, cancelSpaceDeletionAction, hideSpaceAction, pauseSpaceAction,
  requestSpaceDeletionAction, resumeSpaceAction,
} from "@/app/actions";
import { useToast } from "./Toast";

type Props = {
  spaceId: string;
  /** null cuando no hay otra persona en el espacio. */
  partnerName: string | null;
  paused: boolean;
  pausedByMe: boolean;
  deletion: { mine: boolean; date: string | null } | null;
};

const outline = "press min-h-11 w-fit rounded-full border border-ink/20 bg-paper/70 px-4 text-[0.95rem] hover:border-ink/40 disabled:opacity-60";
const solid = "press min-h-11 rounded-full bg-ink px-4 text-[0.95rem] text-paper disabled:opacity-60";
const quiet = "press min-h-11 rounded-full px-4 text-[0.95rem]";

/** Pausar, ocultar y borrar el espacio que se está viendo. */
export function SpaceControls({ spaceId, partnerName, paused, pausedByMe, deletion }: Props) {
  const [asking, setAsking] = useState<null | "pause" | "delete" | "approve">(null);
  const [pending, start] = useTransition();
  const toast = useToast();
  const act = (action: (id: string) => Promise<{ ok: true } | { ok: false; error: string }>, done: string) =>
    start(async () => {
      const r = await action(spaceId);
      toast(r.ok ? done : r.error, r.ok ? "calm" : "error");
      if (r.ok) setAsking(null);
    });
  const confirm = (testId: string, text: React.ReactNode, label: string, run: () => void) => (
    <div className="flex max-w-md flex-col gap-3 rounded-md bg-rosa/40 p-4" data-testid={testId}>
      <div className="flex flex-col gap-2 text-[0.95rem]">{text}</div>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={pending} className={solid} onClick={run} data-testid="confirm-space">{label}</button>
        <button type="button" className={quiet} onClick={() => setAsking(null)}>No, volver</button>
      </div>
    </div>
  );
  // Un pedido sin aprobar de un espacio que quedó con una sola persona se puede rehacer.
  const awaiting = deletion && !deletion.date && partnerName;

  return (
    <section id="este-espacio" aria-labelledby="este-espacio-titulo" className="flex flex-col gap-4">
      <h2 id="este-espacio-titulo" className="text-[1.35rem] font-[450]">Este espacio</h2>

      <div className="flex flex-col gap-2">
        {pausedByMe ? (
          <>
            <p className="text-[0.92rem] text-ink-soft">Tu pausa está puesta. Solo tú puedes quitarla.</p>
            <button type="button" disabled={pending} className={outline} data-testid="resume-space" onClick={() => act(resumeSpaceAction, "Quitaste tu pausa.")}>Quitar mi pausa</button>
          </>
        ) : asking === "pause" ? (
          confirm("pause-confirm", (
            <>
              <p>Mientras esté en pausa nadie podrá enviar ni cambiar nada aquí: ni noticas, reacciones, vales, canciones dedicadas, recuerdos, planes, fotos o invitaciones. Tampoco llegarán avisos.</p>
              <p>Todo se sigue leyendo y nada se borra. Lo programado que aún no ha llegado vuelve a los borradores de quien lo escribió y no se envía solo.</p>
              <p>Solo tú puedes quitar tu pausa.</p>
            </>
          ), "Sí, pausar", () => act(pauseSpaceAction, "El espacio quedó en pausa."))
        ) : (
          <button type="button" className={outline} data-testid="pause-space" onClick={() => setAsking("pause")}>Pausar este espacio</button>
        )}
      </div>

      {paused && (
        <div className="flex flex-col gap-2">
          <p className="text-[0.92rem] text-ink-soft">
            Ocultarlo solo lo quita de tu lista{partnerName ? `: para ${partnerName} no cambia nada` : ""}. Tu pausa sigue puesta y puedes traerlo de vuelta.
          </p>
          <button type="button" disabled={pending} className={outline} data-testid="hide-space" onClick={() => act(hideSpaceAction, "Lo quitamos de tu lista.")}>Ocultar de mi lista</button>
        </div>
      )}

      <div className="flex flex-col gap-2">
        {deletion?.date ? (
          <>
            <p className="text-[0.95rem]">Este espacio se borrará el {deletion.date}.</p>
            <button type="button" disabled={pending} className={outline} data-testid="cancel-deletion" onClick={() => act(cancelSpaceDeletionAction, "El espacio se queda.")}>Cancelar el borrado</button>
          </>
        ) : awaiting && deletion.mine ? (
          <>
            <p className="text-[0.95rem]">Pediste borrar este espacio. Mientras {partnerName} no lo apruebe, no se borra nada.</p>
            <button type="button" disabled={pending} className={outline} data-testid="cancel-deletion" onClick={() => act(cancelSpaceDeletionAction, "Retiraste el pedido.")}>Retirar el pedido</button>
          </>
        ) : awaiting ? (
          asking === "approve" ? (
            confirm("approve-confirm", (
              <p>Si apruebas, en 7 días se borran para los dos las noticas, fotos, recuerdos, planes, vales, canciones dedicadas, compromisos (también los ya firmados) y fichas de «Nosotros» de este espacio. Antes de esa fecha cualquiera puede cancelarlo.</p>
            ), "Sí, aprobar el borrado", () => act(approveSpaceDeletionAction, "Quedó programado para dentro de 7 días."))
          ) : (
            <>
              <p className="text-[0.95rem]">{partnerName} pidió borrar este espacio.</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={outline} data-testid="approve-deletion" onClick={() => setAsking("approve")}>Aprobar el borrado</button>
                <button type="button" disabled={pending} className={outline} data-testid="cancel-deletion" onClick={() => act(cancelSpaceDeletionAction, "El espacio se queda.")}>No borrarlo</button>
              </div>
            </>
          )
        ) : asking === "delete" ? (
          confirm("delete-confirm", partnerName ? (
            <>
              <p>Le pediremos a {partnerName} que lo apruebe. Tú no puedes borrarlo sin su respuesta.</p>
              <p>Si lo aprueba, hay 7 días en los que cualquiera de los dos puede cancelar. Después se borran para los dos las noticas, fotos, recuerdos, planes, vales, canciones dedicadas, compromisos (también los ya firmados) y fichas de «Nosotros».</p>
              <p>Si quieres conservar lo tuyo, descarga tus datos antes.</p>
            </>
          ) : (
            <p>En 7 días se borran las noticas, fotos, recuerdos, planes, vales, canciones dedicadas, compromisos (también los ya firmados) y fichas de «Nosotros» de este espacio. Antes de esa fecha puedes cancelarlo.</p>
          ), partnerName ? "Pedir el borrado" : "Sí, borrarlo en 7 días",
            () => act(requestSpaceDeletionAction, partnerName ? `Le pedimos a ${partnerName} que lo apruebe.` : "Quedó programado para dentro de 7 días."))
        ) : (
          <button type="button" className="w-fit text-[0.92rem] text-terracota-ink underline underline-offset-4" data-testid="delete-space" onClick={() => setAsking("delete")}>
            Borrar este espacio para siempre
          </button>
        )}
      </div>
    </section>
  );
}
