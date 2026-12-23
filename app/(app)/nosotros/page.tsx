import type { Metadata } from "next";
import Link from "next/link";
import { IlluTwo } from "@/components/illustrations";
import { IndexTabs } from "@/components/IndexTabs";
import { CARD_EXTRAS_GROUP, CARD_GROUPS } from "@/lib/card";
import { getRepo } from "@/lib/data";
import { todayInBogota } from "@/lib/time";
import type { ProfileCard } from "@/lib/types";
import { ExtrasEditor, GroupEditor } from "./CardEditor";
import { Answers, CardSheet } from "./CardSheet";

export const metadata: Metadata = { title: "Nosotros" };

const sheets = "grid grid-cols-1 items-start gap-x-8 gap-y-9 md:grid-cols-2";

export default async function UsPage({ searchParams }: { searchParams: Promise<{ ver?: string }> }) {
  const { ver } = await searchParams;
  const repo = await getRepo();
  const [viewer, cards] = await Promise.all([repo.getViewer(), repo.listProfileCards()]);
  if (!viewer) return null;
  const me = viewer.me.id;
  const partner = viewer.partner;
  const paused = viewer.space.paused;
  // Primero la de la otra persona: es la que uno viene a consultar.
  const mine = !partner || ver === "mia";
  const card = cards.find((c) => c.userId === (mine ? me : partner.id));

  return (
    <div className="flex max-w-4xl flex-col gap-9">
      <header className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-[2.15rem] font-[420] leading-tight">Nosotros</h1>
          <p className="mt-2 max-w-prose text-ink-soft">
            Una ficha de cada quien, para no tener que adivinar. Todo es opcional y se llena de a poco; cada persona cambia solo la suya.
          </p>
        </div>
        <IlluTwo size={96} className="hidden shrink-0 sm:block" />
      </header>

      {partner ? (
        <IndexTabs
          label="Fichas"
          tabs={[
            { href: "/nosotros", label: `De ${partner.displayName}`, active: !mine },
            { href: "/nosotros?ver=mia", label: "La mía", active: mine },
          ]}
        />
      ) : (
        <p className="max-w-prose text-[0.95rem] text-ink-soft" data-testid="cards-alone">
          {viewer.space.neverPaired
            ? "Cuando la otra persona llegue a tu rinconcito podrá leer tu ficha y llenar la suya."
            : "La otra persona ya no está en este espacio. Tu ficha sigue siendo tuya."}
        </p>
      )}

      {paused && (
        <p className="max-w-prose text-[0.95rem] text-ink-soft" data-testid="cards-paused">
          Este espacio está en pausa: las fichas se pueden leer, pero por ahora no se pueden cambiar.
        </p>
      )}

      {mine ? (
        <div className={sheets} data-testid="my-card">
          {CARD_GROUPS.map((group) => (
            <GroupEditor key={`${viewer.spaceId}:${group.id}`} group={group} values={valuesOf(card)} spaceId={viewer.spaceId} userId={me} paused={paused} today={todayInBogota()} />
          ))}
          <ExtrasEditor key={`${viewer.spaceId}:${CARD_EXTRAS_GROUP.id}`} extras={card?.extras ?? []} spaceId={viewer.spaceId} userId={me} paused={paused} />
        </div>
      ) : (
        <PartnerCard card={card} name={partner.displayName} />
      )}
    </div>
  );
}

const valuesOf = (card: ProfileCard | undefined): Record<string, string> =>
  card ? { ...card.fields, ...(card.birthday ? { birthday: card.birthday } : {}) } : {};

/** La ficha de la otra persona: solo lo que escribió, sin controles. */
function PartnerCard({ card, name }: { card: ProfileCard | undefined; name: string }) {
  const values = valuesOf(card);
  const groups = CARD_GROUPS.map((group) => ({
    id: group.id,
    title: group.title,
    answers: group.fields.filter((f) => values[f.key]).map((f) => ({ label: f.label, value: values[f.key], date: f.date })),
  })).filter((g) => g.answers.length);
  if (card?.extras.length) groups.push({ id: CARD_EXTRAS_GROUP.id, title: `Cosas de ${name}`, answers: card.extras.map((e) => ({ ...e, date: false })) });

  if (!groups.length) {
    return (
      <div className="flex items-center gap-4 py-2">
        <IlluTwo size={110} />
        <div>
          <p className="max-w-[32ch] font-serif text-[1.25rem] leading-snug" data-testid="empty-state">
            {name} todavía no ha escrito nada en su ficha.
          </p>
          <Link href="/nosotros?ver=mia" className="press mt-2 inline-flex min-h-11 items-center underline decoration-ink/30 underline-offset-4">
            Llena la tuya mientras tanto
          </Link>
        </div>
      </div>
    );
  }
  return (
    <div className={sheets} data-testid="partner-card">
      {groups.map((g) => (
        <CardSheet key={g.id} id={g.id} title={g.title}>
          <Answers answers={g.answers} />
        </CardSheet>
      ))}
    </div>
  );
}
