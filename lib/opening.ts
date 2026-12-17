import type { NoteSummary } from "./types";

/** Aviso entre la cuenta regresiva y la sincronización: la hora de una sorpresa ya pasó. */
export const UNLOCK_EVENT = "noticas:unlock";

/** Una notica recibida que quien mira todavía no ha abierto: llega cerrada. */
export function isClosed(note: Pick<NoteSummary, "recipientId" | "isRead">, meId: string) {
  return note.recipientId === meId && !note.isRead;
}

/**
 * Mientras una notica recibida siga cerrada, su contenido no sale del servidor:
 * ni el texto, ni el enlace, ni la firma, ni si trae imágenes. Los dos
 * repositorios pasan por aquí todo lo que leen, así ninguna pantalla (inicio,
 * listas, guardadas, respuestas, recuerdos) puede adelantarlo.
 */
export function sealUnopened<T extends NoteSummary>(note: T, meId: string): T {
  if (!isClosed(note, meId)) return note;
  return { ...note, content: "", musicUrl: null, signaturePath: null, hasAttachments: false };
}
