import "server-only";
import { cache } from "react";
import { getRepo } from "./data";
import { commitmentsActionable } from "./pending";

/** Playlist news, once per request (shared by the layout, Inicio and the playlist). */
export const getPlaylistNews = cache(async () => {
  const at = Date.now();
  const repo = await getRepo();
  const news = await repo.playlistNews().catch(() => null);
  return { news, at };
});

/**
 * Lo pendiente de quien mira. El layout (número) y Inicio (tarjeta) lo comparten
 * dentro de una petición: se consulta una sola vez, todo en paralelo, y ningún
 * fallo sale de aquí.
 */
export const getPending = cache(async () => {
  const at = Date.now();
  const repo = await getRepo();
  const viewer = await repo.getViewer();
  if (!viewer) return { notes: null, commitments: null, songs: null, at };
  const [notes, commitments, { news: songs }] = await Promise.all([
    repo.unreadNotes().catch(() => null),
    commitmentsActionable(viewer) ? repo.pendingCommitments().catch(() => null) : { toSign: 0, toReview: 0 },
    getPlaylistNews(),
  ]);
  return { notes, commitments, songs, at };
});
