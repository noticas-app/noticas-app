import type { Commitment, PendingCommitments } from "./types";

// Las medidas de la base (supabase/migrations/20261224000000_compromisos.sql).
export const COMMITMENT_TITLE_MAX = 80;
export const COMMITMENT_DETAIL_MAX = 1000;
export const COMMITMENT_CHANGE_MAX = 280;

/** Lo pendiente que espera algo de `me`: firmar lo ajeno, o atender un cambio pedido a lo propio. */
export function pendingFor(list: Pick<Commitment, "proposedBy" | "changeRequest" | "signedAt">[], me: string): PendingCommitments {
  const open = list.filter((c) => !c.signedAt);
  return {
    toSign: open.filter((c) => c.proposedBy !== me && !c.changeRequest).length,
    toReview: open.filter((c) => c.proposedBy === me && c.changeRequest).length,
  };
}
