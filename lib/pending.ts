// What is waiting for the viewer: the «Tienes pendiente» card on Inicio and the
// count on «Rincones». It is derived from stored data, so it clears only when
// dealt with: there is no "mark as read". The playlist is the exception: its
// news clears on visiting it.
import type { PendingCommitments, PlaylistNews, UnreadNotes, Viewer } from "./types";

/** Cuántas noticas recibidas (las más nuevas) se revisan en busca de las sin abrir. */
export const UNREAD_SCAN_LIMIT = 500;

/**
 * Un sobre «Abre cuando…» sin fecha espera un momento que la app no puede saber:
 * no es un pendiente. Con fecha, cuenta desde que llega (antes no está entregado).
 */
export function countsAsPending(kind: string, scheduledAt: string | null | undefined) {
  return kind !== "abre_cuando" || Boolean(scheduledAt);
}

/** Firmar o atender un cambio solo se puede con pareja y sin pausa. */
export function commitmentsActionable(viewer: Pick<Viewer, "partner" | "space">) {
  return Boolean(viewer.partner) && !viewer.space.paused;
}

export function commitmentCount(pending: PendingCommitments | null) {
  return pending ? pending.toSign + pending.toReview : 0;
}

/** The «Nuestra playlist» count: new songs plus new replies. */
export function songCount(news: PlaylistNews | null) {
  return news ? news.newSongs + news.newReplies : 0;
}

/** Each count is read and refreshed on its own. */
export type BadgeKind = "commitments" | "songs";

/** El texto que acompaña al número para quien usa lector de pantalla. */
export function badgeLabel(count: number, kind: BadgeKind = "commitments") {
  if (kind === "songs") return count === 1 ? "1 novedad en la playlist" : `${count} novedades en la playlist`;
  return count === 1 ? "1 compromiso pendiente" : `${count} compromisos pendientes`;
}

export type PendingRow = { kind: "notes" | "sign" | "review" | "songs" | "replies"; text: string; href: string };

/** Una fila por tipo de pendiente; lo que no se pudo cargar (null) no aparece. */
export function pendingRows(notes: UnreadNotes | null, commitments: PendingCommitments | null, news: PlaylistNews | null = null): PendingRow[] {
  const rows: PendingRow[] = [];
  if (notes?.count) {
    rows.push(notes.count === 1
      ? { kind: "notes", text: "1 notica sin abrir", href: notes.latestId ? `/notica/${notes.latestId}` : "/noticas" }
      : { kind: "notes", text: `${notes.count} noticas sin abrir`, href: "/noticas?ver=recibidas" });
  }
  if (commitments?.toSign) {
    const n = commitments.toSign;
    rows.push({ kind: "sign", text: n === 1 ? "1 compromiso espera tu firma" : `${n} compromisos esperan tu firma`, href: "/compromisos" });
  }
  if (commitments?.toReview) {
    const n = commitments.toReview;
    rows.push({ kind: "review", text: n === 1 ? "Te pidieron un cambio en 1 compromiso" : `Te pidieron cambios en ${n} compromisos`, href: "/compromisos" });
  }
  if (news?.newSongs) {
    const n = news.newSongs;
    rows.push({ kind: "songs", text: n === 1 ? "1 canción nueva para ti" : `${n} canciones nuevas para ti`, href: "/playlist" });
  }
  if (news?.newReplies) {
    const n = news.newReplies;
    rows.push({ kind: "replies", text: n === 1 ? "1 respuesta nueva a tus canciones" : `${n} respuestas nuevas a tus canciones`, href: "/playlist" });
  }
  return rows;
}

/** A server reading of how many things are waiting, with its time. */
export type BadgeReading = { count: number; at: number };
export type Badges = Record<BadgeKind, BadgeReading>;

export function badgeReading(count: number, at: number = Date.now()): BadgeReading {
  return { count, at };
}

/** Entre el número del layout y el que trajo una página manda el leído más tarde. */
export function freshest(current: BadgeReading, reported: BadgeReading | null): BadgeReading {
  return reported && reported.at > current.at ? reported : current;
}
