import type { Metadata } from "next";
import Link from "next/link";
import { IlluBox, IlluEnvelope, IlluPencilNote } from "@/components/illustrations";
import { IndexTabs } from "@/components/IndexTabs";
import { LinkPending } from "@/components/LinkPending";
import { NoteWall } from "@/components/NoteWall";
import { Envelope, ImageFace } from "@/components/paper";
import { ViewToggle } from "@/components/ViewToggle";
import { getSensory } from "@/lib/sensory-server";
import { getRepo } from "@/lib/data";
import { formatWhen } from "@/lib/time";

export const metadata: Metadata = { title: "Noticas" };

const TABS = [
  { key: "recibidas", label: "Recibidas" },
  { key: "enviadas", label: "Enviadas" },
  { key: "sobres", label: "Sobres" },
  { key: "borradores", label: "Borradores" },
  { key: "archivo", label: "Archivo" },
] as const;
type Tab = (typeof TABS)[number]["key"];

const EMPTY: Record<Tab, string> = {
  recibidas: "Todavía no hay noticas. Las cosas bonitas empiezan por algo pequeño.",
  enviadas: "Aún no has dejado ninguna. Cuando quieras, una línea basta.",
  sobres: "No hay sobres todavía. Puedes dejar uno para cuando la otra persona lo necesite.",
  borradores: "No tienes borradores guardados.",
  archivo: "Tu archivo está vacío. Aquí van las noticas tuyas que quieras apartar sin borrarlas.",
};

export default async function NotesPage({ searchParams }: { searchParams: Promise<{ ver?: string }> }) {
  const { ver } = await searchParams;
  const tab: Tab = TABS.some((t) => t.key === ver) ? (ver as Tab) : "recibidas";
  const repo = await getRepo();
  const viewer = (await repo.getViewer())!;
  const prefs = await getSensory();

  const found =
    tab === "recibidas" ? await repo.listReceived({ limit: 200 })
    : tab === "enviadas" ? await repo.listSent({ limit: 200 })
    : tab === "borradores" ? await repo.listDrafts()
    : tab === "archivo" ? await repo.listSent({ archived: true, limit: 200 })
    : [...(await repo.listReceived({ limit: 200 })), ...(await repo.listSent({ limit: 200 }))].filter((n) => n.kind === "abre_cuando");
  // Envelopes never show what is inside, so nothing is signed for them.
  const notes = tab === "sobres" ? found : await repo.withImagePreviews(found);

  return (
    <div className="flex flex-col gap-7">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-[2.15rem] font-[420] leading-tight">Noticas</h1>
        <Link href="/guardadas" className="press text-[0.98rem] underline decoration-ink/30 underline-offset-4 hover:decoration-ink">
          Cositas que quiero guardar
        </Link>
      </header>

      <div className="flex flex-col gap-4">
        <IndexTabs tabs={TABS.map((t) => ({ href: `/noticas?ver=${t.key}`, label: t.label, active: tab === t.key }))} />
        {notes.length > 0 && tab !== "sobres" && tab !== "borradores" && (
          <div className="flex justify-end"><ViewToggle prefs={prefs} /></div>
        )}
      </div>

      {tab === "sobres" && (
        <Link href="/escribir?tipo=abre_cuando" className="press w-fit rounded-full border border-ink/20 bg-paper px-4 py-2.5 text-[0.95rem] hover:border-ink/40">
          Dejar un sobre «Abre cuando…»
          <LinkPending />
        </Link>
      )}

      {notes.length === 0 ? (
        <div className="flex flex-col items-start gap-4 py-6">
          {tab === "sobres" ? <IlluEnvelope size={112} /> : tab === "archivo" ? <IlluBox size={112} /> : <IlluPencilNote size={112} />}
          <p className="max-w-[34ch] font-serif text-[1.3rem] leading-snug text-ink" data-testid="empty-state">{EMPTY[tab]}</p>
        </div>
      ) : tab === "sobres" ? (
        <ul className="grid grid-cols-1 gap-6 min-[480px]:grid-cols-2 lg:grid-cols-3">
          {notes.map((n) => {
            const mineNote = n.authorId === viewer.me.id;
            return (
              <li key={n.id}>
                <Envelope color={n.paperColor} href={`/notica/${n.id}`} label={`Sobre: ${n.envelopeTitle}`} stamp={n.stamp} uid={n.id}>
                  <p className="text-[0.8125rem] text-ink-meta">{mineNote ? `Para ${viewer.partner?.displayName ?? "la otra persona"}` : n.isRead ? "Ya lo abriste" : "Ábrelo cuando…"}</p>
                  <p className="mt-1 font-serif text-[1.15rem] leading-snug">{n.envelopeTitle}</p>
                </Envelope>
              </li>
            );
          })}
        </ul>
      ) : tab === "borradores" ? (
        <ul className="grid grid-cols-1 gap-7 min-[480px]:grid-cols-2 lg:grid-cols-3">
          {notes.map((n) => (
            <li key={n.id}>
              <Link href={`/escribir?borrador=${n.id}`} className={`paper p-${n.paperStyle} paper-${n.paperColor} press block min-h-32 p-5 opacity-90`} data-testid="draft-card">
                {!n.content && n.hasAttachments ? (
                  <>
                    <ImageFace url={n.previewUrl} />
                    <span className="visually-hidden">Borrador con una imagen.</span>
                  </>
                ) : (
                  <p className="print-text line-clamp-4 text-ink">{n.content || "Sin texto todavía"}</p>
                )}
                <p className="meta mt-3 text-[0.8125rem]">Guardado {formatWhen(n.updatedAt)}</p>
                <LinkPending />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <NoteWall notes={notes} viewer={viewer} view={prefs.view} />
      )}
    </div>
  );
}
