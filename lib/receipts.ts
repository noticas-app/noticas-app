import { formatStamp } from "./time";
import type { NoteSummary } from "./types";

/**
 * Lo que quien escribió una notica puede saber de ella, en voz baja:
 * enviada (llegó) o vista (la otra persona la abrió, con la hora).
 *
 * Decisión: solo hay marca para noticas ya entregadas. Un borrador no se
 * envió y una programada todavía no llegó (nadie puede haberla leído), así que
 * ninguna muestra nada, para no prometer algo que no ha pasado. Los sobres
 * «Abre cuando…» cuentan como vistos solo cuando la otra persona los abre
 * (note_reads se escribe al abrirlos, no al llegar).
 *
 * «Vista» es la PRIMERA lectura de la otra persona. Si quien escribió edita la
 * notica después, la marca no se reinicia: sigue diciendo cuándo se abrió por
 * primera vez, y «editada» (otra marca, en el lector) cuenta lo que cambió.
 * Es a propósito: no hay forma honesta de saber si la versión nueva se leyó.
 *
 * Qué garantiza el interruptor de lecturas: que la otra persona no vea CUÁNDO
 * lees. Si alguien no comparte, aquí solo se ve «enviada»; no se promete que
 * la otra persona no pueda notar que está apagado.
 */
export type Receipt = { state: "sent" } | { state: "seen"; at: string };

export function readReceipt(
  note: Pick<NoteSummary, "authorId" | "status" | "deliveredAt" | "readAt">,
  meId: string,
  now: number = Date.now(),
): Receipt | null {
  if (note.authorId !== meId || note.status !== "sent" || !note.deliveredAt) return null;
  if (new Date(note.deliveredAt).getTime() > now) return null;
  return note.readAt ? { state: "seen", at: note.readAt } : { state: "sent" };
}

/** Texto para lectores de pantalla y para el título al pasar el cursor. */
export function receiptLabel(receipt: Receipt, now: Date = new Date()): string {
  return receipt.state === "seen" ? `Vista el ${formatStamp(receipt.at, now)}` : "Enviada";
}

/** «Editada el 11 dic, 3:20 p. m.» */
export function editedLabel(editedAt: string, now: Date = new Date()): string {
  return `Editada el ${formatStamp(editedAt, now)}`;
}
