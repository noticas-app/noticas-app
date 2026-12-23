import "server-only";
import { cache } from "react";
import { getRepo } from "./data";
import { commitmentsActionable } from "./pending";

/**
 * Lo pendiente de quien mira. El layout (número) y Inicio (tarjeta) lo comparten
 * dentro de una petición: se consulta una sola vez, las dos cosas en paralelo, y
 * ningún fallo sale de aquí.
 */
export const getPending = cache(async () => {
  const at = Date.now();
  const repo = await getRepo();
  const viewer = await repo.getViewer();
  if (!viewer) return { notes: null, commitments: null, at };
  const [notes, commitments] = await Promise.all([
    repo.unreadNotes().catch(() => null),
    commitmentsActionable(viewer) ? repo.pendingCommitments().catch(() => null) : { toSign: 0, toReview: 0 },
  ]);
  return { notes, commitments, at };
});
