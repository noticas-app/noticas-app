import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { LinkPending } from "@/components/LinkPending";
import { SyncPending } from "@/components/PendingBadge";
import { IlluRecord } from "@/components/illustrations";
import { SongPreview } from "@/components/SongPreview";
import { tapePattern } from "@/components/paper";
import { getRepo } from "@/lib/data";
import { isPreviewMode } from "@/lib/env";
import { songCount } from "@/lib/pending";
import { getPlaylistNews } from "@/lib/pending-server";
import { PLAYLIST_MAX, PLAYLIST_PAGE, playlistLimit, playlistSong } from "@/lib/playlist";
import type { SongMeta } from "@/lib/song";
import { fetchSongMeta, previewSongMeta } from "@/lib/song-meta";
import { formatWhen } from "@/lib/time";
import { DedicateSong, DeleteDedication } from "./DedicateSong";
import { PlaylistSeen } from "./PlaylistSeen";
import { SongResponse } from "./SongResponse";

export const metadata: Metadata = { title: "Nuestra playlist" };

/**
 * Título y portada llegan de oEmbed (uno por canción). Solo se piden para las más
 * nuevas: la lista llega hasta 100 y no vale la pena hacerle 100 consultas a
 * YouTube y Spotify para una pantalla. Las demás se ven como tarjeta sin portada
 * y se escuchan igual. Nada se espera: la página se pinta ya y las tarjetas se
 * completan cuando oEmbed responde (o no).
 */
const META_LIMIT = 24;

