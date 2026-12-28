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
  let parent: { id: string; excerpt: string; imageOnly: boolean; imageUrl: string | null } | null = null;

  if (editId) {
    const note = await repo.getNote(editId);
    // De otro espacio: la pantalla de la notica ofrece cambiar antes de editar.
    if (!note && (await repo.locateNote(editId))) redirect(`/notica/${editId}`);
    if (!note || note.authorId !== viewer.me.id) notFound();
    // Una notica que ya llegó solo cambia de texto y de canción, y eso se hace
    // desde la propia notica (la base no deja tocar el papel ni lo demás).
    if (note.status === "sent" && note.deliveredAt && new Date(note.deliveredAt) <= new Date()) redirect(`/notica/${note.id}`);
    initial = {
      id: note.id,
      content: note.content,
      paperColor: note.paperColor,
      paperStyle: note.paperStyle,
      ink: note.ink,
      stamp: note.stamp,
      openingEffect: note.openingEffect,
      signed: note.signed,
      kind: note.kind,
      envelopeTitle: note.envelopeTitle,
      musicUrl: note.musicUrl,
      scheduledAt: note.status === "draft" || (note.deliveredAt && new Date(note.deliveredAt) > new Date()) ? note.scheduledAt : null,
      parentNoteId: note.parentNoteId,
      status: note.status,
      images: note.attachments,
    };
  } else if (sp.responder) {
    const p = await repo.getNote(sp.responder);
    // Responder desde otro espacio no debe volverse una notica para otra persona.
    if (!p && (await repo.locateNote(sp.responder))) redirect(`/notica/${sp.responder}`);
    if (p) parent = { id: p.id, excerpt: p.content.slice(0, 120), imageOnly: !p.content && p.attachments.length > 0, imageUrl: p.attachments[0]?.url ?? null };
  } else if (sp.tipo === "abre_cuando" || sp.tipo === "del_dia") {
    initial = {
      id: null, content: "", paperColor: sp.tipo === "abre_cuando" ? "lavanda" : "rosa", paperStyle: sp.tipo === "abre_cuando" ? "carta" : "postit", ink: "grafito", stamp: "ninguna", openingEffect: "ninguno", signed: true, kind: sp.tipo,
      envelopeTitle: null, musicUrl: null, scheduledAt: null, parentNoteId: null, status: "draft",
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
