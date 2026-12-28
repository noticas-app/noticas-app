import type { Metadata } from "next";
import Link from "next/link";
import { AmbientMark, IlluBox, IlluEnvelope, IlluPact, IlluPencilNote, IlluRecord, IlluTicket, IlluTwo } from "@/components/illustrations";
import { InvitePanel } from "@/components/InvitePanel";
import { LinkPending } from "@/components/LinkPending";
import { Wordmark } from "@/components/Logo";
import { NoteWall } from "@/components/NoteWall";
import { NudgeButton } from "@/components/NudgeButton";
import { SyncPending } from "@/components/PendingBadge";
import { PendingCard } from "@/components/PendingCard";
import { NoteCard, SealedCard } from "@/components/paper";
import { getRepo } from "@/lib/data";
import { commitmentCount, pendingRows, songCount } from "@/lib/pending";
import { getPending } from "@/lib/pending-server";
import { ambientAt } from "@/lib/sensory";
import { getSensory } from "@/lib/sensory-server";
import { formatTimes, greeting, startOfDayInBogota } from "@/lib/time";

export const metadata: Metadata = { title: "Inicio" };

const DAY = 24 * 3600e3;

function isToday(iso: string | null) {
  return Boolean(iso) && Date.now() - new Date(iso!).getTime() < DAY;
}