export default async function PlaylistPage({ searchParams }: { searchParams: Promise<{ mostrar?: string }> }) {
  const { mostrar } = await searchParams;
  // Cuántas canciones se piden: 100 de entrada y «Ver más» sube de 100 en 100 (hasta 500), sin JavaScript.
  const limit = playlistLimit(mostrar);
  const repo = await getRepo();
  // The layout already requested getViewer() and the playlist news (both are reused).
  const [viewer, { entries, more }, { news, at }] = await Promise.all([repo.getViewer(), repo.listPlaylist(limit), getPlaylistNews()]);
  if (!viewer) return null;
  const me = viewer.me.id;
  const partner = viewer.partner?.displayName ?? "la otra persona";
  const paused = viewer.space.paused;

  const preview = isPreviewMode();
  // En vista previa no se consulta nada (salvo que se pida para revisar la portada).
  const live = !preview || process.env.NOTICAS_PREVIEW_SONG_META === "1";
  // Cookie solo de pruebas: simula oEmbed lento y devuelve metadatos de ejemplo (ver «oEmbed lento» en tests/e2e/playlist.spec.ts).
  const delay = preview ? Number((await cookies()).get("noticas_preview_song_delay")?.value) : NaN;

  const items = entries.flatMap((entry, i) => {
    const song = playlistSong(entry.musicUrl);
    if (!song) return [];
    let meta: Promise<SongMeta | null> = Promise.resolve(null);
    if (i < META_LIMIT) {
      if (preview && Number.isFinite(delay) && delay > 0) meta = previewSongMeta(song, delay);
      else if (live) meta = fetchSongMeta(song);
    }
    return [{ entry, song, meta }];
  });

  // Reactions and the heard signal: if they fail to load, songs still render without that part.
  // Test-only cookie (preview mode): makes this read fail, see tests/e2e/reacciones.spec.ts.
  const broken = preview && (await cookies()).get("noticas_preview_responses_fail")?.value === "1";
  const responses = broken ? null : await repo.songResponses(items.map(({ entry }) => entry.id)).catch(() => null);

  return (
    <div className="flex max-w-4xl flex-col gap-10">
      {news && <SyncPending kind="songs" count={songCount(news)} at={at} />}
      {/* Without the responses on screen nothing was seen: the news stays pending. */}
      {responses && songCount(news) > 0 && <PlaylistSeen spaceId={viewer.spaceId} checkedAt={news!.checkedAt} />}
      <header className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-[2.15rem] font-[420] leading-tight">Nuestra playlist</h1>
          <p className="mt-2 max-w-prose text-ink-soft">
            Las canciones que se dedican y las que llegan en las noticas, juntas. Las de una notica que te dejaron aparecen aquí cuando la abres.
          </p>
        </div>
        <IlluRecord size={96} className="hidden shrink-0 sm:block" />
      </header>

      {paused ? (
        <p className="max-w-prose text-[0.95rem] text-ink-soft" data-testid="playlist-paused">
          Este espacio está en pausa: la playlist se puede escuchar, pero por ahora no se pueden dedicar ni quitar canciones.
        </p>
      ) : viewer.partner ? (
        <DedicateSong spaceId={viewer.spaceId} partnerName={partner} />
      ) : (
        <p className="max-w-prose text-[0.95rem] text-ink-soft" data-testid="playlist-alone">
          Cuando la otra persona llegue a tu rinconcito podrán dedicarse canciones.
        </p>
      )}

      {items.length === 0 ? (
        <div className="flex items-center gap-4 py-2">
          <IlluRecord size={110} />
          <p className="max-w-[32ch] font-serif text-[1.25rem] leading-snug" data-testid="empty-state">
            Todavía no hay canciones. Dedica la primera, o adjunta una a una notica y también aparecerá aquí.
          </p>
        </div>
      ) : (
        <ul className="grid grid-cols-1 gap-x-8 gap-y-10 md:grid-cols-2" data-testid="playlist">
          {items.map(({ entry, song, meta }) => {
            const mine = entry.authorId === me;
            const fromNote = entry.source === "note";
            const who = fromNote ? (mine ? "En tu notica" : `En una notica de ${partner}`) : mine ? "Dedicada por ti" : `Dedicada por ${partner}`;
            const target = { spaceId: viewer.spaceId, source: entry.source, id: entry.id };
            const said = responses?.feedback.filter((f) => f.source === entry.source && f.songId === entry.id);
            return (
              <li key={`${entry.source}:${entry.id}`}>
                <article
                  className="paper paper-crema flex h-full flex-col gap-3 p-4 pt-6 sm:p-5 sm:pt-7"
                  style={{ ["--r" as string]: "0deg" }}
                  data-testid="playlist-entry"
                  data-source={entry.source}
                  data-provider={song.provider}
                >
                  <span className="tape" data-pattern={tapePattern(entry.id)} />
                  {/* Playing the partner's song lets them know you listened to it. */}
                  <SongPreview className="mt-0" url={song.openUrl} song={song} meta={meta} listen={!mine && !paused ? target : undefined} />
                  {entry.message && (
                    <p
                      className={`ink-text whitespace-pre-line break-words ${viewer.me.handwriting ? "hand text-[1.3rem] leading-snug" : "print-text"}`}
                      data-testid="playlist-message"
                    >
                      {entry.message}
                    </p>
                  )}
                  <footer className="meta mt-auto flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 pt-1 text-[0.8125rem]">
                    <span data-testid="playlist-who">
                      {who} <span aria-hidden="true">·</span> {formatWhen(entry.at)}
                    </span>
                    {fromNote && entry.noteId ? (
                      <Link
                        href={`/notica/${entry.noteId}`}
                        className="press -mr-3 inline-flex min-h-11 items-center rounded-full px-3 text-ink-soft underline decoration-ink/30 underline-offset-4 hover:text-ink"
                        data-testid="playlist-note-link"
                      >
                        Ver la notica
                        <LinkPending />
                      </Link>
                    ) : mine && !paused ? (
                      <span className="-mr-3"><DeleteDedication id={entry.id} /></span>
                    ) : null}
                  </footer>
                  {said && (
                    <SongResponse
                      song={target}
                      partnerName={partner}
                      heard={mine && responses!.heard.includes(entry.id)}
                      mine={said.find((f) => f.userId === me) ?? null}
                      theirs={said.find((f) => f.userId !== me) ?? null}
                      canRespond={Boolean(viewer.partner) && !paused}
                    />
                  )}
                </article>
              </li>
            );
          })}
        </ul>
      )}

      {more && (
        <nav aria-label="Más canciones" className="flex flex-col items-center gap-3 text-center">
          <p className="text-[0.95rem] text-ink-soft" data-testid="playlist-count">
            Mostrando las {items.length} canciones más nuevas.
          </p>
          {limit < PLAYLIST_MAX ? (
            <Link
              href={`/playlist?mostrar=${limit + PLAYLIST_PAGE}`}
              scroll={false}
              className="press inline-flex min-h-12 items-center rounded-full border border-ink/25 px-6 font-medium hover:bg-paper"
              data-testid="playlist-more"
            >
              Ver más
              <LinkPending />
            </Link>
          ) : (
            <p className="max-w-prose text-[0.9rem] text-ink-soft" data-testid="playlist-max">
              Es lo más que se muestra de una vez. Las canciones más viejas siguen guardadas.
            </p>
          )}
        </nav>
      )}
    </div>
  );
}
