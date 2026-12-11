import type { SpaceSummary } from "./types";

export type SpaceRows = {
  /** Membresías visibles, en el orden en que se muestran los espacios propios. */
  members: { spaceId: string; userId: string }[];
  paired: Set<string>;
  names: Map<string, string>;
  pauses: { spaceId: string; userId: string }[];
  /** Espacios que quien mira sacó de su lista. */
  hidden: Set<string>;
  deletions: Map<string, { requestedBy: string | null; purgeAfter: string | null }>;
  /** userId → fecha en que se borra su cuenta. */
  accountDeletions: Map<string, string>;
};

/** Estado de cada espacio propio. La misma lectura para Supabase y la vista previa. */
export function summarizeSpaces(meId: string, rows: SpaceRows): SpaceSummary[] {
  return rows.members.filter((m) => m.userId === meId).map(({ spaceId }) => {
    const other = rows.members.find((m) => m.spaceId === spaceId && m.userId !== meId)?.userId;
    const pausers = rows.pauses.filter((p) => p.spaceId === spaceId).map((p) => p.userId);
    const partnerLeavesAt = other ? rows.accountDeletions.get(other) ?? null : null;
    const paused = pausers.length > 0 || partnerLeavesAt !== null || rows.accountDeletions.has(meId);
    const deletion = rows.deletions.get(spaceId);
    return {
      id: spaceId,
      partner: other ? { id: other, displayName: rows.names.get(other) ?? "tu persona" } : null,
      canInvite: !other && !rows.paired.has(spaceId) && !paused && !deletion,
      neverPaired: !other && !rows.paired.has(spaceId),
      paused,
      pausedByMe: pausers.includes(meId),
      pausedByPartner: other ? pausers.includes(other) : false,
      partnerLeavesAt,
      hidden: paused && rows.hidden.has(spaceId),
      deletion: deletion && (deletion.requestedBy || deletion.purgeAfter)
        ? { mine: deletion.requestedBy === meId, purgeAfter: deletion.purgeAfter }
        : null,
    };
  });
}

/** Cómo se nombra un espacio en las listas. */
export function spaceLabel(s: SpaceSummary) {
  return s.partner ? `Con ${s.partner.displayName}` : s.neverPaired ? "Esperando a alguien" : "Sin la otra persona";
}
