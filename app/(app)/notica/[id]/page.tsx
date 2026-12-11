import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { getRepo } from "@/lib/data";
import { isPreviewMode } from "@/lib/env";
import { readReceipt } from "@/lib/receipts";
import { parseSong, type SongMeta } from "@/lib/song";
import { fetchSongMeta, previewSongMeta } from "@/lib/song-meta";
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

  // Título y portada de la canción: no se espera aquí (la nota se pinta ya y la tarjeta se completa
  // cuando oEmbed responde). No se consulta nada en vista previa (salvo que se pida para revisar la
  // portada) ni para un sobre «Ábrelo cuando…» que todavía no se puede abrir.
  const song = note.musicUrl ? parseSong(note.musicUrl) : null;
  const sealed = !mine && note.kind === "abre_cuando" && !note.isRead;
  let songMeta: Promise<SongMeta | null> | undefined;
  if (song) {
    if (sealed) songMeta = Promise.resolve(null);
    else if (isPreviewMode()) {
      // Cookie solo de pruebas: simula oEmbed lento (ver tests/e2e/cancion.spec.ts).
      const delay = Number((await cookies()).get("noticas_preview_song_delay")?.value);
      songMeta = Number.isFinite(delay) && delay > 0
        ? previewSongMeta(song, delay)
        : process.env.NOTICAS_PREVIEW_SONG_META === "1" ? fetchSongMeta(song) : Promise.resolve(null);
    } else songMeta = fetchSongMeta(song);
  }

  return (
    <NoteReader
      note={note}
      mine={mine}
      delivered={delivered}
      spaceId={viewer.spaceId}
      receipt={mine ? readReceipt(note, viewer.me.id) : null}
      songMeta={songMeta}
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
