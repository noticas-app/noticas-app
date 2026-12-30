import "server-only";
import { cookies } from "next/headers";
import { CARD_EXTRAS_MAX, mergeExtras } from "../card";
import { pendingFor } from "../commitments";
import { countsAsPending, UNREAD_SCAN_LIMIT } from "../pending";
import { INVITE_ALPHABET, INVITE_CODE_LENGTH, normalizeInviteCode } from "../invitations";
import { isClosed, sealUnopened } from "../opening";
import { PLAYLIST_PAGE, notePlaylistEntries, playlistFromRows, playlistRowsFor } from "../playlist";
import { readActiveSpace } from "../space-cookies";
import { summarizeSpaces } from "../spaces";
import { startOfDayInBogota } from "../time";
import { ALREADY_SENT, EMPTY_NOTE, NOT_A_DRAFT, PAUSED_SPACE, RepoError, STALE_SPACE, type Repo } from "./repo";
import type {
  Announcement, DedicationInput, Invitation, InvitationPreview, Memory, MemoryInput, NoteDetail, NoteEditInput, NoteInput, NoteSummary, Nudge, Plan, Preferences,
  PlaylistEntry, PlaylistNews, PlaylistPage, PlaylistSource, ReactionKind, SealedNote, SongResponses, SongTarget, StoredReaction, UploadFile, Viewer, Voucher, VoucherInput,
  Commitment, CommitmentEdit, CommitmentInput, ProfileCard, ProfileCardPatch, UnreadNotes,
} from "../types";

/**
 * MODO VISTA PREVIA — solo desarrollo y QA visual.
 * Guarda datos de ejemplo en memoria del proceso y replica las reglas de
 * autorización de la RLS para que la interfaz se comporte igual. No es
 * un backend: no persiste, no autentica y nunca corre en producción.
 */

export const PREVIEW_USERS = {
  ivan: { id: "11111111-1111-4111-8111-111111111111", displayName: "Iván" },
  laura: { id: "22222222-2222-4222-8222-222222222222", displayName: "Laura" },
  /** Cuenta recién registrada, todavía sin espacio. */
  extrano: { id: "44444444-4444-4444-8444-444444444444", displayName: "Sam" },
} as const;
const SPACE_ID = "33333333-3333-4333-8333-333333333333";
export const PREVIEW_COOKIE = "noticas_preview_user";
const MAX_SPACES = 10;
const GRACE_MS = 7 * 86400e3;

type PNote = Omit<NoteSummary, "isRead" | "readAt" | "isFavorite" | "reaction" | "hasAttachments"> & { spaceId: string };
type PSpace = {
  id: string; members: string[]; paired: boolean;
  pauses: Set<string>; hidden: Set<string>;
  deletion: { requestedBy: string; purgeAfter: string | null } | null;
};
const emptySpace = (id: string, members: string[], paired: boolean): PSpace =>
  ({ id, members, paired, pauses: new Set(), hidden: new Set(), deletion: null });
type PInvitation = { code: string; spaceId: string; createdBy: string; expiresAt: number; used: boolean; revoked: boolean };
type InSpace = { spaceId: string };
type PSong = InSpace & { userId: string; source: PlaylistSource; songId: string; musicUrl: string };
type Store = {
  version: number;
  spaces: PSpace[];
  /** userId → fecha en que se borra la cuenta. */
  accountDeletions: Map<string, string>;
  invitations: PInvitation[];
  notes: PNote[];
  /**
   * "notaId:personaId" → cuándo la abrió y si se podía compartir en ese
   * momento (note_reads.shared: lo fija la base al leer, no cambia después).
   */
  reads: Map<string, { at: string; shared: boolean }>;
  favs: Set<string>;
  reactions: Map<string, StoredReaction>;
  attachments: { id: string; noteId: string; type: "photo" | "drawing"; url: string }[];
  nudges: (InSpace & { from: string; to: string; at: string })[];
  memories: (Memory & InSpace)[];
  plans: (Plan & InSpace)[];
  prefs: Record<string, Preferences>;
  profiles: Record<string, { displayName: string; handwriting: boolean; signaturePath: string | null; shareReads: boolean }>;
  vouchers: (Voucher & InSpace)[];
  announcements: (Announcement & { userId: string; createdAt: string; seenAt: string | null })[];
  dedications: (InSpace & { id: string; authorId: string; musicUrl: string; message: string | null; createdAt: string })[];
  /** Like song_feedback and song_listens: one row per person and song, with the link it refers to. */
  songFeedback: (PSong & { reaction: StoredReaction | null; reactedAt: string | null; comment: string | null; commentedAt: string | null })[];
  songListens: PSong[];
  /** "space:person" -> how far they have seen the playlist (playlist_visits). */
  playlistVisits: Map<string, string>;
  /** Anything older than this is never pending (playlist_news_baseline). */
  newsSince: string;
  commitments: (Commitment & InSpace)[];
  cards: (ProfileCard & InSpace)[];
};

// Firma de ejemplo (un garabato cualquiera) para ver cómo se ve una firma.
const DEMO_SIGNATURE = "M18 68 Q 26 22 38 66 Q 44 80 52 52 L 58 70 Q 66 40 78 66 Q 86 78 96 50 Q 104 36 110 64 Q 118 80 132 58 Q 146 38 158 62 Q 176 84 228 60 Q 250 50 276 46";

const g = globalThis as unknown as { __noticasPreview?: Store };
const I = PREVIEW_USERS.ivan.id;
const L = PREVIEW_USERS.laura.id;
const S = PREVIEW_USERS.extrano.id;

function ago(hours: number) {
  return new Date(Date.now() - hours * 3600e3).toISOString();
}

function note(p: Partial<PNote> & Pick<PNote, "authorId" | "recipientId" | "content">): PNote {
  const created = p.createdAt ?? ago(1);
  return {
    id: crypto.randomUUID(), spaceId: SPACE_ID, paperColor: "mantequilla", paperStyle: "postit", kind: "notica",
    ink: "grafito", stamp: "ninguna", openingEffect: "ninguno", signed: true, signaturePath: null,
    envelopeTitle: null, musicUrl: null, status: "sent", scheduledAt: null, deliveredAt: created,
    updatedAt: created, editedAt: null, archived: false, parentNoteId: null, ...p, createdAt: created,
  };
}

