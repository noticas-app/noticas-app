import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { getRepo } from "@/lib/data";
import { isPreviewMode } from "@/lib/env";
import { readReceipt } from "@/lib/receipts";
import { classifyLink } from "@/lib/link";
import type { Song, SongMeta } from "@/lib/song";
import { fetchSongMeta, previewSongMeta } from "@/lib/song-meta";
import { resolveTikTokShort } from "@/lib/tiktok-short";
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
  // Ya llegó a la otra persona: desde aquí solo cambian el texto y el enlace.
  const delivered = note.status === "sent" && !!note.deliveredAt && new Date(note.deliveredAt) <= new Date();

  // Tarjeta del enlace: canciones y TikTok se reproducen en la notica; el resto es una tarjeta sin red.
  // La página SÍ espera una cosa: un enlace corto de TikTok se resuelve aquí, en el servidor, antes de pintar
  // (una consulta con tope de 2 s; si sale bien se guarda un día, y si falla la tarjeta queda como enlace).
  // Lo demás no se espera: título y portada de una canción llegan después con oEmbed y completan la tarjeta
  // sin bloquear la nota. TikTok no consulta oEmbed (no devuelve título, autor ni portada de un video: el
  // @usuario sale de la dirección). En vista previa no se consulta nada (salvo que se pida para revisar la
  // portada) ni para un sobre «Ábrelo cuando…» que todavía no se puede abrir.
  const info = note.musicUrl ? classifyLink(note.musicUrl) : null;
  const sealed = !mine && note.kind === "abre_cuando" && !note.isRead;
  const live = !isPreviewMode() || process.env.NOTICAS_PREVIEW_SONG_META === "1";
  let song: Song | null = null;
  if (info?.kind === "song") song = info.song;
  else if (info?.kind === "tiktok-short" && !sealed && live) song = await resolveTikTokShort(info.short);
  let linkPreview: { song: Song; meta: Promise<SongMeta | null> } | undefined;
  if (song) {
    let meta: Promise<SongMeta | null>;
    if (sealed || song.provider === "tiktok") meta = Promise.resolve(null);
    else if (isPreviewMode()) {
      // Cookie solo de pruebas: simula oEmbed lento (ver tests/e2e/cancion.spec.ts).
      const delay = Number((await cookies()).get("noticas_preview_song_delay")?.value);
      meta = Number.isFinite(delay) && delay > 0
        ? previewSongMeta(song, delay)
        : live ? fetchSongMeta(song) : Promise.resolve(null);
    } else meta = fetchSongMeta(song);
    linkPreview = { song, meta };
  }

  return (
    <NoteReader
      note={note}
      mine={mine}
      delivered={delivered}
      spaceId={viewer.spaceId}
      receipt={mine ? readReceipt(note, viewer.me.id) : null}
      linkPreview={linkPreview}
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
