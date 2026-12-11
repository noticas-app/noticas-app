"use client";

import Link from "next/link";
import { useTransition } from "react";
import { cancelAccountDeletionAction, cancelSpaceDeletionAction, resumeSpaceAction } from "@/app/actions";
import { useToast } from "./Toast";

type Props = {
  spaceId: string;
  partnerName: string;
  paused: boolean;
  pausedByMe: boolean;
  pausedByPartner: boolean;
  /** Fechas ya escritas por el servidor (hora de Colombia). */
  partnerLeaves: string | null;
  accountDeletes: string | null;
  deletion: { mine: boolean; date: string | null } | null;
};

const button = "press min-h-11 w-fit rounded-full border border-ink/25 bg-paper/70 px-4 text-[0.92rem] hover:border-ink/45 disabled:opacity-60";

/** Dice, con calma, qué está pasando con este espacio y cómo salir de ahí. */
export function SpaceBanner({ spaceId, partnerName, paused, pausedByMe, pausedByPartner, partnerLeaves, accountDeletes, deletion }: Props) {
  const [pending, start] = useTransition();
  const toast = useToast();
  const act = (action: () => Promise<{ ok: true } | { ok: false; error: string }>, done: string) =>
    start(async () => {
      const r = await action();
      toast(r.ok ? done : r.error, r.ok ? "calm" : "error");
    });

  if (!paused && !deletion && !accountDeletes) return null;

  return (
    <div className="paper paper-mantequilla mb-6 flex max-w-prose flex-col gap-3 p-4 text-[0.95rem]" data-testid="space-banner">
      {accountDeletes && (
        <>
          <p>Tu cuenta se borrará el {accountDeletes}. Mientras tanto, tus espacios están en pausa.</p>
          <button type="button" disabled={pending} className={button} data-testid="banner-cancel-account"
            onClick={() => act(cancelAccountDeletionAction, "Tu cuenta se queda.")}>
            Cancelar el borrado de mi cuenta
          </button>
        </>
      )}
      {paused && (
        <div className="flex flex-col gap-2" data-testid="paused-notice">
          {pausedByMe && <p>Pusiste este espacio en pausa.</p>}
          {pausedByPartner && <p>{partnerName} puso este espacio en pausa.</p>}
          {partnerLeaves && (
            <p>
              La cuenta de {partnerName} se borrará el {partnerLeaves}. Ese día también desaparecen las noticas que se
              escribieron entre ustedes, incluidas las tuyas, con sus fotos y dibujos. Hasta entonces, el espacio está en pausa.
            </p>
          )}
          <p className="text-ink-soft">Puedes leer todo. Por ahora no se puede enviar, cambiar ni borrar nada.</p>
          {pausedByMe && (
            <button type="button" disabled={pending} className={button} data-testid="banner-resume"
              onClick={() => act(() => resumeSpaceAction(spaceId), "Quitaste tu pausa.")}>
              Quitar mi pausa
            </button>
          )}
        </div>
      )}
      {deletion?.date && (
        <div className="flex flex-col gap-2" data-testid="deletion-scheduled">
          <p>Este espacio se borrará el {deletion.date}. Antes de esa fecha, cualquiera puede cancelarlo.</p>
          <button type="button" disabled={pending} className={button} data-testid="banner-cancel-deletion"
            onClick={() => act(() => cancelSpaceDeletionAction(spaceId), "El espacio se queda.")}>
            Cancelar el borrado
          </button>
        </div>
      )}
      {deletion && !deletion.date && (
        <div className="flex flex-col gap-2" data-testid="deletion-requested">
          <p>{deletion.mine ? `Pediste borrar este espacio. Falta que ${partnerName} lo apruebe.` : `${partnerName} pidió borrar este espacio.`}</p>
          <Link href="/perfil#este-espacio" className="w-fit underline underline-offset-4">
            {deletion.mine ? "Ver el pedido" : "Responder"}
          </Link>
        </div>
      )}
    </div>
  );
}
