import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getRepo } from "@/lib/data";
import { readReceipt } from "@/lib/receipts";
import { formatLongDate, formatTime, formatWhen } from "@/lib/time";
import { OtherSpaceNotice } from "@/components/OtherSpaceNotice";
import { prefersHand } from "@/components/paper";
import { NoteReader } from "./NoteReader";

export const metadata: Metadata = { title: "Una notica" };

export default async function NotePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const repo = await getRepo();
  const viewer = (await repo.getViewer())!;
  const note = await repo.getNote(id);
  if (!note) {
    // Un aviso o un enlace puede traer una notica de otro espacio propio.
    const elsewhere = await repo.locateNote(id);
    if (elsewhere) return <OtherSpaceNotice title="Esta notica está en otro espacio" spaceId={elsewhere.spaceId} partnerName={elsewhere.partnerName} noteId={id} />;
    // También cubre las notas programadas: antes de su hora no existen para quien las recibe.
    notFound();
  }

  const mine = note.authorId === viewer.me.id;
  const partner = viewer.partner?.displayName ?? "la otra persona";
  const when = note.deliveredAt ?? note.createdAt;
  const pending = mine && note.status === "sent" && note.deliveredAt && new Date(note.deliveredAt) > new Date();
  // Ya llegó a la otra persona: desde aquí solo cambian el texto y la canción.
  const delivered = note.status === "sent" && !!note.deliveredAt && new Date(note.deliveredAt) <= new Date();

  return (
    <NoteReader
      note={note}
      mine={mine}
      delivered={delivered}
      spaceId={viewer.spaceId}
      receipt={mine ? readReceipt(note, viewer.me.id) : null}
      paused={viewer.space.paused}
      hand={prefersHand(viewer, note.content)}
      signerName={mine ? viewer.me.displayName : partner}
      heading={mine ? `Para ${partner}` : `De ${partner}`}
      dateLabel={
        note.status === "draft"
          ? "Borrador"
          : pending
            ? `Le llegará ${formatWhen(note.deliveredAt!)}`
            : `${formatLongDate(when)}, ${formatTime(when)}`
      }
      partnerName={partner}
    />
  );
}
