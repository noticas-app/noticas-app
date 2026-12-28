import Link from "next/link";
import type { PendingRow } from "@/lib/pending";
import { IconMusic, IconNotes, IconPact } from "./icons";
import { LinkPending } from "./LinkPending";

const ICON: Record<PendingRow["kind"], typeof IconNotes> = {
  notes: IconNotes, sign: IconPact, review: IconPact, songs: IconMusic, replies: IconMusic,
};

/** «Tienes pendiente»: una fila por tipo, con enlace directo. Sin nada pendiente, no se pinta. */
export function PendingCard({ rows }: { rows: PendingRow[] }) {
  if (!rows.length) return null;
  return (
    <section aria-labelledby="pendiente" className="paper paper-mantequilla mt-7 max-w-prose px-4 pb-1.5 pt-4" data-testid="pending-card">
      <h2 id="pendiente" className="text-[1.2rem] font-[450]">Tienes pendiente</h2>
      <ul className="mt-1 flex flex-col divide-y divide-dashed divide-ink/20">
        {rows.map(({ kind, text, href }) => {
          const Icon = ICON[kind];
          return (
            <li key={kind}>
              <Link href={href} className="press flex min-h-12 items-center gap-3 py-2" data-testid={`pending-${kind}`}>
                <Icon size={20} />
                <span className="min-w-0 flex-1 underline decoration-ink/30 underline-offset-4">{text}</span>
                <LinkPending />
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