export default async function HomePage() {
  const repo = await getRepo();
  const viewer = await repo.getViewer();
  // Sin espacio, el layout redirige; aquí no hay nada que consultar.
  if (!viewer) return null;
  const [received, sent, sealed, nudge, prefs, waiting, nudgesToday] = await Promise.all([
    repo.listReceived({ limit: 40 }),
    repo.listSent({ limit: 20 }),
    repo.listSealed(),
    repo.latestNudge(),
    getSensory(),
    getPending(),
    viewer.partner ? repo.countNudges(startOfDayInBogota()) : null,
  ]);
  const partner = viewer.partner?.displayName ?? "tu persona";
  const ambient = ambientAt();

  const featured = received.find((n) => n.kind === "del_dia" && isToday(n.deliveredAt)) ?? null;
  const unread = received.filter((n) => !n.isRead && n.id !== featured?.id);
  const shown = new Set([featured?.id, ...unread.map((n) => n.id)]);
  const latest = [...received, ...sent]
    .filter((n) => !shown.has(n.id))
    .sort((a, b) => (b.deliveredAt ?? b.createdAt).localeCompare(a.deliveredAt ?? a.createdAt))
    .slice(0, 8);
  // One batch for the cards on screen; unopened ones are left as they are.
  const previewed = await repo.withImagePreviews([...(featured ? [featured] : []), ...latest]);
  const delDia = featured ? previewed[0] : null;
  const recent = featured ? previewed.slice(1) : previewed;
  const hasOpenWhen = received.some((n) => n.kind === "abre_cuando");
  const empty = !received.length && !sent.length && !sealed.length;

  // Con la cuenta de hoy a la vista, la frase es esa: no se dice dos veces.
  const subline = nudgesToday ? (
    <span data-testid="nudges-today">{partner} pensó en ti {formatTimes(nudgesToday)} hoy <span aria-hidden="true">🤍</span></span>
  ) : nudge
    ? `${partner} pensó en ti hace un ratico.`
    : unread.length || delDia
      ? "Alguien pensó en ti hoy."
      : "Siempre hay algo bonito por decir.";

  return (
    <div className="flex flex-col">
      <header className="flex flex-col gap-4">
        <Link href="/inicio" className="w-fit lg:hidden" aria-label="Noticas">
          <Wordmark />
        </Link>
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-[2.15rem] font-[420] leading-[1.08] sm:text-[2.7rem]" data-testid="greeting">
              {greeting(viewer.me.displayName)}
            </h1>
            <p className="mt-2 text-[1.02rem] text-ink-soft" data-testid="subline">{subline}</p>
          </div>
          {prefs.ambient && (
            <div className="-mr-1 shrink-0 pt-1 opacity-90" title="La luz de Noticas cambia con la hora del día">
              <AmbientMark ambient={ambient} size={68} />
            </div>
          )}
        </div>
        {viewer.partner && !viewer.space.paused && <div><NudgeButton spaceId={viewer.spaceId} partnerName={partner} /></div>}
      </header>

      <PendingCard rows={pendingRows(waiting.notes, waiting.commitments, waiting.songs)} />
      {waiting.commitments && <SyncPending count={commitmentCount(waiting.commitments)} at={waiting.at} />}
      {waiting.songs && <SyncPending kind="songs" count={songCount(waiting.songs)} at={waiting.at} />}

      {!viewer.partner && (
        <section className="paper paper-crema mt-10 flex max-w-prose flex-col gap-4 p-6" data-testid="no-partner">
          {viewer.space.neverPaired ? (
            <>
              <p className="font-serif text-[1.05rem]">Tu rinconcito está listo. En cuanto la otra persona acepte la invitación, aquí empezarán a aparecer sus noticas.</p>
              {viewer.canInvite && <InvitePanel spaceId={viewer.spaceId} />}
            </>
          ) : (
            <p className="font-serif text-[1.05rem]">La otra persona ya no está en este espacio. Para compartir con alguien, agrega otro espacio desde el selector de arriba.</p>
          )}
        </section>
      )}

      {empty && viewer.partner && !viewer.space.paused && (
        <section className="mt-12 flex flex-col items-start gap-5" data-testid="empty-home">
          <IlluPencilNote size={128} />
          <p className="max-w-[22ch] font-serif text-[1.6rem] leading-snug">
            Todavía no hay noticas. Las cosas bonitas empiezan por algo pequeño.
          </p>
          <Link href="/escribir" className="press rounded-full bg-terracota-ink px-5 py-3 font-medium text-paper">
            Dejar la primera notica
            <LinkPending />
          </Link>
        </section>
      )}

      {delDia && (
        <section aria-labelledby="del-dia" className="mt-11 max-w-xl">
          <h2 id="del-dia" className="mb-4 text-[1.2rem] font-[450]">La notica del día</h2>
          <NoteCard note={delDia} viewer={viewer} size="lg" />
        </section>
      )}

      {unread.length > 0 && (
        <section aria-labelledby="sin-abrir" className="mt-12">
          <h2 id="sin-abrir" className="mb-1 text-[1.2rem] font-[450]">Te dejaron {unread.length === 1 ? "una notica" : "unas noticas"}</h2>
          <p className="mb-4 text-[0.92rem] text-ink-soft">Con cinta: todavía no las abres.</p>
          <ul className="grid grid-cols-1 gap-7 min-[480px]:grid-cols-2 lg:grid-cols-3">
            {unread.map((n) => <li key={n.id}><NoteCard note={n} viewer={viewer} /></li>)}
          </ul>
        </section>
      )}

      {sealed.length > 0 && (
        <section aria-labelledby="sorpresas" className="mt-12">
          <h2 id="sorpresas" className="mb-4 text-[1.2rem] font-[450]">Esperando su momento</h2>
          <ul className="grid grid-cols-1 gap-5 min-[480px]:grid-cols-2 lg:grid-cols-3">
            {sealed.map((s) => <li key={s.id}><SealedCard sealed={s} viewer={viewer} /></li>)}
          </ul>
        </section>
      )}

      {recent.length > 0 && (
        <section aria-labelledby="recientes" className="mt-14">
          <div className="mb-2 flex items-baseline justify-between gap-4">
            <h2 id="recientes" className="text-[1.2rem] font-[450]">Lo más reciente</h2>
            <Link href="/noticas" className="press text-[0.92rem] text-ink-soft underline decoration-ink/25 underline-offset-4 hover:text-ink">Ver todas</Link>
          </div>
          <NoteWall notes={recent} viewer={viewer} view={prefs.view} />
        </section>
      )}

      {!empty && (
        <nav aria-label="Rinconcitos" className="mt-14">
          <h2 className="mb-4 text-[1.2rem] font-[450]">Rinconcitos</h2>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            <Corner href="/compromisos" label="Compromisos" art={<IlluPact size={52} />} />
            <Corner href="/nosotros" label="Nosotros" art={<IlluTwo size={52} />} />
            <Corner href="/guardadas" label="Cositas que quiero guardar" art={<IlluBox size={52} />} />
            {hasOpenWhen && <Corner href="/noticas?ver=sobres" label="Sobres «Abre cuando…»" art={<IlluEnvelope size={52} />} />}
            <Corner href="/planes" label="Cajita de planes" art={<IlluPencilNote size={52} />} />
            <Corner href="/playlist" label="Nuestra playlist" art={<IlluRecord size={52} />} />
            {prefs.vales && <Corner href="/vales" label="Vales de cariño" art={<IlluTicket size={52} />} />}
          </ul>
        </nav>
      )}
    </div>
  );
}

function Corner({ href, label, art }: { href: string; label: string; art: React.ReactNode }) {
  return (
    <li>
      <Link href={href} className="paper paper-crema lift press flex h-full min-h-24 flex-col justify-between gap-2 p-3.5 text-[0.95rem] leading-snug">
        <span className="-ml-1 -mt-1">{art}</span>
        <span>{label}</span>
        <LinkPending />
      </Link>
    </li>
  );
}
