"use client";

import { useState, useTransition } from "react";
import { createInvitationAction } from "@/app/actions";
import { formatInviteCode, invitationLink, whatsappShareUrl } from "@/lib/invitations";
import type { Invitation } from "@/lib/types";
import { useToast } from "./Toast";

const secondary = "press inline-flex min-h-11 items-center justify-center rounded-full border border-ink/20 bg-paper px-4 text-[0.92rem] hover:border-ink/40";

/**
 * Enlace y código de invitación. El código solo se conoce al crearlo (la base
 * guarda su hash), así que crear otro anula el anterior.
 */
export function InvitePanel({ spaceId, initial = null }: { spaceId: string; initial?: Invitation | null }) {
  const [invitation, setInvitation] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const toast = useToast();

  const create = () => start(async () => {
    setError(null);
    const r = await createInvitationAction(spaceId);
    if (r.ok) setInvitation(r.invitation);
    else setError(r.error);
  });

  const copy = async (value: string, done: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast(done);
    } catch {
      toast("No pudimos copiarlo. Mantén presionado el texto para copiarlo.", "error");
    }
  };

  if (!invitation) {
    return (
      <div className="flex flex-col items-start gap-3" data-testid="invite-panel">
        <p className="text-[0.98rem] text-ink-soft">Crea un enlace para invitar a la otra persona. Sirve una sola vez y vence en 7 días. Si ya habías enviado uno, dejará de funcionar.</p>
        <button type="button" disabled={pending} onClick={create} className="press min-h-12 rounded-full bg-ink px-5 text-paper disabled:opacity-60" data-testid="create-invitation">
          {pending ? "Creando…" : "Crear invitación"}
        </button>
        {error && <p role="alert" className="text-[0.92rem] text-terracota-ink">{error}</p>}
      </div>
    );
  }

  // Solo se llega aquí tras una acción en el navegador, así que window existe.
  const link = invitationLink(window.location.origin, invitation.code);

  return (
    <div className="flex flex-col gap-3" data-testid="invite-panel">
      <p className="text-[0.98rem] text-ink-soft">Envíale este enlace a la otra persona. Sirve una sola vez y vence en 7 días.</p>
      <p className="break-all rounded-md border border-ink/15 bg-paper px-3 py-2 text-[0.88rem]" data-testid="invite-link">{link}</p>
      <p className="text-[0.92rem] text-ink-soft">
        Código: <span className="whitespace-nowrap font-medium tabular-nums tracking-[0.08em] text-ink" data-testid="invite-code">{formatInviteCode(invitation.code)}</span>
      </p>
      <a
        href={whatsappShareUrl(link, invitation.code)} target="_blank" rel="noopener noreferrer"
        className="press flex min-h-12 items-center justify-center rounded-full bg-terracota-ink px-5 font-medium text-paper"
        data-testid="invite-whatsapp"
      >
        Enviar por WhatsApp
      </a>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className={secondary} onClick={() => copy(link, "Enlace copiado.")}>Copiar enlace</button>
        <button type="button" className={secondary} onClick={() => copy(formatInviteCode(invitation.code), "Código copiado.")}>Copiar código</button>
      </div>
    </div>
  );
}
