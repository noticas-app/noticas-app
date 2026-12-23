"use client";

import { useState, useTransition } from "react";
import { cancelAccountDeletionAction, scheduleAccountDeletionAction } from "@/app/actions";

const field = "mt-1.5 block min-h-12 w-full rounded-md border border-line bg-paper px-3.5 text-[1rem] outline-none focus:border-ink/40";

/** Borrar la cuenta: queda programado 7 días y se puede cancelar. */
export function AccountDeletion({ deletesOn }: { deletesOn: string | null }) {
  const [asking, setAsking] = useState(false);
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (deletesOn) {
    return (
      <div className="flex max-w-md flex-col gap-3" data-testid="account-pending">
        <p className="text-[0.95rem]">Tu cuenta se borrará el {deletesOn}. Mientras tanto, tus espacios están en pausa.</p>
        <button
          type="button"
          disabled={pending}
          className="press min-h-11 w-fit rounded-full bg-ink px-4 text-[0.95rem] text-paper disabled:opacity-60"
          data-testid="cancel-account-deletion"
          onClick={() => start(async () => {
            const r = await cancelAccountDeletionAction();
            setError(r.ok ? null : r.error);
            setAsking(false);
            setConfirm("");
          })}
        >
          Cancelar el borrado
        </button>
        {error && <p role="alert" className="text-[0.92rem] text-terracota-ink">{error}</p>}
      </div>
    );
  }

  if (!asking) {
    return (
      <button type="button" onClick={() => setAsking(true)} className="w-fit text-[0.92rem] text-terracota-ink underline underline-offset-4" data-testid="delete-account">
        Borrar mi cuenta
      </button>
    );
  }

  return (
    <form
      className="flex max-w-md flex-col gap-3 rounded-md bg-rosa/40 p-4"
      data-testid="account-confirm"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await scheduleAccountDeletionAction(confirm);
          setError(r.ok ? null : r.error);
        });
      }}
    >
      <p className="text-[0.95rem]">Tu cuenta se borrará dentro de 7 días. Mientras tanto puedes entrar y cancelarlo, y tus espacios quedan en pausa para que la otra persona lo vea.</p>
      <p className="text-[0.95rem]">Al cumplirse el plazo se borran para siempre:</p>
      <ul className="list-disc pl-5 text-[0.95rem]">
        <li>tu cuenta y tu perfil;</li>
        <li>todas las noticas que escribiste y también las que te escribieron a ti, con sus fotos y dibujos: la otra persona dejará de verlas;</li>
        <li>los vales, reacciones y favoritos, y las canciones que dedicaste;</li>
        <li>tus fichas de «Nosotros» y los compromisos que propusiste y siguen sin firmar;</li>
        <li>los espacios en los que no haya nadie más.</li>
      </ul>
      <p className="text-[0.95rem]">Se quedan para la otra persona los recuerdos (con sus fotos) y los planes de los espacios compartidos. También se quedan los compromisos ya firmados, con tu nombre. Descarga tus datos antes si quieres conservarlos.</p>
      <label className="text-[0.95rem]">Escribe «borrar» para confirmar
        <input value={confirm} onChange={(e) => setConfirm(e.target.value)} className={field} autoComplete="off" />
      </label>
      {error && <p role="alert" className="text-[0.92rem] text-terracota-ink">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={pending || confirm.trim().toLowerCase() !== "borrar"} className="press min-h-11 rounded-full bg-ink px-4 text-paper disabled:opacity-40">Programar el borrado</button>
        <button type="button" onClick={() => setAsking(false)} className="press min-h-11 rounded-full px-4">No, volver</button>
      </div>
    </form>
  );
}
