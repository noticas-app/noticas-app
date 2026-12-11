import type { NoteSummary, Viewer } from "@/lib/types";
import { NoteCard } from "./paper";

function offset(id: string) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 17 + id.charCodeAt(i)) | 0;
  return 0.5 + (Math.abs(h) % 9) * 0.2; // 0.5rem – 2.1rem
}

/**
 * Noticas en mural (pared orgánica, con giros y desfases) o en lista
 * (columnas ordenadas). El orden del DOM es siempre cronológico, así que
 * el teclado y los lectores de pantalla recorren lo mismo en ambas vistas.
 */
export function NoteWall({ notes, viewer, view }: { notes: NoteSummary[]; viewer: Viewer; view: "mural" | "lista" }) {
  if (view === "mural") {
    return (
      <ul className="mural" data-testid="note-wall" data-view="mural">
        {notes.map((n) => (
          <li key={n.id} style={{ ["--dy" as string]: `${offset(n.id)}rem` }}>
            <NoteCard note={n} viewer={viewer} mural />
          </li>
        ))}
      </ul>
    );
  }
  return (
    <ul className="grid grid-cols-1 gap-7 min-[480px]:grid-cols-2 lg:grid-cols-3" data-testid="note-wall" data-view="lista">
      {notes.map((n) => <li key={n.id}><NoteCard note={n} viewer={viewer} /></li>)}
    </ul>
  );
}
