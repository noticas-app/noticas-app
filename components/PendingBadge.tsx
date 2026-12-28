"use client";

import { createContext, useContext, useEffect } from "react";
import { badgeLabel, type BadgeKind, type BadgeReading } from "@/lib/pending";

/** La da AppShell, que es quien pinta los números. */
export const ReportPending = createContext<(kind: BadgeKind, reading: BadgeReading) => void>(() => {});

/**
 * El layout no se repinta al navegar entre páginas. Una página que acaba de leer
 * los pendientes le pasa ese número, así la tarjeta y el número no se contradicen.
 */
export function SyncPending({ count, at, kind = "commitments" }: BadgeReading & { kind?: BadgeKind }) {
  const report = useContext(ReportPending);
  useEffect(() => { report(kind, { count, at }); }, [report, kind, count, at]);
  return null;
}

export function PendingBadge({ commitments = 0, songs = 0, className = "" }: { commitments?: number; songs?: number; className?: string }) {
  const count = commitments + songs;
  if (!count) return null;
  const label = [commitments ? badgeLabel(commitments) : null, songs ? badgeLabel(songs, "songs") : null].filter(Boolean).join(", ");
  return (
    <span className={`inline-grid h-5 min-w-5 place-items-center rounded-full bg-terracota-ink px-1 text-[0.7rem] font-semibold leading-none tabular-nums text-paper ${className}`} data-testid="pending-badge">
      <span aria-hidden="true">{count > 99 ? "99+" : count}</span>
      <span className="visually-hidden">{label}</span>
    </span>
  );
}
