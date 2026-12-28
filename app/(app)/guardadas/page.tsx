import type { Metadata } from "next";
import { IlluBox } from "@/components/illustrations";
import { NoteWall } from "@/components/NoteWall";
import { getSensory } from "@/lib/sensory-server";
import { getRepo } from "@/lib/data";

export const metadata: Metadata = { title: "Cositas que quiero guardar" };

export default async function FavoritesPage() {
  const repo = await getRepo();
  const viewer = (await repo.getViewer())!;
  const [favorites, prefs] = await Promise.all([repo.listFavorites().then((notes) => repo.withImagePreviews(notes)), getSensory()]);

  return (
    <div className="flex flex-col gap-7">
      <header>
        <h1 className="text-[2.15rem] font-[420] leading-tight">Cositas que quiero guardar</h1>
        <p className="mt-2 max-w-prose text-ink-soft">Hay palabras que uno quiere guardar cerquita. Solo tú ves lo que guardas aquí.</p>
      </header>
      {favorites.length === 0 ? (
        <div className="flex flex-col items-start gap-3 py-4">
          <IlluBox size={112} />
          <p className="max-w-[34ch] font-serif text-[1.3rem] leading-snug" data-testid="empty-state">
            Cuando una notica te guste mucho, tócala y elige «Guardar».
          </p>
        </div>
      ) : (
        <NoteWall notes={favorites} viewer={viewer} view={prefs.view} />
      )}
    </div>
  );
}
