import type { Announcement } from "./types";

/**
 * Un aviso emergente dirigido a una persona (tabla `announcements`). El texto lo
 * escribe quien administra el proyecto directamente en la base; aquí solo se
 * revisa su forma. Sin dependencias del servidor: sirve también en las pruebas.
 */

/** Solo rutas internas de la app (la misma regla que el `check` de la base). */
const INTERNAL_PATH = /^\/[a-z0-9/-]{0,60}$/;

export type AnnouncementRow = {
  id: string;
  title: string;
  body: string;
  link_path: string | null;
  link_label: string | null;
  confirm_question?: string | null;
  closing_title?: string | null;
  closing_body?: string | null;
};

const textOrNull = (value: unknown) => (typeof value === "string" && value ? value : null);

/** La fila como aviso. El botón solo existe con texto y con una ruta interna. */
export function announcementFromRow(row: AnnouncementRow | null | undefined): Announcement | null {
  if (!row || typeof row.id !== "string" || typeof row.title !== "string" || typeof row.body !== "string" || !row.title || !row.body) return null;
  const path = typeof row.link_path === "string" && INTERNAL_PATH.test(row.link_path) && !row.link_path.startsWith("//") ? row.link_path : null;
  const label = typeof row.link_label === "string" && row.link_label ? row.link_label : null;
  const question = textOrNull(row.confirm_question);
  return {
    id: row.id, title: row.title, body: row.body, link: path && label ? { path, label } : null,
    confirm: question ? { question, closingTitle: textOrNull(row.closing_title), closingBody: textOrNull(row.closing_body) } : null,
  };
}