export function seedStore(kind: "demo" | "empty" = "demo"): Store {
  const defaults = { newNotes: true, reactions: true, surprises: true };
  const s: Store = {
    version: Date.now(), spaces: [emptySpace(SPACE_ID, [I, L], true)], accountDeletions: new Map(), invitations: [],
    notes: [], reads: new Map(), favs: new Set(), reactions: new Map(),
    attachments: [], nudges: [], memories: [], plans: [], vouchers: [], dedications: [], announcements: [], commitments: [], cards: [],
    // Seed content predates the feature: it never shows as pending.
    songFeedback: [], songListens: [], playlistVisits: new Map(), newsSince: new Date().toISOString(),
    prefs: {
      [I]: { ...defaults, thinkingOfYou: false },
      [L]: { ...defaults, thinkingOfYou: true },
      [S]: { ...defaults, thinkingOfYou: false },
    },
    profiles: {
      [I]: { displayName: "Iván", handwriting: true, signaturePath: kind === "demo" ? DEMO_SIGNATURE : null, shareReads: true },
      [L]: { displayName: "Laura", handwriting: true, signaturePath: null, shareReads: true },
      [S]: { displayName: "Sam", handwriting: true, signaturePath: null, shareReads: true },
    },
  };
  if (kind === "empty") return s;

  // Contenido de ejemplo genérico, solo para ver la interfaz.
  const a = note({ authorId: I, recipientId: L, content: "Vi este café en la esquina de la 45 y me acordé de ti. ¿Vamos el sábado?", paperColor: "mantequilla", stamp: "cafe", signaturePath: DEMO_SIGNATURE, createdAt: ago(50) });
  const b = note({ authorId: L, recipientId: I, content: "Gracias por acompañarme hoy. Me hizo bien caminar contigo.", paperColor: "salvia", paperStyle: "tarjeta", createdAt: ago(30), parentNoteId: a.id });
  const c = note({
    authorId: I, recipientId: L, paperColor: "crema", paperStyle: "carta", ink: "azul", stamp: "montana", openingEffect: "petalos", signaturePath: DEMO_SIGNATURE, createdAt: ago(20),
    content:
      "Hoy estuve pensando en lo bonito que es conocer a alguien sin afán. Me gusta que hablemos de todo y de nada, que nos riamos de bobadas y que a veces no haga falta decir mucho.\n\nNo sé bien cómo terminar esta cartica, así que solo te dejo esto: me alegra que existas por aquí cerca.",
    musicUrl: "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC",
  });
  const d = note({ authorId: I, recipientId: L, content: "Que te vaya muy bien en la presentación. Vas a estar increíble.", paperColor: "rosa", kind: "del_dia", ink: "sepia", openingEffect: "confeti",signaturePath: DEMO_SIGNATURE, createdAt: ago(3) });
  const e = note({ authorId: I, recipientId: L, content: "Respira. Todo va a salir bien, y si no, aquí estoy para un café.", paperColor: "lavanda", kind: "abre_cuando", envelopeTitle: "Cuando tengas un día difícil", openingEffect: "escarcha", createdAt: ago(26) });
  const f = note({ authorId: L, recipientId: I, content: "Me gustó la canción que me pasaste. La he puesto tres veces.", paperColor: "crema", paperStyle: "cuaderno", ink: "bosque", createdAt: ago(5) });
  const sealedAt = new Date(Date.now() + 9 * 3600e3).toISOString();
  const sealed = note({ authorId: I, recipientId: L, content: "Buenos días. Que hoy sea un día suavecito.", paperColor: "salvia", scheduledAt: sealedAt, deliveredAt: sealedAt, createdAt: ago(1) });
  const draft = note({ authorId: L, recipientId: I, content: "El otro día me quedé pensando en", status: "draft", deliveredAt: null, createdAt: ago(2) });
  s.notes.push(a, b, c, d, e, f, sealed, draft);
  // La primera de Iván ya la abrió Laura (se ve como «vista»); las demás
  // enviadas de Iván siguen sin abrir (solo «enviada»).
  s.reads.set(`${a.id}:${L}`, { at: ago(48), shared: true });
  s.reads.set(`${b.id}:${I}`, { at: ago(29), shared: true });
  // A reaction from before the current six: it has to keep showing.
  s.reactions.set(a.id, "sonrisa");
  s.favs.add(`${a.id}:${L}`);
  s.nudges.push({ spaceId: SPACE_ID, from: I, to: L, at: ago(0.6) });
  s.memories.push({
    id: crypto.randomUUID(), spaceId: SPACE_ID, createdBy: L, noteId: a.id, title: "El café de la 45",
    description: "Pedimos lo mismo sin ponernos de acuerdo.", anecdote: null, memoryDate: new Date(Date.now() - 4 * 86400e3).toISOString().slice(0, 10),
    songUrl: null, photoUrl: null, createdAt: ago(40),
  });
  s.vouchers.push(
    { id: crypto.randomUUID(), spaceId: SPACE_ID, authorId: I, recipientId: L, title: "Un café, yo invito", detail: "En el sitio que tú escojas.", paperColor: "mantequilla", stamp: "cafe", used: false, usedAt: null, createdAt: ago(28) },
    { id: crypto.randomUUID(), spaceId: SPACE_ID, authorId: L, recipientId: I, title: "Una caminata sin afán", detail: null, paperColor: "salvia", stamp: "hoja", used: true, usedAt: ago(12), createdAt: ago(80) },
  );
  s.dedications.push(
    { id: crypto.randomUUID(), spaceId: SPACE_ID, authorId: L, musicUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", message: "Para cuando te toque manejar con trancón.", createdAt: ago(36) },
    { id: crypto.randomUUID(), spaceId: SPACE_ID, authorId: I, musicUrl: "https://open.spotify.com/track/11dFghVXANMlKmJXsNCbNl", message: null, createdAt: ago(8) },
  );
  s.commitments.push(
    { id: crypto.randomUUID(), spaceId: SPACE_ID, proposedBy: L, signedBy: I, title: "Hablar las cosas el mismo día",
      detail: "Si algo nos molesta, lo decimos con calma antes de dormir.", changeRequest: null, revision: 1, requestRevision: 0,
      signedAt: ago(24 * 6), proposerName: "Laura", signerName: "Iván", createdAt: ago(24 * 7) },
    { id: crypto.randomUUID(), spaceId: SPACE_ID, proposedBy: L, signedBy: null, title: "Los domingos sin celulares a la mesa",
      detail: null, changeRequest: null, revision: 1, requestRevision: 0, signedAt: null, proposerName: null, signerName: null, createdAt: ago(9) },
  );
  s.cards.push(
    { spaceId: SPACE_ID, userId: L, birthday: "1996-04-18", extras: [{ label: "Mi emoji de siempre", value: "El girasol" }],
      fields: { nickname: "Lau", food: "Ajiaco", fruit: "Mango", juice: "Lulo", color: "Verde salvia", comfort_me: "Un abrazo largo y sin preguntas al principio." } },
    { spaceId: SPACE_ID, userId: I, birthday: null, extras: [], fields: { food: "Bandeja paisa", color: "Azul" } },
  );
  s.plans.push(
    { id: crypto.randomUUID(), spaceId: SPACE_ID, createdBy: L, description: "Ver una película en casa", done: false, createdAt: ago(70) },
    { id: crypto.randomUUID(), spaceId: SPACE_ID, createdBy: I, description: "Conocer el restaurante de arepas que nos recomendaron", done: false, createdAt: ago(60) },
    { id: crypto.randomUUID(), spaceId: SPACE_ID, createdBy: L, description: "Salir a caminar por el parque un domingo", done: true, createdAt: ago(90) },
  );
  return s;
}

function store(): Store {
  g.__noticasPreview ??= seedStore("demo");
  return g.__noticasPreview;
}
export function resetPreview(kind: "demo" | "empty", opts: {
  legacyLink?: boolean; retiredSongReaction?: boolean; playlist?: number; announcement?: "ivan" | "laura"; confirm?: boolean;
  nudges?: { today: number; before: number };
} = {}) {
  const fresh = seedStore(kind);
  g.__noticasPreview = fresh;
  if (opts.playlist) seedLongPlaylist(fresh, opts.playlist);
  if (opts.retiredSongReaction) seedRetiredSongReaction(fresh);
  // Solo pruebas: «Pensé en ti» de Iván a Laura, repartidos a los dos lados de la medianoche de Bogotá.
  if (opts.nudges) seedNudges(fresh, opts.nudges);
  // Solo pruebas: un aviso pendiente, con texto neutro. Sin pedirlo no hay ninguno.
  if (opts.announcement) {
    fresh.announcements.push({
      id: crypto.randomUUID(), userId: PREVIEW_USERS[opts.announcement].id, title: "Hay algo nuevo",
      body: "Primera línea de ejemplo.\nSegunda línea de ejemplo.", link: { path: "/playlist", label: "Ver la novedad" },
      confirm: opts.confirm ? { question: "¿Leíste todo?", closingTitle: "Gracias", closingBody: "Cierre de ejemplo.\nSegunda línea del cierre." } : null,
      createdAt: ago(1), seenAt: null,
    });
  }
  // Solo pruebas: un enlace guardado antes de las reglas actuales (un puerto en un host de YouTube).
  if (opts.legacyLink) {
    const legacy = fresh.notes.find((x) => x.musicUrl?.startsWith("https://open.spotify.com/"));
    if (legacy) legacy.musicUrl = LEGACY_LINK;
  }
}

/**
 * Test only: before the current reactions, Iván left «beso» and a comment on the
 * song Laura dedicated to him. Choosing it is no longer possible through the app.
 */
function seedRetiredSongReaction(s: Store) {
  const song = s.dedications.find((d) => d.authorId === L);
  if (!song) return;
  s.songFeedback.push({
    spaceId: song.spaceId, userId: I, source: "dedication", songId: song.id, musicUrl: song.musicUrl,
    reaction: "beso", reactedAt: ago(10), comment: "La repetí tres veces.", commentedAt: ago(10),
  });
}

/** Solo pruebas: `today` avisos desde la medianoche de hoy y `before` de días anteriores (reemplazan al de ejemplo). */
function seedNudges(s: Store, { today, before }: { today: number; before: number }) {
  const midnight = Date.parse(startOfDayInBogota());
  const at = (ms: number) => ({ spaceId: s.spaces[0].id, from: I, to: L, at: new Date(ms).toISOString() });
  s.nudges = [
    ...Array.from({ length: before }, (_, i) => at(midnight - (before - i) * 3600e3)),
    ...Array.from({ length: today }, (_, i) => at(Math.min(midnight + i, Date.now()))),
  ];
}

/**
 * Solo pruebas: una playlist larga. `count` dedicatorias de la última hora (de
 * las dos personas, cada una con su canción) y una notica vieja de Iván para
 * Laura con su canción, que Laura ya abrió: queda al final, más allá de la
 * primera página. Además, un enlace de YouTube que no se puede incrustar.
 */
function seedLongPlaylist(s: Store, count: number) {
  const spaceId = s.spaces[0].id;
  const total = Math.min(Math.max(Math.floor(count), 0), 450);
  for (let i = 0; i < total; i++) {
    s.dedications.push({
      id: crypto.randomUUID(), spaceId, authorId: i % 2 ? I : L,
      musicUrl: `https://www.youtube.com/watch?v=${`cancion${String(i).padStart(5, "0")}`.slice(-11)}`,
      message: `Canción número ${i + 1}`, createdAt: new Date(Date.now() - (i + 1) * 60e3).toISOString(),
    });
  }
  const old = note({
    authorId: I, recipientId: L, content: "Una notica de hace meses con su canción.", musicUrl: "https://open.spotify.com/track/7GhIk7Il098yCjg4BQjzvb",
    createdAt: ago(24 * 60),
  });
  s.notes.push(old);
  s.reads.set(`${old.id}:${L}`, { at: ago(24 * 59), shared: true });
  s.dedications.push({ id: crypto.randomUUID(), spaceId, authorId: I, musicUrl: "https://www.youtube.com/@canaldemusica", message: "Un canal no es una canción", createdAt: new Date(Date.now() - 30e3).toISOString() });
}

/** Un valor que la base acepta (`^https://`) pero `parseLink` ya no: puerto y usuario en un host de YouTube. */
export const LEGACY_LINK = "https://usuario@www.youtube.com:8443/watch?v=dQw4w9WgXcQ";

const deny = () => { throw new RepoError("forbidden", "Esa notica no es tuya o ya no existe."); };
/** El mismo texto que lanza la base (notes_before_write). */
// (sigue diciendo «canción» como la base: no hay migración; el campo ya guarda cualquier enlace)
const DELIVERED_LOCKED = "Una notica ya entregada solo permite cambiar su texto y su canción.";
const INVALID_INVITE = "Esa invitación ya no sirve. Pide una nueva.";

export class PreviewRepo implements Repo {
  readonly mode = "preview" as const;
  private constructor(private userKey: string | null) {}

  static async create() {
    const c = await cookies();
    return new PreviewRepo(c.get(PREVIEW_COOKIE)?.value ?? null);
  }

  version() { return store().version; }
  private touch() { store().version = Date.now(); }

  private get meId(): string | null {
    const user = this.userKey && Object.hasOwn(PREVIEW_USERS, this.userKey) ? PREVIEW_USERS[this.userKey as keyof typeof PREVIEW_USERS] : null;
    return user?.id ?? null;
  }

  async isAuthenticated() { return this.meId !== null; }

  private spacesOf(id: string) {
    return store().spaces.filter((s) => s.members.includes(id));
  }

  private summaries(id: string) {
    const mine = this.spacesOf(id);
    return summarizeSpaces(id, {
      members: mine.flatMap((s) => s.members.map((userId) => ({ spaceId: s.id, userId }))),
      paired: new Set(mine.filter((s) => s.paired).map((s) => s.id)),
      names: new Map(Object.entries(store().profiles).map(([userId, p]) => [userId, p.displayName])),
      pauses: mine.flatMap((s) => [...s.pauses].map((userId) => ({ spaceId: s.id, userId }))),
      hidden: new Set(mine.filter((s) => s.hidden.has(id)).map((s) => s.id)),
      deletions: new Map(mine.filter((s) => s.deletion).map((s) => [s.id, s.deletion!])),
      accountDeletions: store().accountDeletions,
    });
  }

  async getAccount() {
    const id = this.meId;
    if (!id) return null;
    return { id, deletesAt: store().accountDeletions.get(id) ?? null, hidden: this.summaries(id).filter((s) => s.hidden) };
  }

  async getAnnouncement(): Promise<Announcement | null> {
    const me = this.meId;
    const pending = store().announcements.filter((a) => a.userId === me && !a.seenAt)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    return pending ? { id: pending.id, title: pending.title, body: pending.body, link: pending.link, confirm: pending.confirm } : null;
  }

  async markAnnouncementSeen(id: string) {
    const me = this.meId;
    if (!me) throw new RepoError("no viewer", "Tu sesión expiró. Vuelve a entrar.");
    const mine = store().announcements.find((a) => a.id === id && a.userId === me && !a.seenAt);
    if (mine) mine.seenAt = new Date().toISOString();
  }

  async getViewer(): Promise<Viewer | null> {
    const id = this.meId;
    if (!id) return null;
    const all = this.summaries(id);
    const spaces = all.filter((s) => !s.hidden);
    if (!spaces.length) return null;
    const p = store().profiles;
    const preferred = await readActiveSpace();
    const active = spaces.find((s) => s.id === preferred) ?? spaces[0];
    return {
      spaceId: active.id,
      partner: active.partner,
      canInvite: active.canInvite,
      space: active,
      spaces,
      hidden: all.filter((s) => s.hidden),
      accountDeletesAt: store().accountDeletions.get(id) ?? null,
      me: { id, displayName: p[id].displayName, handwriting: p[id].handwriting, timezone: "America/Bogota", signaturePath: p[id].signaturePath, shareReads: p[id].shareReads },
    };
  }

  private me() {
    const id = this.meId;
    if (!id) throw new RepoError("unauthenticated", "Tu sesión expiró. Vuelve a entrar.");
    return id;
  }

  /** Persona y espacio activo: todo se acota a este contexto. */
  private async ctx(expected?: string) {
    const v = await this.getViewer();
    if (!v) throw new RepoError("unauthenticated", "Tu sesión expiró. Vuelve a entrar.");
    if (expected && expected !== v.spaceId) throw new RepoError("stale space", STALE_SPACE);
    return { me: v.me.id, spaceId: v.spaceId, partner: v.partner?.id ?? null, viewer: v };
  }

  /** Igual que ctx, pero para escribir: en pausa no se puede. */
  private async write(expected?: string) {
    const context = await this.ctx(expected);
    if (context.viewer.space.paused) throw new RepoError("paused", PAUSED_SPACE);
    return context;
  }

  // ------------------------------------------- Pausa, ocultar y borrar

  private mySpace(spaceId: string) {
    const space = this.spacesOf(this.me()).find((s) => s.id === spaceId);
    if (!space) throw new RepoError("denied", "No haces parte de ese espacio.");
    return space;
  }

  private isPaused(space: PSpace) {
    return space.pauses.size > 0 || space.members.some((m) => store().accountDeletions.has(m));
  }

  /** Lo programado que no ha llegado vuelve a borradores, como en la base. */
  private holdScheduled(spaceId: string) {
    for (const n of store().notes) {
      if (n.spaceId === spaceId && n.status === "sent" && n.deliveredAt && new Date(n.deliveredAt) > new Date()) {
        Object.assign(n, { status: "draft", deliveredAt: null, signaturePath: null });
      }
    }
  }

  async pauseSpace(spaceId: string) {
    const space = this.mySpace(spaceId);
    this.holdScheduled(spaceId);
    space.pauses.add(this.me());
    this.touch();
  }

  async resumeSpace(spaceId: string) {
    const space = this.mySpace(spaceId);
    space.pauses.delete(this.me());
    if (!this.isPaused(space)) space.hidden.clear();
    this.touch();
  }

  async hideSpace(spaceId: string) {
    const space = this.mySpace(spaceId);
    if (!this.isPaused(space)) throw new RepoError("not paused", "Solo se puede ocultar un espacio en pausa.");
    space.hidden.add(this.me());
    this.touch();
  }

  async unhideSpace(spaceId: string) {
    this.mySpace(spaceId).hidden.delete(this.me());
    this.touch();
  }

  async requestSpaceDeletion(spaceId: string) {
    const space = this.mySpace(spaceId);
    store().invitations.filter((i) => i.spaceId === spaceId).forEach((i) => { i.revoked = true; });
    const alone = space.members.length === 1;
    if (!space.deletion || (alone && !space.deletion.purgeAfter)) {
      space.deletion = { requestedBy: this.me(), purgeAfter: alone ? new Date(Date.now() + GRACE_MS).toISOString() : null };
    }
    this.touch();
  }

  async approveSpaceDeletion(spaceId: string) {
    const space = this.mySpace(spaceId);
    if (!space.deletion || space.deletion.purgeAfter || space.deletion.requestedBy === this.me()) {
      throw new RepoError("denied", "No hay un pedido de la otra persona por aprobar.");
    }
    space.deletion.purgeAfter = new Date(Date.now() + GRACE_MS).toISOString();
    this.touch();
  }

  async cancelSpaceDeletion(spaceId: string) {
    const space = this.mySpace(spaceId);
    if (!space.deletion) throw new RepoError("none", "No hay ningún borrado pendiente.");
    space.deletion = null;
    this.touch();
  }

  async scheduleAccountDeletion() {
    const me = this.me();
    this.spacesOf(me).forEach((s) => this.holdScheduled(s.id));
    const pending = store().accountDeletions;
    if (!pending.has(me)) pending.set(me, new Date(Date.now() + GRACE_MS).toISOString());
    this.touch();
  }

  async cancelAccountDeletion() {
    const me = this.me();
    store().accountDeletions.delete(me);
    this.spacesOf(me).filter((s) => !this.isPaused(s)).forEach((s) => s.hidden.clear());
    this.touch();
  }

  private assertCanJoin() {
    if (store().accountDeletions.has(this.me())) {
      throw new RepoError("deleting", "Tu cuenta está por borrarse. Cancélalo antes de crear o unirte a un espacio.");
    }
  }

  // ------------------------------------------------- Espacios e invitaciones

  async createSpace() {
    const me = this.me();
    this.assertCanJoin();
    if (this.spacesOf(me).length >= MAX_SPACES) throw new RepoError("cap", "Llegaste al máximo de 10 espacios.");
    const id = crypto.randomUUID();
    store().spaces.push(emptySpace(id, [me], false));
    this.touch();
    return { spaceId: id };
  }

  async createInvitation(spaceId: string): Promise<Invitation> {
    const me = this.me();
    const space = this.spacesOf(me).find((s) => s.id === spaceId);
    if (!space) throw new RepoError("denied", "No haces parte de ese espacio.");
    if (space.paired || space.members.length >= 2) throw new RepoError("full", "Este espacio ya no admite invitaciones. Puedes crear otro espacio.");
    if (this.isPaused(space)) throw new RepoError("paused", "Este espacio está en pausa y no admite invitaciones.");
    if (space.deletion) throw new RepoError("deleting", "Este espacio tiene un borrado pendiente y no admite invitaciones.");
    const s = store();
    s.invitations.filter((i) => i.spaceId === spaceId).forEach((i) => { i.revoked = true; });
    const code = Array.from(crypto.getRandomValues(new Uint8Array(INVITE_CODE_LENGTH)), (b) => INVITE_ALPHABET[b % INVITE_ALPHABET.length]).join("");
    const expiresAt = Date.now() + 7 * 86400e3;
    s.invitations.push({ code, spaceId, createdBy: me, expiresAt, used: false, revoked: false });
    return { code, expiresAt: new Date(expiresAt).toISOString() };
  }

  private findInvitation(raw: string) {
    const code = normalizeInviteCode(raw);
    const invitation = store().invitations.find((i) => i.code === code);
    const space = invitation && store().spaces.find((s) => s.id === invitation.spaceId);
    return invitation && space ? { invitation, space } : null;
  }

  async previewInvitation(code: string): Promise<InvitationPreview> {
    const me = this.me();
    const found = this.findInvitation(code);
    if (!found) return { status: "invalid" };
    const { invitation, space } = found;
    if (space.members.includes(me)) return { status: "member", spaceId: space.id };
    if (invitation.used || invitation.revoked || invitation.expiresAt <= Date.now() || space.paired || this.isPaused(space) || space.deletion) return { status: "invalid" };
    return { status: "ok", inviterName: store().profiles[invitation.createdBy].displayName };
  }

  async acceptInvitation(code: string) {
    const me = this.me();
    const preview = await this.previewInvitation(code);
    if (preview.status === "member") throw new RepoError("member", "Ya haces parte de este espacio.");
    const found = this.findInvitation(code);
    if (preview.status !== "ok" || !found) throw new RepoError("invalid", INVALID_INVITE);
    if (this.spacesOf(me).length >= MAX_SPACES) throw new RepoError("cap", "Llegaste al máximo de 10 espacios.");
    this.assertCanJoin();
    found.space.members.push(me);
    found.space.paired = true;
    found.invitation.used = true;
    this.touch();
    return { spaceId: found.space.id };
  }

  // ------------------------------------------------------------------ Notas

  /** Mismas reglas que notes_select en la RLS. */
  private canSee(n: PNote, me: string) {
    return this.spacesOf(me).some((s) => s.id === n.spaceId)
      && (n.authorId === me || (n.recipientId === me && n.status === "sent" && !!n.deliveredAt && new Date(n.deliveredAt) <= new Date()));
  }

  /** Mismas reglas que note_read_status(): autor, ya entregada, y las dos personas comparten sus lecturas. */
  private seenAt(n: PNote, me: string): string | null {
    const profiles = store().profiles;
    if (n.authorId !== me || n.status !== "sent" || !n.deliveredAt || new Date(n.deliveredAt) > new Date()) return null;
    if (!profiles[me]?.shareReads || !profiles[n.recipientId]?.shareReads) return null;
    const read = store().reads.get(`${n.id}:${n.recipientId}`);
    // Una lectura hecha con el interruptor apagado no se destapa al encenderlo.
    return read?.shared ? read.at : null;
  }

  private decorate(n: PNote, me: string): NoteSummary {
    const s = store();
    return sealUnopened({
      ...n,
      isRead: n.authorId === me || s.reads.has(`${n.id}:${me}`),
      readAt: this.seenAt(n, me),
      isFavorite: s.favs.has(`${n.id}:${me}`),
      reaction: s.reactions.get(n.id) ?? null,
      hasAttachments: s.attachments.some((a) => a.noteId === n.id),
    }, me);
  }

  async listReceived({ limit = 60 } = {}) {
    const { me, spaceId } = await this.ctx();
    return store().notes.filter((n) => n.spaceId === spaceId && n.recipientId === me && this.canSee(n, me))
      .sort((a, b) => b.deliveredAt!.localeCompare(a.deliveredAt!)).slice(0, limit).map((n) => this.decorate(n, me));
  }

  async listSent({ archived = false, limit = 60 } = {}) {
    const { me, spaceId } = await this.ctx();
    return store().notes.filter((n) => n.spaceId === spaceId && n.authorId === me && n.status === "sent" && n.archived === archived)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit).map((n) => this.decorate(n, me));
  }

  async listDrafts() {
    const { me, spaceId } = await this.ctx();
    return store().notes.filter((n) => n.spaceId === spaceId && n.authorId === me && n.status === "draft")
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map((n) => this.decorate(n, me));
  }

  async listSealed(): Promise<SealedNote[]> {
    const { me, spaceId } = await this.ctx();
    return store().notes
      .filter((n) => n.spaceId === spaceId && n.recipientId === me && n.status === "sent" && n.deliveredAt && new Date(n.deliveredAt) > new Date())
      .sort((a, b) => a.deliveredAt!.localeCompare(b.deliveredAt!))
      .map((n) => ({ id: n.id, authorId: n.authorId, kind: n.kind, paperColor: n.paperColor, deliveredAt: n.deliveredAt! }));
  }

  async unreadNotes(): Promise<UnreadNotes | null> {
    const { me, spaceId } = await this.ctx();
    const unread = store().notes
      .filter((n) => n.spaceId === spaceId && n.recipientId === me && this.canSee(n, me))
      .sort((a, b) => b.deliveredAt!.localeCompare(a.deliveredAt!)).slice(0, UNREAD_SCAN_LIMIT)
      .filter((n) => countsAsPending(n.kind, n.scheduledAt) && !store().reads.has(`${n.id}:${me}`));
    return { count: unread.length, latestId: unread[0]?.id ?? null };
  }

  async listFavorites() {
    const { me, spaceId } = await this.ctx();
    return store().notes.filter((n) => n.spaceId === spaceId && store().favs.has(`${n.id}:${me}`) && this.canSee(n, me)).map((n) => this.decorate(n, me));
  }

  async getNote(id: string): Promise<NoteDetail | null> {
    const { me, spaceId } = await this.ctx();
    const n = store().notes.find((x) => x.id === id && x.spaceId === spaceId);
    if (!n || !this.canSee(n, me)) return null;
    const parent = n.parentNoteId ? store().notes.find((x) => x.id === n.parentNoteId && x.spaceId === spaceId) : null;
    const summary = this.decorate(n, me);
    // La notica a la que responde puede ser una que quien mira aún no abre.
    const quoted = parent && this.canSee(parent, me) ? this.decorate(parent, me) : null;
    return {
      ...summary,
      attachments: isClosed(summary, me) ? [] : store().attachments.filter((a) => a.noteId === id).map((a) => ({ id: a.id, type: a.type, url: a.url })),
      parent: quoted ? {
        id: quoted.id, excerpt: quoted.content.slice(0, 140), imageOnly: !isClosed(quoted, me) && !quoted.content,
        imageUrl: !isClosed(quoted, me) && !quoted.content ? this.firstImage(quoted.id) : null,
      } : null,
    };
  }

  private firstImage(noteId: string) {
    return store().attachments.find((a) => a.noteId === noteId)?.url ?? null;
  }

  async withImagePreviews(notes: NoteSummary[]) {
    const { me } = await this.ctx();
    return notes.map((n) => (!n.content && n.hasAttachments && !isClosed(n, me) ? { ...n, previewUrl: this.firstImage(n.id) } : n));
  }

  async locateNote(id: string) {
    const { me, spaceId, viewer } = await this.ctx();
    const n = store().notes.find((x) => x.id === id);
    if (!n || n.spaceId === spaceId || !this.canSee(n, me)) return null;
    const space = viewer.spaces.find((s) => s.id === n.spaceId);
    return space ? { spaceId: space.id, partnerName: space.partner?.displayName ?? null } : null;
  }

  async saveNote(input: NoteInput, files: UploadFile[]) {
    const { me, spaceId, partner } = await this.write(input.spaceId);
    if (!partner) throw new RepoError("no partner", "Todavía no hay nadie más en tu rinconcito.");
    const s = store();
    const now = new Date();
    const deliver = input.send ? (input.scheduledAt && new Date(input.scheduledAt) > now ? input.scheduledAt : now.toISOString()) : null;
    if (input.parentNoteId) {
      const parent = s.notes.find((x) => x.id === input.parentNoteId);
      if (!parent || parent.spaceId !== spaceId || !this.canSee(parent, me)) deny();
    }
    if (!input.send && s.notes.some((x) => x.id === input.id && x.authorId === me && x.status === "sent")) {
      throw new RepoError("already sent", ALREADY_SENT);
    }
    // As the database trigger: a sent note has text or an image.
    const keepsSent = s.notes.some((x) => x.id === input.id && x.status === "sent");
    if ((input.send || keepsSent) && !input.content && !files.length && !s.attachments.some((a) => a.noteId === input.id)) {
      throw new RepoError("empty note", EMPTY_NOTE);
    }
    let n: PNote | undefined;
    if (input.id) {
      n = s.notes.find((x) => x.id === input.id && x.spaceId === spaceId);
      if (!n || n.authorId !== me) deny();
      const target = n!;
      const alreadyDelivered = target.status === "sent" && target.deliveredAt && new Date(target.deliveredAt) <= now;
      // Como el trigger: ya entregada, solo el texto y el enlace cambian.
      if (alreadyDelivered && (
        target.paperColor !== input.paperColor || target.paperStyle !== input.paperStyle || target.kind !== input.kind
        || target.ink !== input.ink || target.stamp !== input.stamp || target.signed !== input.signed
        || target.openingEffect !== input.openingEffect
        || target.envelopeTitle !== (input.kind === "abre_cuando" ? input.envelopeTitle : null)
        || target.parentNoteId !== input.parentNoteId
      )) throw new RepoError("delivered", DELIVERED_LOCKED);
      if (alreadyDelivered && (target.content !== input.content || target.musicUrl !== input.musicUrl)) target.editedAt = now.toISOString();
      Object.assign(target, {
        content: input.content, paperColor: input.paperColor, paperStyle: input.paperStyle, kind: input.kind,
        ink: input.ink, stamp: input.stamp, openingEffect: input.openingEffect, signed: input.signed,
        envelopeTitle: input.kind === "abre_cuando" ? input.envelopeTitle : null, musicUrl: input.musicUrl,
        updatedAt: now.toISOString(),
      });
      if (!alreadyDelivered) {
        target.scheduledAt = input.scheduledAt;
        if (input.send && target.status === "draft") target.signaturePath = input.signed ? s.profiles[me].signaturePath : null;
        if (input.send) { target.status = "sent"; target.deliveredAt = deliver; }
      }
      if (!input.signed) target.signaturePath = null;
    } else {
      if (s.notes.filter((x) => x.authorId === me && Date.now() - new Date(x.createdAt).getTime() < 60e3).length >= 30)
        throw new RepoError("rate", "Demasiadas noticas seguidas. Respira y vuelve a intentarlo.");
      n = note({
        spaceId, authorId: me, recipientId: partner, content: input.content, paperColor: input.paperColor,
        paperStyle: input.paperStyle, kind: input.kind, envelopeTitle: input.kind === "abre_cuando" ? input.envelopeTitle : null,
        ink: input.ink, stamp: input.stamp, openingEffect: input.openingEffect, signed: input.signed,
        signaturePath: input.send && input.signed ? s.profiles[me].signaturePath : null,
        musicUrl: input.musicUrl, scheduledAt: input.scheduledAt, parentNoteId: input.parentNoteId,
        status: input.send ? "sent" : "draft", deliveredAt: deliver, createdAt: now.toISOString(),
      });
      s.notes.push(n);
    }
    const imageIds = files.map((f) => {
      const id = crypto.randomUUID();
      s.attachments.push({ id, noteId: n!.id, type: f.kind, url: `data:${f.mime};base64,${Buffer.from(f.bytes).toString("base64")}` });
      return id;
    });
    this.touch();
    return { id: n!.id, deliveredAt: n!.deliveredAt, imageIds };
  }

  async removeDraftImage(noteId: string, imageId: string) {
    const note = await this.ownNote(noteId);
    if (note.status !== "draft") throw new RepoError("not a draft", NOT_A_DRAFT);
    const s = store();
    s.attachments = s.attachments.filter((a) => a.id !== imageId || a.noteId !== noteId);
    this.touch();
  }

  async editNote(input: NoteEditInput) {
    const { me, spaceId } = await this.write(input.spaceId);
    const n = store().notes.find((x) => x.id === input.id && x.spaceId === spaceId && x.authorId === me);
    if (!n || n.status !== "sent" || !n.deliveredAt || new Date(n.deliveredAt) > new Date()) {
      throw new RepoError("not found", "Esa notica no es tuya, todavía no llega o ya no existe.");
    }
    if (!input.content && !store().attachments.some((a) => a.noteId === n.id)) throw new RepoError("empty note", EMPTY_NOTE);
    // Como el trigger: la marca solo se mueve si algo cambió de verdad.
    const musicUrl = input.musicUrl === undefined ? n.musicUrl : input.musicUrl;
    if (n.content !== input.content || n.musicUrl !== musicUrl) n.editedAt = new Date().toISOString();
    n.content = input.content;
    n.musicUrl = musicUrl;
    n.updatedAt = new Date().toISOString();
    this.touch();
    return { editedAt: n.editedAt };
  }

  private async ownNote(id: string) {
    const { me, spaceId } = await this.write();
    const n = store().notes.find((x) => x.id === id && x.spaceId === spaceId && x.authorId === me);
    if (!n) deny();
    return n!;
  }

  async deleteNote(id: string) {
    const n = await this.ownNote(id);
    const s = store();
    s.notes.splice(s.notes.indexOf(n), 1);
    s.attachments = s.attachments.filter((a) => a.noteId !== id);
    s.songFeedback = s.songFeedback.filter((f) => f.songId !== id);
    s.songListens = s.songListens.filter((l) => l.songId !== id);
    this.touch();
  }

  async setArchived(id: string, archived: boolean) {
    (await this.ownNote(id)).archived = archived;
    this.touch();
  }

  private async visibleNote(id: string) {
    const { me, spaceId } = await this.ctx();
    const n = store().notes.find((x) => x.id === id && x.spaceId === spaceId);
    if (!n || !this.canSee(n, me)) deny();
    return { me, note: n! };
  }

  private async requireReceived(id: string) {
    const { me, note: n } = await this.visibleNote(id);
    if (n.recipientId !== me) deny();
    return me;
  }

  async markRead(id: string) {
    const me = await this.requireReceived(id);
    const key = `${id}:${me}`;
    // Como en la base (ignoreDuplicates): la primera lectura es la que cuenta.
    // Hora y permiso se fijan ahora, como el trigger note_reads_before_write.
    if (!store().reads.has(key)) {
      store().reads.set(key, { at: new Date().toISOString(), shared: store().profiles[me]?.shareReads ?? true });
    }
  }

  async setReaction(id: string, reaction: ReactionKind | null) {
    await this.write();
    await this.requireReceived(id);
    if (reaction) store().reactions.set(id, reaction); else store().reactions.delete(id);
    this.touch();
  }

  async setFavorite(id: string, favorite: boolean) {
    const { me } = await this.visibleNote(id);
    if (favorite) store().favs.add(`${id}:${me}`); else store().favs.delete(`${id}:${me}`);
  }

  async latestNudge(): Promise<Nudge | null> {
    const { me, spaceId } = await this.ctx();
    const n = store().nudges.filter((x) => x.spaceId === spaceId && x.to === me && Date.now() - new Date(x.at).getTime() < 12 * 3600e3).at(-1);
    return n ? { fromId: n.from, at: n.at } : null;
  }

  async countNudges(since?: string) {
    const { me, spaceId, partner } = await this.ctx();
    if (!partner) return null;
    return store().nudges.filter((x) => x.spaceId === spaceId && x.to === me && x.from === partner && (!since || x.at >= since)).length;
  }

  async sendNudge(expected: string) {
    const { me, spaceId, partner } = await this.write(expected);
    if (!partner) return;
    const s = store();
    if (s.nudges.some((x) => x.from === me && x.to === partner && Date.now() - new Date(x.at).getTime() < 10 * 60e3))
      throw new RepoError("rate", "Ya le dejaste saber que pensaste en él/ella hace un ratico");
    s.nudges.push({ spaceId, from: me, to: partner, at: new Date().toISOString() });
    this.touch();
  }

  // ------------------------------------------------------ Recuerdos y planes

  async listMemories() {
    const { spaceId } = await this.ctx();
    return store().memories.filter((m) => m.spaceId === spaceId)
      .sort((a, b) => (b.memoryDate ?? b.createdAt).localeCompare(a.memoryDate ?? a.createdAt));
  }

  async createMemory(input: MemoryInput) {
    const { me, spaceId } = await this.write(input.spaceId);
    if (input.noteId && !store().notes.some((n) => n.id === input.noteId && n.spaceId === spaceId && this.canSee(n, me))) deny();
    const id = crypto.randomUUID();
    store().memories.push({
      id, spaceId, createdBy: me, noteId: input.noteId, title: input.title, description: input.description,
      anecdote: input.anecdote, memoryDate: input.memoryDate, songUrl: input.songUrl,
      photoUrl: input.photo ? `data:${input.photo.mime};base64,${Buffer.from(input.photo.bytes).toString("base64")}` : null,
      createdAt: new Date().toISOString(),
    });
    this.touch();
    return { id };
  }

  async deleteMemory(id: string) {
    const { me, spaceId } = await this.write();
    const s = store();
    const i = s.memories.findIndex((m) => m.id === id && m.spaceId === spaceId && m.createdBy === me);
    if (i < 0) throw new RepoError("not found", "Ese recuerdo no es tuyo o ya no existe.");
    s.memories.splice(i, 1);
    this.touch();
  }

  async listPlans() {
    const { spaceId } = await this.ctx();
    return store().plans.filter((p) => p.spaceId === spaceId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  async addPlan(expected: string, description: string) {
    const { me, spaceId } = await this.write(expected);
    store().plans.push({ id: crypto.randomUUID(), spaceId, createdBy: me, description, done: false, createdAt: new Date().toISOString() });
    this.touch();
  }
  async setPlanDone(id: string, done: boolean) {
    const { spaceId } = await this.write();
    const p = store().plans.find((x) => x.id === id && x.spaceId === spaceId);
    if (!p) throw new RepoError("not found", "Ese plan ya no existe.");
    p.done = done;
    this.touch();
  }
  async deletePlan(id: string) {
    const { me, spaceId } = await this.write();
    const s = store();
    const i = s.plans.findIndex((p) => p.id === id && p.spaceId === spaceId && p.createdBy === me);
    if (i < 0) throw new RepoError("not found", "Ese plan no es tuyo o ya no existe.");
    s.plans.splice(i, 1);
    this.touch();
  }

  // ----------------------------------------------------------------- Perfil

  async getPreferences() { return { ...store().prefs[this.me()] }; }
  async updatePreferences(p: Preferences) { store().prefs[this.me()] = { ...p }; }
  async updateProfile(p: { displayName: string; handwriting: boolean }) {
    const me = this.me();
    store().profiles[me] = { ...store().profiles[me], ...p };
    this.touch();
  }

  async setShareReads(share: boolean) {
    store().profiles[this.me()].shareReads = share;
    this.touch();
  }

  async setSignature(path: string | null) {
    const me = this.me();
    store().profiles[me].signaturePath = path;
    this.touch();
  }

  // ------------------------------------------- Vales: mismas reglas que la RLS

  async listVouchers() {
    const { me, spaceId } = await this.ctx();
    return store().vouchers.filter((v) => v.spaceId === spaceId && (v.authorId === me || v.recipientId === me))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((v) => ({ ...v }));
  }

  async giveVoucher(expected: string, input: VoucherInput) {
    const { me, spaceId, partner } = await this.write(expected);
    if (!partner) throw new RepoError("no partner", "Todavía no hay nadie más en tu rinconcito.");
    const s = store();
    if (s.vouchers.filter((v) => v.authorId === me && Date.now() - new Date(v.createdAt).getTime() < 3600e3).length >= 20)
      throw new RepoError("rate", "Demasiados vales seguidos. Intenta en un rato.");
    s.vouchers.push({
      id: crypto.randomUUID(), spaceId, authorId: me, recipientId: partner, title: input.title, detail: input.detail,
      paperColor: input.paperColor, stamp: input.stamp, used: false, usedAt: null, createdAt: new Date().toISOString(),
    });
    this.touch();
  }

  async useVoucher(id: string) {
    const { me, spaceId } = await this.write();
    const v = store().vouchers.find((x) => x.id === id && x.spaceId === spaceId);
    if (!v || v.recipientId !== me) throw new RepoError("denied", "Ese vale no es tuyo para usar.");
    if (v.used) throw new RepoError("used", "Este vale ya se usó");
    v.used = true; v.usedAt = new Date().toISOString();
    this.touch();
  }

  async withdrawVoucher(id: string) {
    const { me, spaceId } = await this.write();
    const s = store();
    const i = s.vouchers.findIndex((x) => x.id === id && x.spaceId === spaceId && x.authorId === me && !x.used);
    if (i < 0) throw new RepoError("denied", "Ese vale ya se usó o no es tuyo.");
    s.vouchers.splice(i, 1);
    this.touch();
  }

  // ------------------------------------------- Compromisos: mismas reglas que las funciones de la base

  private static readonly SEALED = "Este compromiso ya está firmado: no se puede cambiar ni borrar.";

  async listCommitments(): Promise<Commitment[]> {
    const { spaceId } = await this.ctx();
    return store().commitments.filter((c) => c.spaceId === spaceId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((c) => ({ ...c }));
  }

  async pendingCommitments() {
    const { me } = await this.ctx();
    return pendingFor(await this.listCommitments(), me);
  }

  private commitmentContext(context: { spaceId: string; partner: string | null }, needsPartner: boolean) {
    if (needsPartner && !context.partner) throw new RepoError("no partner", "Para esto hace falta que la otra persona esté en el espacio.");
  }

  /** La fila del espacio activo, pendiente y en la que quien mira puede hacer lo pedido. */
  private async openCommitment(id: string, who: "proposer" | "partner", needsPartner: boolean, revision?: number) {
    const context = await this.write();
    const c = store().commitments.find((x) => x.id === id && x.spaceId === context.spaceId);
    if (!c) throw new RepoError("not found", "Ese compromiso ya no existe.");
    this.commitmentContext(context, needsPartner);
    if (c.signedAt) throw new RepoError("sealed", PreviewRepo.SEALED);
    if (who === "proposer" && c.proposedBy !== context.me) throw new RepoError("denied", "Solo quien lo propuso puede cambiarlo o retirarlo.");
    if (who === "partner" && c.proposedBy === context.me) throw new RepoError("denied", "La firma y el pedido de cambio son de la otra persona.");
    if (revision !== undefined && c.revision !== revision) throw new RepoError("stale text", "El texto cambió mientras lo leías. Revisa la nueva versión antes de firmar.");
    return { c, me: context.me };
  }

  async proposeCommitment(input: CommitmentInput) {
    const context = await this.write(input.spaceId);
    this.commitmentContext(context, true);
    const { me, spaceId } = context;
    const s = store();
    if (s.commitments.filter((c) => c.proposedBy === me && Date.now() - new Date(c.createdAt).getTime() < 3600e3).length >= 30)
      throw new RepoError("rate", "Demasiados compromisos seguidos. Intenta en un rato.");
    if (s.commitments.filter((c) => c.spaceId === spaceId).length >= 500)
      throw new RepoError("quota", "Este espacio llegó al máximo de 500 compromisos.");
    const id = crypto.randomUUID();
    s.commitments.push({
      id, spaceId, proposedBy: me, signedBy: null, title: input.title, detail: input.detail, changeRequest: null, revision: 1, requestRevision: 0,
      signedAt: null, proposerName: null, signerName: null, createdAt: new Date().toISOString(),
    });
    this.touch();
    return { id };
  }

  async editCommitment(input: CommitmentEdit) {
    const { c } = await this.openCommitment(input.id, "proposer", true);
    if (c.revision !== input.revision) throw new RepoError("stale text", "El texto cambió mientras lo editabas. Revisa la nueva versión antes de guardar.");
    if (c.requestRevision !== input.requestRevision) throw new RepoError("stale request", "Te pidieron un cambio mientras editabas. Léelo antes de guardar.");
    Object.assign(c, { title: input.title, detail: input.detail, changeRequest: null, revision: c.revision + 1 });
    this.touch();
  }

  async withdrawCommitment(id: string) {
    const { c } = await this.openCommitment(id, "proposer", false);
    const s = store();
    s.commitments.splice(s.commitments.indexOf(c), 1);
    this.touch();
  }

  async requestCommitmentChange(id: string, revision: number, message: string) {
    const { c } = await this.openCommitment(id, "partner", true, revision);
    c.changeRequest = message;
    c.requestRevision += 1;
    this.touch();
  }

  async signCommitment(id: string, revision: number) {
    const context = await this.write();
    const done = store().commitments.find((x) => x.id === id && x.spaceId === context.spaceId);
    // Un doble toque de quien ya firmó no es un error.
    if (done?.signedAt && done.signedBy === context.me && done.revision === revision) return;
    const { c, me } = await this.openCommitment(id, "partner", true, revision);
    const profiles = store().profiles;
    Object.assign(c, {
      signedBy: me, signedAt: new Date().toISOString(), changeRequest: null,
      proposerName: profiles[c.proposedBy!].displayName, signerName: profiles[me].displayName,
    });
    this.touch();
  }

  // ------------------------------------------- Nosotros: cada quien escribe la suya

  async listProfileCards(): Promise<ProfileCard[]> {
    const { spaceId } = await this.ctx();
    return structuredClone(store().cards.filter((c) => c.spaceId === spaceId));
  }

  async saveProfileCard(patch: ProfileCardPatch) {
    const { me, spaceId } = await this.write(patch.spaceId);
    const s = store();
    let card = s.cards.find((c) => c.spaceId === spaceId && c.userId === me);
    if (!card) s.cards.push(card = { spaceId, userId: me, birthday: null, fields: {}, extras: [] });
    for (const [key, value] of Object.entries(patch.fields)) {
      if (key === "birthday") card.birthday = value || null;
      else if (value) card.fields[key] = value;
      else delete card.fields[key];
    }
    if (patch.extras) {
      const merged = mergeExtras(card.extras, patch.extrasBase ?? [], patch.extras);
      if (merged.length > CARD_EXTRAS_MAX) throw new RepoError("too many", "Con lo que guardaste desde otro lado serían más de 10 datos tuyos. Quita alguno.");
      card.extras = merged.map((e) => ({ ...e }));
    }
    this.touch();
  }

  // ------------------------------------------- Nuestra playlist: mismas reglas que space_playlist()

  async listPlaylist(limit = PLAYLIST_PAGE): Promise<PlaylistPage> {
    const { me, spaceId } = await this.ctx();
    const s = store();
    const dedications: PlaylistEntry[] = s.dedications.filter((d) => d.spaceId === spaceId)
      .map((d) => ({ id: d.id, source: "dedication", noteId: null, authorId: d.authorId, musicUrl: d.musicUrl, message: d.message, at: d.createdAt }));
    const opened = new Set(s.notes.filter((n) => s.reads.has(`${n.id}:${me}`)).map((n) => n.id));
    // Solo se pasan las noticas de este espacio en las que quien mira es autor o destinatario.
    const mine = s.notes.filter((n) => n.spaceId === spaceId && (n.authorId === me || n.recipientId === me));
    // Pasa por lo mismo que Supabase: las filas que devolvería space_playlist() y luego playlistFromRows.
    return playlistFromRows(playlistRowsFor([...dedications, ...notePlaylistEntries(mine, me, opened)], limit), limit);
  }

  async createDedication(input: DedicationInput) {
    const { me, spaceId, partner } = await this.write(input.spaceId);
    if (!partner) throw new RepoError("no partner", "Todavía no hay nadie más en tu rinconcito.");
    const s = store();
    if (s.dedications.filter((d) => d.authorId === me && Date.now() - new Date(d.createdAt).getTime() < 3600e3).length >= 30)
      throw new RepoError("rate", "Demasiadas canciones seguidas. Intenta en un rato.");
    if (s.dedications.filter((d) => d.spaceId === spaceId).length >= 500)
      throw new RepoError("quota", "Este espacio llegó al máximo de 500 canciones dedicadas.");
    const id = crypto.randomUUID();
    s.dedications.push({ id, spaceId, authorId: me, musicUrl: input.musicUrl, message: input.message, createdAt: new Date().toISOString() });
    this.touch();
    return { id };
  }

  async deleteDedication(id: string) {
    const { me, spaceId } = await this.write();
    const s = store();
    const i = s.dedications.findIndex((d) => d.id === id && d.spaceId === spaceId && d.authorId === me);
    if (i < 0) throw new RepoError("not found", "Esa canción no es tuya o ya no existe.");
    s.dedications.splice(i, 1);
    // Mirrors the database cascade.
    s.songFeedback = s.songFeedback.filter((f) => f.songId !== id);
    s.songListens = s.songListens.filter((l) => l.songId !== id);
    this.touch();
  }

  // ------------------------------------- Reactions, listens and news: same rules as the database

  /** The song, only if the viewer can see it in that space (like song_for_viewer). */
  private songFor(me: string, spaceId: string, source: PlaylistSource, id: string): { authorId: string; musicUrl: string } | null {
    const s = store();
    if (source === "dedication") return s.dedications.find((d) => d.id === id && d.spaceId === spaceId) ?? null;
    const note = s.notes.filter((n) => n.id === id && n.spaceId === spaceId);
    return notePlaylistEntries(note, me, this.openedBy(me))[0] ?? null;
  }

  private openedBy(me: string) {
    return new Set(store().notes.filter((n) => store().reads.has(`${n.id}:${me}`)).map((n) => n.id));
  }

  /** What RLS would allow reading: visible songs, for the link they have today. */
  private visibleFeedback(me: string, spaceId: string) {
    return store().songFeedback.filter((f) => f.spaceId === spaceId && this.songFor(me, spaceId, f.source, f.songId)?.musicUrl === f.musicUrl);
  }

  /** Like heard_songs(): for note songs, both people must share their read receipts. */
  private heardBy(me: string, spaceId: string, ids: ReadonlySet<string>) {
    const { songListens, profiles, reads } = store();
    const heard = songListens.filter((l) => {
      if (l.spaceId !== spaceId || l.userId === me || !ids.has(l.songId)) return false;
      const song = this.songFor(me, spaceId, l.source, l.songId);
      if (!song || song.authorId !== me) return false;
      if (l.source === "dedication") return true;
      return song.musicUrl === l.musicUrl && Boolean(reads.get(`${l.songId}:${l.userId}`)?.shared) && profiles[l.userId].shareReads && profiles[me].shareReads;
    });
    return [...new Set(heard.map((l) => l.songId))];
  }

  async songResponses(songIds: string[]): Promise<SongResponses> {
    const { me, spaceId } = await this.ctx();
    const ids = new Set(songIds);
    return {
      feedback: this.visibleFeedback(me, spaceId).filter((f) => ids.has(f.songId))
        .map((f) => ({ source: f.source, songId: f.songId, userId: f.userId, reaction: f.reaction, comment: f.comment })),
      heard: this.heardBy(me, spaceId, ids),
    };
  }

  /** Like write_song_feedback(): changes one of the two without overwriting the other. */
  private async writeSongFeedback(target: SongTarget, patch: { reaction: ReactionKind | null } | { comment: string | null }) {
    const { me, spaceId } = await this.ctx(target.spaceId);
    const song = this.songFor(me, spaceId, target.source, target.id);
    if (!song) throw new RepoError("not found", "Esa canción ya no está en la playlist.");
    await this.write();
    const s = store();
    const i = s.songFeedback.findIndex((f) => f.userId === me && f.source === target.source && f.songId === target.id);
    // Feedback about a link the note no longer has is not carried over.
    const kept = i >= 0 && s.songFeedback[i].musicUrl === song.musicUrl ? s.songFeedback[i] : null;
    const next = {
      spaceId, userId: me, source: target.source, songId: target.id, musicUrl: song.musicUrl,
      reaction: kept?.reaction ?? null, reactedAt: kept?.reactedAt ?? null, comment: kept?.comment ?? null, commentedAt: kept?.commentedAt ?? null,
    };
    const now = new Date().toISOString();
    if ("reaction" in patch && patch.reaction !== next.reaction) {
      next.reaction = patch.reaction;
      next.reactedAt = patch.reaction && now;
    }
    if ("comment" in patch && patch.comment !== next.comment) {
      next.comment = patch.comment;
      next.commentedAt = patch.comment && now;
    }
    if (i >= 0) s.songFeedback.splice(i, 1);
    if (next.reaction || next.comment) s.songFeedback.push(next);
    this.touch();
  }

  async setSongReaction(song: SongTarget, reaction: ReactionKind | null) {
    await this.writeSongFeedback(song, { reaction });
  }

  async setSongComment(song: SongTarget, comment: string | null) {
    await this.writeSongFeedback(song, { comment });
  }

  async markSongHeard(target: SongTarget) {
    const { me, spaceId, viewer } = await this.ctx();
    if (spaceId !== target.spaceId || viewer.space.paused) return;
    const song = this.songFor(me, spaceId, target.source, target.id);
    if (!song || song.authorId === me) return;
    const s = store();
    const listen = s.songListens.find((l) => l.userId === me && l.source === target.source && l.songId === target.id);
    if (listen?.musicUrl === song.musicUrl) return;
    if (listen) listen.musicUrl = song.musicUrl;
    else s.songListens.push({ spaceId, userId: me, source: target.source, songId: target.id, musicUrl: song.musicUrl });
    this.touch();
  }

  async playlistNews(): Promise<PlaylistNews> {
    const { me, spaceId } = await this.ctx();
    const s = store();
    const checkedAt = new Date().toISOString();
    const visit = s.playlistVisits.get(`${spaceId}:${me}`);
    const since = visit && visit > s.newsSince ? visit : s.newsSince;
    const isNew = (at: string | null) => Boolean(at && at > since);
    return {
      newSongs: s.dedications.filter((d) => d.spaceId === spaceId && d.authorId !== me && isNew(d.createdAt)).length,
      newReplies: this.visibleFeedback(me, spaceId).filter((f) => f.userId !== me && (isNew(f.reactedAt) || isNew(f.commentedAt))
        && this.songFor(me, spaceId, f.source, f.songId)?.authorId === me).length,
      checkedAt,
    };
  }

  async markPlaylistSeen(spaceId: string, until: string) {
    const { me } = await this.ctx(spaceId);
    const now = new Date().toISOString();
    const key = `${spaceId}:${me}`;
    const seen = new Date(until).toISOString();
    const previous = store().playlistVisits.get(key) ?? "";
    store().playlistVisits.set(key, [previous, seen < now ? seen : now].sort().at(-1)!);
  }

  async exportData() {
    const { me, spaceId } = await this.ctx();
    const s = store();
    const here = s.notes.filter((n) => n.spaceId === spaceId);
    const ids = new Set(here.map((n) => n.id));
    return {
      exported_at: new Date().toISOString(),
      space_id: spaceId,
      profile: { id: me, ...s.profiles[me] },
      notes_written: here.filter((n) => n.authorId === me),
      // Como export_my_data(): lo que aún no abre sale sin texto, enlace ni firma.
      notes_received: here.filter((n) => n.recipientId === me && this.canSee(n, me)).map((n) => {
        if (s.reads.has(`${n.id}:${me}`)) return n;
        const closed: Partial<PNote> = { ...n };
        delete closed.content;
        delete closed.musicUrl;
        delete closed.signaturePath;
        return closed;
      }),
      favorites: [...s.favs].filter((k) => k.endsWith(me)).map((k) => k.split(":")[0]).filter((id) => ids.has(id)),
      memories: s.memories.filter((m) => m.spaceId === spaceId && m.createdBy === me),
      plans: s.plans.filter((p) => p.spaceId === spaceId && p.createdBy === me),
      vouchers: s.vouchers.filter((v) => v.spaceId === spaceId && (v.authorId === me || v.recipientId === me)),
      dedications: s.dedications.filter((d) => d.spaceId === spaceId && d.authorId === me),
      commitments: s.commitments.filter((c) => c.spaceId === spaceId && (c.proposedBy === me || c.signedBy === me)),
      profile_cards: s.cards.filter((c) => c.spaceId === spaceId && c.userId === me),
      song_feedback: s.songFeedback.filter((f) => f.spaceId === spaceId && f.userId === me),
      song_listens: s.songListens.filter((l) => l.spaceId === spaceId && l.userId === me),
      playlist_visits: s.playlistVisits.has(`${spaceId}:${me}`) ? [{ space_id: spaceId, user_id: me, seen_at: s.playlistVisits.get(`${spaceId}:${me}`) }] : [],
      notification_preferences: s.prefs[me],
    };
  }
}
