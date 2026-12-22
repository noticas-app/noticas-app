import type { Metadata } from "next";
import { getRepo } from "@/lib/data";
import { formatDateOnly } from "@/lib/time";
import { musicLabel } from "@/components/NoteSheet";
import { tilt } from "@/components/paper";
import { IlluCamera, IlluRecord, IlluTicket, MemoryArt } from "@/components/illustrations";
import { LinkPending } from "@/components/LinkPending";
import { getSensory } from "@/lib/sensory-server";
import Link from "next/link";

const ART_BG = ["salvia", "azul", "rosa", "mantequilla", "lavanda"] as const;
import { MemoryForm, DeleteMemory } from "./MemoryForm";
import { PlansBox } from "./PlansBox";

export const metadata: Metadata = { title: "Recuerdos" };

export default async function MemoriesPage({ searchParams }: { searchParams: Promise<{ desde?: string }> }) {
  const { desde } = await searchParams;
  const repo = await getRepo();
  const viewer = (await repo.getViewer())!;
  const prefs = await getSensory();
  const [memories, plans, fromNote] = await Promise.all([
    repo.listMemories(),
    repo.listPlans(),
    desde && /^[0-9a-f-]{36}$/i.test(desde) ? repo.getNote(desde) : Promise.resolve(null),
  ]);

  return (
    <div className="flex flex-col gap-14">
      <section aria-labelledby="recuerdos-title" className="flex flex-col gap-6">
        <header>
          <h1 id="recuerdos-title" className="text-[2.15rem] font-[420] leading-tight">Recuerdos</h1>
          <p className="mt-2 max-w-prose text-ink-soft">Un álbum de momentos que quieren guardar juntos, cuando les nazca.</p>
        </header>

        <MemoryForm spaceId={viewer.spaceId} paused={viewer.space.paused} fromNote={fromNote ? { id: fromNote.id, excerpt: fromNote.content.slice(0, 90) } : null} />

        {memories.length === 0 ? (
          <div className="flex flex-col items-start gap-3 py-4">
            <IlluCamera size={120} />
            <p className="max-w-[34ch] font-serif text-[1.25rem] leading-snug" data-testid="empty-state">
              Aquí todavía no hay recuerdos. Ya llegarán.
            </p>
          </div>
        ) : (
          <ul className="grid grid-cols-2 gap-x-4 gap-y-9 pt-2 sm:grid-cols-3 sm:gap-x-7 lg:grid-cols-4" data-testid="album">
            {memories.map((m, i) => (
              <li key={m.id} style={{ rotate: `${tilt(m.id, 3).toFixed(2)}deg` }}>
                <article className="polaroid" data-testid="memory-card">
                  {i % 3 !== 1 && <span className="tape tape-corner" data-pattern={i % 2 ? "kraft" : "lisa"} style={{ ["--tape" as string]: "#b97963" }} />}
                  <div className="photo grid place-items-center">
                    {m.photoUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element -- URL firmada temporal
                      <img src={m.photoUrl} alt={`Foto: ${m.title}`} className="h-full w-full object-cover" loading="lazy" />
                    ) : (
                      <div className={`paper-${ART_BG[i % ART_BG.length]} grid h-full w-full place-items-center`} style={{ background: "var(--paper-bg)" }}>
                        <MemoryArt seed={m.id} size={110} />
                      </div>
                    )}
                  </div>
                  <h2 className="hand mt-2.5 text-[1.25rem] leading-tight sm:text-[1.35rem]">{m.title}</h2>
                  {m.memoryDate && <p className="text-[0.78rem] text-ink-soft">{formatDateOnly(m.memoryDate)}</p>}
                  {m.description && <p className="mt-1.5 line-clamp-3 text-[0.9rem] leading-snug">{m.description}</p>}
                  {m.anecdote && <p className="print-text mt-1.5 line-clamp-4 text-[0.92rem]">{m.anecdote}</p>}
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-0 text-[0.82rem]">
                    {m.songUrl && <a href={m.songUrl} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex min-h-8 items-center underline underline-offset-4">{musicLabel(m.songUrl)}</a>}
                    {m.noteId && <a href={`/notica/${m.noteId}`} className="inline-flex min-h-8 items-center underline underline-offset-4">Ver la notica</a>}
                    {m.createdBy === viewer.me.id && !viewer.space.paused && <DeleteMemory id={m.id} />}
                  </div>
                </article>
              </li>
            ))}
          </ul>
        )}
      </section>

      <PlansBox spaceId={viewer.spaceId} paused={viewer.space.paused} plans={plans} meId={viewer.me.id} />

      <div className="flex flex-col gap-6">
        <Link href="/playlist" className="paper paper-azul p-postit lift press flex max-w-md items-center gap-4 p-4" data-testid="playlist-link">
          <IlluRecord size={64} />
          <span>
            <span className="block font-serif text-[1.15rem]">Nuestra playlist</span>
            <span className="meta block text-[0.9rem]">Las canciones que se dedican y las que llegan en las noticas.</span>
          </span>
          <LinkPending />
        </Link>

        {prefs.vales && (
          <Link href="/vales" className="paper paper-mantequilla p-postit lift press flex max-w-md items-center gap-4 p-4" data-testid="vales-link">
            <IlluTicket size={64} />
            <span>
              <span className="block font-serif text-[1.15rem]">Vales de cariño</span>
              <span className="meta block text-[0.9rem]">Pequeños detalles para regalarse y usar cuando quieran.</span>
            </span>
          </Link>
        )}
      </div>
    </div>
  );
}
