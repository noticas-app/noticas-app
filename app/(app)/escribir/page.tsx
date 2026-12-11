import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getRepo } from "@/lib/data";
import { NoteEditor, type EditorInitial } from "./NoteEditor";

export const metadata: Metadata = { title: "Dejar una notica" };

export default async function WritePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const repo = await getRepo();
  const viewer = (await repo.getViewer())!;
  const editId = sp.editar ?? sp.borrador;
  let initial: EditorInitial | null = null;
  let parent: { id: string; excerpt: string } | null = null;

  if (editId) {
    const note = await repo.getNote(editId);
    // De otro espacio: la pantalla de la notica ofrece cambiar antes de editar.
    if (!note && (await repo.locateNote(editId))) redirect(`/notica/${editId}`);
    if (!note || note.authorId !== viewer.me.id) notFound();
    initial = {
      id: note.id,
      content: note.content,
      paperColor: note.paperColor,
      paperStyle: note.paperStyle,
      ink: note.ink,
      stamp: note.stamp,
      signed: note.signed,
      kind: note.kind,
      envelopeTitle: note.envelopeTitle,
      musicUrl: note.musicUrl,
      scheduledAt: note.status === "draft" || (note.deliveredAt && new Date(note.deliveredAt) > new Date()) ? note.scheduledAt : null,
      parentNoteId: note.parentNoteId,
      status: note.status,
      delivered: note.status === "sent" && !!note.deliveredAt && new Date(note.deliveredAt) <= new Date(),
    };
  } else if (sp.responder) {
    const p = await repo.getNote(sp.responder);
    // Responder desde otro espacio no debe volverse una notica para otra persona.
    if (!p && (await repo.locateNote(sp.responder))) redirect(`/notica/${sp.responder}`);
    if (p) parent = { id: p.id, excerpt: p.content.slice(0, 120) };
  } else if (sp.tipo === "abre_cuando" || sp.tipo === "del_dia") {
    initial = {
      id: null, content: "", paperColor: sp.tipo === "abre_cuando" ? "lavanda" : "rosa", paperStyle: sp.tipo === "abre_cuando" ? "carta" : "postit", ink: "grafito", stamp: "ninguna", signed: true, kind: sp.tipo,
      envelopeTitle: null, musicUrl: null, scheduledAt: null, parentNoteId: null, status: "draft", delivered: false,
    };
  }

  return (
    <NoteEditor
      me={viewer.me}
      spaceId={viewer.spaceId}
      onlySpace={viewer.spaces.length === 1}
      partnerName={viewer.partner?.displayName ?? "tu persona"}
      hasPartner={Boolean(viewer.partner)}
      initial={initial}
      parent={parent}
    />
  );
}
