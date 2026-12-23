import type { Metadata } from "next";
import { IlluPact } from "@/components/illustrations";
import { SyncPending } from "@/components/PendingBadge";
import { tapePattern } from "@/components/paper";
import { WaxSeal } from "@/components/WaxSeal";
import { pendingFor } from "@/lib/commitments";
import { getRepo } from "@/lib/data";
import { badgeReading, commitmentCount, commitmentsActionable } from "@/lib/pending";
import { formatLongDate } from "@/lib/time";
import type { Commitment } from "@/lib/types";
import { PendingCommitment, ProposeCommitment } from "./CommitmentForms";

export const metadata: Metadata = { title: "Compromisos" };

export default async function CommitmentsPage() {
  const repo = await getRepo();
  const [viewer, list] = await Promise.all([repo.getViewer(), repo.listCommitments()]);
  if (!viewer) return null;
  const me = viewer.me.id;
  const partner = viewer.partner?.displayName ?? "la otra persona";
  const paused = viewer.space.paused;
  const hasPartner = Boolean(viewer.partner);
  const pending = list.filter((c) => !c.signedAt);
  const sealed = list.filter((c) => c.signedAt).sort((a, b) => b.signedAt!.localeCompare(a.signedAt!));

  return (
    <div className="flex max-w-4xl flex-col gap-10">
      {/* La lista recién leída corrige el número de «Rincones» (el layout no se repinta al navegar). */}
      <SyncPending {...badgeReading(commitmentCount(commitmentsActionable(viewer) ? pendingFor(list, me) : null))} />
      <header className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-[2.15rem] font-[420] leading-tight">Compromisos</h1>
          <p className="mt-2 max-w-prose text-ink-soft">
            Los acuerdos de los dos. Una persona propone y la otra firma; desde ahí quedan sellados y nadie los puede cambiar ni borrar.
          </p>
        </div>
        <IlluPact size={96} className="hidden shrink-0 sm:block" />
      </header>

      {paused ? (
        <p className="max-w-prose text-[0.95rem] text-ink-soft" data-testid="commitments-paused">
          Este espacio está en pausa: los compromisos se pueden leer, pero por ahora no se puede proponer, cambiar ni firmar.
        </p>
      ) : hasPartner ? (
        // Lo escrito para un espacio no puede acabar en otro. El layout ya remonta por espacio; la llave lo asegura aquí.
        <ProposeCommitment key={viewer.spaceId} spaceId={viewer.spaceId} userId={me} partnerName={partner} />
      ) : (
        <p className="max-w-prose text-[0.95rem] text-ink-soft" data-testid="commitments-alone">
          {viewer.space.neverPaired
            ? "Cuando la otra persona llegue a tu rinconcito podrán hacer compromisos."
            : "La otra persona ya no está en este espacio, así que no se pueden hacer compromisos nuevos."}
        </p>
      )}

      {pending.length > 0 && (
        <section aria-labelledby="pendientes">
          <h2 id="pendientes" className="mb-5 text-[1.2rem] font-[450]">Pendientes de firma</h2>
          <ul className="grid grid-cols-1 items-start gap-x-8 gap-y-9 md:grid-cols-2">
            {pending.map((c) => (
              <li key={c.id}>
                <PendingCommitment commitment={c} mine={c.proposedBy === me} spaceId={viewer.spaceId} userId={me} partnerName={partner} paused={paused} hasPartner={hasPartner} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {sealed.length > 0 ? (
        <section aria-labelledby="sellados">
          <h2 id="sellados" className="mb-5 text-[1.2rem] font-[450]">Sellados</h2>
          <ul className="grid grid-cols-1 items-start gap-x-8 gap-y-7 md:grid-cols-2">
            {sealed.map((c) => <li key={c.id}><SealedCommitment commitment={c} /></li>)}
          </ul>
        </section>
      ) : (
        pending.length === 0 && (
          <div className="flex items-center gap-4 py-2">
            <IlluPact size={110} />
            <p className="max-w-[32ch] font-serif text-[1.25rem] leading-snug" data-testid="empty-state">
              Todavía no hay compromisos. El primero puede ser algo pequeño.
            </p>
          </div>
        )
      )}
    </div>
  );
}

/** Lo firmado: solo se lee. No hay ningún control para cambiarlo. */
function SealedCommitment({ commitment }: { commitment: Commitment }) {
  return (
    <article className="paper paper-crema flex flex-col gap-3 p-5 pt-7" style={{ ["--r" as string]: "0deg" }} data-testid="sealed-commitment">
      <span className="tape" data-pattern={tapePattern(commitment.id)} />
      <div className="flex items-start justify-between gap-3">
        <h3 className="min-w-0 break-words font-serif text-[1.3rem] leading-snug" data-testid="commitment-name">{commitment.title}</h3>
        <WaxSeal size={40} />
      </div>
      {commitment.detail && <p className="print-text whitespace-pre-line break-words" data-testid="commitment-text">{commitment.detail}</p>}
      <p className="meta flex flex-col gap-0.5 border-t border-dashed border-ink/20 pt-3 text-[0.85rem]">
        <span data-testid="commitment-since">Rige desde el {formatLongDate(commitment.signedAt!)}</span>
        <span className="break-words" data-testid="commitment-names">Firmado por {commitment.proposerName} y {commitment.signerName}</span>
      </p>
    </article>
  );
}
