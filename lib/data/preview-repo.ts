import "server-only";
import { cookies } from "next/headers";
import { RepoError, type Repo } from "./repo";
import type {
  Memory, MemoryInput, NoteDetail, NoteInput, NoteSummary, Nudge, Plan, Preferences,
  ReactionKind, SealedNote, UploadFile, Viewer, Voucher, VoucherInput,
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
} as const;
const SPACE_ID = "33333333-3333-4333-8333-333333333333";
export const PREVIEW_COOKIE = "noticas_preview_user";

type PNote = Omit<NoteSummary, "isRead" | "isFavorite" | "reaction" | "hasAttachments">;
type Store = {
  version: number;
  notes: PNote[];
  reads: Set<string>;
  favs: Set<string>;
  reactions: Map<string, ReactionKind>;
  attachments: { id: string; noteId: string; type: "photo" | "drawing"; url: string }[];
  nudges: { from: string; to: string; at: string }[];
  memories: (Memory & { spaceId: string })[];
  plans: Plan[];
  prefs: Record<string, Preferences>;
  profiles: Record<string, { displayName: string; handwriting: boolean; signaturePath: string | null }>;
  vouchers: Voucher[];
};

// Firma de ejemplo (un garabato cualquiera) para ver cómo se ve una firma.
const DEMO_SIGNATURE = "M18 68 Q 26 22 38 66 Q 44 80 52 52 L 58 70 Q 66 40 78 66 Q 86 78 96 50 Q 104 36 110 64 Q 118 80 132 58 Q 146 38 158 62 Q 176 84 228 60 Q 250 50 276 46";

const g = globalThis as unknown as { __noticasPreview?: Store };
const I = PREVIEW_USERS.ivan.id;
const L = PREVIEW_USERS.laura.id;

function ago(hours: number) {
  return new Date(Date.now() - hours * 3600e3).toISOString();
}

function note(p: Partial<PNote> & Pick<PNote, "authorId" | "recipientId" | "content">): PNote {
  const created = p.createdAt ?? ago(1);
  return {
    id: crypto.randomUUID(), paperColor: "mantequilla", paperStyle: "postit", kind: "notica",
    ink: "grafito", stamp: "ninguna", signed: true, signaturePath: null,
    envelopeTitle: null, musicUrl: null, status: "sent", scheduledAt: null, deliveredAt: created,
    updatedAt: created, archived: false, parentNoteId: null, ...p, createdAt: created,
  };
}

export function seedStore(kind: "demo" | "empty" = "demo"): Store {
  const s: Store = {
    version: Date.now(), notes: [], reads: new Set(), favs: new Set(), reactions: new Map(),
    attachments: [], nudges: [], memories: [], plans: [], vouchers: [],
    prefs: {
      [I]: { newNotes: true, reactions: true, surprises: true, thinkingOfYou: false },
      [L]: { newNotes: true, reactions: true, surprises: true, thinkingOfYou: true },
    },
    profiles: {
      [I]: { displayName: "Iván", handwriting: true, signaturePath: kind === "demo" ? DEMO_SIGNATURE : null },
      [L]: { displayName: "Laura", handwriting: true, signaturePath: null },
    },
  };
  if (kind === "empty") return s;

  // Contenido de ejemplo genérico, solo para ver la interfaz.
  const a = note({ authorId: I, recipientId: L, content: "Vi este café en la esquina de la 45 y me acordé de ti. ¿Vamos el sábado?", paperColor: "mantequilla", stamp: "cafe", signaturePath: DEMO_SIGNATURE, createdAt: ago(50) });
  const b = note({ authorId: L, recipientId: I, content: "Gracias por acompañarme hoy. Me hizo bien caminar contigo.", paperColor: "salvia", paperStyle: "tarjeta", createdAt: ago(30), parentNoteId: a.id });
  const c = note({
    authorId: I, recipientId: L, paperColor: "crema", paperStyle: "carta", ink: "azul", stamp: "montana", signaturePath: DEMO_SIGNATURE, createdAt: ago(20),
    content:
      "Hoy estuve pensando en lo bonito que es conocer a alguien sin afán. Me gusta que hablemos de todo y de nada, que nos riamos de bobadas y que a veces no haga falta decir mucho.\n\nNo sé bien cómo terminar esta cartica, así que solo te dejo esto: me alegra que existas por aquí cerca.",
    musicUrl: "https://open.spotify.com/track/0example",
  });
  const d = note({ authorId: I, recipientId: L, content: "Que te vaya muy bien en la presentación. Vas a estar increíble.", paperColor: "rosa", kind: "del_dia", ink: "sepia", signaturePath: DEMO_SIGNATURE, createdAt: ago(3) });
  const e = note({ authorId: I, recipientId: L, content: "Respira. Todo va a salir bien, y si no, aquí estoy para un café.", paperColor: "lavanda", kind: "abre_cuando", envelopeTitle: "Cuando tengas un día difícil", createdAt: ago(26) });
  const f = note({ authorId: L, recipientId: I, content: "Me gustó la canción que me pasaste. La he puesto tres veces.", paperColor: "crema", paperStyle: "cuaderno", ink: "bosque", createdAt: ago(5) });
  const sealedAt = new Date(Date.now() + 9 * 3600e3).toISOString();
  const sealed = note({ authorId: I, recipientId: L, content: "Buenos días. Que hoy sea un día suavecito.", paperColor: "salvia", scheduledAt: sealedAt, deliveredAt: sealedAt, createdAt: ago(1) });
  const draft = note({ authorId: L, recipientId: I, content: "El otro día me quedé pensando en", status: "draft", deliveredAt: null, createdAt: ago(2) });
  s.notes.push(a, b, c, d, e, f, sealed, draft);
  s.reads.add(`${a.id}:${L}`);
  s.reads.add(`${b.id}:${I}`);
  s.reactions.set(a.id, "sonrisa");
  s.favs.add(`${a.id}:${L}`);
  s.nudges.push({ from: I, to: L, at: ago(0.6) });
  s.memories.push({
    id: crypto.randomUUID(), spaceId: SPACE_ID, createdBy: L, noteId: a.id, title: "El café de la 45",
    description: "Pedimos lo mismo sin ponernos de acuerdo.", anecdote: null, memoryDate: new Date(Date.now() - 4 * 86400e3).toISOString().slice(0, 10),
    songUrl: null, photoUrl: null, createdAt: ago(40),
  });
  s.vouchers.push(
    { id: crypto.randomUUID(), authorId: I, recipientId: L, title: "Un café, yo invito", detail: "En el sitio que tú escojas.", paperColor: "mantequilla", stamp: "cafe", used: false, usedAt: null, createdAt: ago(28) },
    { id: crypto.randomUUID(), authorId: L, recipientId: I, title: "Una caminata sin afán", detail: null, paperColor: "salvia", stamp: "hoja", used: true, usedAt: ago(12), createdAt: ago(80) },
  );
  s.plans.push(
    { id: crypto.randomUUID(), createdBy: L, description: "Ver una película en casa", done: false, createdAt: ago(70) },
    { id: crypto.randomUUID(), createdBy: I, description: "Conocer el restaurante de arepas que nos recomendaron", done: false, createdAt: ago(60) },
    { id: crypto.randomUUID(), createdBy: L, description: "Salir a caminar por el parque un domingo", done: true, createdAt: ago(90) },
  );
  return s;
}

function store(): Store {
  g.__noticasPreview ??= seedStore("demo");
  return g.__noticasPreview;
}
export function resetPreview(kind: "demo" | "empty") {
  g.__noticasPreview = seedStore(kind);
}

const deny = () => { throw new RepoError("forbidden", "Esa notica no es tuya o ya no existe."); };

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
    if (this.userKey === "ivan") return I;
    if (this.userKey === "laura") return L;
    return null;
  }

  async isAuthenticated() { return this.userKey !== null; }

  async getViewer(): Promise<Viewer | null> {
    const id = this.meId;
    if (!id) return null;
    const p = store().profiles;
    const partnerId = id === I ? L : I;
    return {
      spaceId: SPACE_ID,
      me: { id, displayName: p[id].displayName, handwriting: p[id].handwriting, timezone: "America/Bogota", signaturePath: p[id].signaturePath },
      partner: { id: partnerId, displayName: p[partnerId].displayName },
    };
  }

  private me() {
    const id = this.meId;
    if (!id) throw new RepoError("unauthenticated", "Tu sesión expiró. Vuelve a entrar.");
    return id;
  }

  /** Mismas reglas que notes_select en la RLS. */
  private canSee(n: PNote, me: string) {
    return n.authorId === me || (n.recipientId === me && n.status === "sent" && !!n.deliveredAt && new Date(n.deliveredAt) <= new Date());
  }

  private decorate(n: PNote, me: string): NoteSummary {
    const s = store();
    return {
      ...n,
      isRead: n.authorId === me || s.reads.has(`${n.id}:${me}`),
      isFavorite: s.favs.has(`${n.id}:${me}`),
      reaction: s.reactions.get(n.id) ?? null,
      hasAttachments: s.attachments.some((a) => a.noteId === n.id),
    };
  }

  async listReceived({ limit = 60 } = {}) {
    const me = this.me();
    return store().notes.filter((n) => n.recipientId === me && this.canSee(n, me))
      .sort((a, b) => b.deliveredAt!.localeCompare(a.deliveredAt!)).slice(0, limit).map((n) => this.decorate(n, me));
  }

  async listSent({ archived = false, limit = 60 } = {}) {
    const me = this.me();
    return store().notes.filter((n) => n.authorId === me && n.status === "sent" && n.archived === archived)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit).map((n) => this.decorate(n, me));
  }

  async listDrafts() {
    const me = this.me();
    return store().notes.filter((n) => n.authorId === me && n.status === "draft")
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map((n) => this.decorate(n, me));
  }

  async listSealed(): Promise<SealedNote[]> {
    const me = this.me();
    return store().notes
      .filter((n) => n.recipientId === me && n.status === "sent" && n.deliveredAt && new Date(n.deliveredAt) > new Date())
      .sort((a, b) => a.deliveredAt!.localeCompare(b.deliveredAt!))
      .map((n) => ({ id: n.id, authorId: n.authorId, kind: n.kind, paperColor: n.paperColor, deliveredAt: n.deliveredAt! }));
  }

  async listFavorites() {
    const me = this.me();
    return store().notes.filter((n) => store().favs.has(`${n.id}:${me}`) && this.canSee(n, me)).map((n) => this.decorate(n, me));
  }

  async getNote(id: string): Promise<NoteDetail | null> {
    const me = this.me();
    const n = store().notes.find((x) => x.id === id);
    if (!n || !this.canSee(n, me)) return null;
    const parent = n.parentNoteId ? store().notes.find((x) => x.id === n.parentNoteId) : null;
    return {
      ...this.decorate(n, me),
      attachments: store().attachments.filter((a) => a.noteId === id).map((a) => ({ id: a.id, type: a.type, url: a.url })),
      parent: parent && this.canSee(parent, me) ? { id: parent.id, excerpt: parent.content.slice(0, 140) } : null,
    };
  }

  async saveNote(input: NoteInput, files: UploadFile[]) {
    const me = this.me();
    const partner = me === I ? L : I;
    const s = store();
    const now = new Date();
    const deliver = input.send ? (input.scheduledAt && new Date(input.scheduledAt) > now ? input.scheduledAt : now.toISOString()) : null;
    let n: PNote | undefined;
    if (input.id) {
      n = s.notes.find((x) => x.id === input.id);
      if (!n || n.authorId !== me) deny();
      const target = n!;
      const alreadyDelivered = target.status === "sent" && target.deliveredAt && new Date(target.deliveredAt) <= now;
      Object.assign(target, {
        content: input.content, paperColor: input.paperColor, paperStyle: input.paperStyle, kind: input.kind,
        ink: input.ink, stamp: input.stamp, signed: input.signed,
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
        authorId: me, recipientId: partner, content: input.content, paperColor: input.paperColor,
        paperStyle: input.paperStyle, kind: input.kind, envelopeTitle: input.kind === "abre_cuando" ? input.envelopeTitle : null,
        ink: input.ink, stamp: input.stamp, signed: input.signed,
        signaturePath: input.send && input.signed ? s.profiles[me].signaturePath : null,
        musicUrl: input.musicUrl, scheduledAt: input.scheduledAt, parentNoteId: input.parentNoteId,
        status: input.send ? "sent" : "draft", deliveredAt: deliver, createdAt: now.toISOString(),
      });
      s.notes.push(n);
    }
    for (const f of files) {
      const url = `data:${f.mime};base64,${Buffer.from(f.bytes).toString("base64")}`;
      s.attachments.push({ id: crypto.randomUUID(), noteId: n!.id, type: f.kind, url });
    }
    this.touch();
    return { id: n!.id, deliveredAt: n!.deliveredAt };
  }

  async deleteNote(id: string) {
    const me = this.me();
    const s = store();
    const i = s.notes.findIndex((x) => x.id === id && x.authorId === me);
    if (i < 0) deny();
    s.notes.splice(i, 1);
    s.attachments = s.attachments.filter((a) => a.noteId !== id);
    this.touch();
  }

  async setArchived(id: string, archived: boolean) {
    const me = this.me();
    const n = store().notes.find((x) => x.id === id && x.authorId === me);
    if (!n) deny();
    n!.archived = archived;
    this.touch();
  }

  private requireReceived(id: string) {
    const me = this.me();
    const n = store().notes.find((x) => x.id === id);
    if (!n || n.recipientId !== me || !this.canSee(n, me)) deny();
    return me;
  }

  async markRead(id: string) {
    const me = this.requireReceived(id);
    store().reads.add(`${id}:${me}`);
  }

  async setReaction(id: string, reaction: ReactionKind | null) {
    this.requireReceived(id);
    if (reaction) store().reactions.set(id, reaction); else store().reactions.delete(id);
    this.touch();
  }

  async setFavorite(id: string, favorite: boolean) {
    const me = this.me();
    const n = store().notes.find((x) => x.id === id);
    if (!n || !this.canSee(n, me)) deny();
    if (favorite) store().favs.add(`${id}:${me}`); else store().favs.delete(`${id}:${me}`);
  }

  async latestNudge(): Promise<Nudge | null> {
    const me = this.me();
    const n = store().nudges.filter((x) => x.to === me && Date.now() - new Date(x.at).getTime() < 12 * 3600e3).at(-1);
    return n ? { fromId: n.from, at: n.at } : null;
  }

  async sendNudge() {
    const me = this.me();
    const s = store();
    if (s.nudges.some((x) => x.from === me && Date.now() - new Date(x.at).getTime() < 10 * 60e3))
      throw new RepoError("rate", "Ya le dejaste saber que pensaste en él/ella hace un ratico");
    s.nudges.push({ from: me, to: me === I ? L : I, at: new Date().toISOString() });
    this.touch();
  }

  async listMemories() {
    this.me();
    return [...store().memories].sort((a, b) => (b.memoryDate ?? b.createdAt).localeCompare(a.memoryDate ?? a.createdAt));
  }

  async createMemory(input: MemoryInput) {
    const me = this.me();
    const id = crypto.randomUUID();
    store().memories.push({
      id, spaceId: SPACE_ID, createdBy: me, noteId: input.noteId, title: input.title, description: input.description,
      anecdote: input.anecdote, memoryDate: input.memoryDate, songUrl: input.songUrl,
      photoUrl: input.photo ? `data:${input.photo.mime};base64,${Buffer.from(input.photo.bytes).toString("base64")}` : null,
      createdAt: new Date().toISOString(),
    });
    this.touch();
    return { id };
  }

  async deleteMemory(id: string) {
    const me = this.me();
    const s = store();
    const i = s.memories.findIndex((m) => m.id === id && m.createdBy === me);
    if (i < 0) deny();
    s.memories.splice(i, 1);
    this.touch();
  }

  async listPlans() { this.me(); return [...store().plans].sort((a, b) => b.createdAt.localeCompare(a.createdAt)); }
  async addPlan(description: string) {
    const me = this.me();
    store().plans.push({ id: crypto.randomUUID(), createdBy: me, description, done: false, createdAt: new Date().toISOString() });
    this.touch();
  }
  async setPlanDone(id: string, done: boolean) {
    this.me();
    const p = store().plans.find((x) => x.id === id);
    if (p) p.done = done;
    this.touch();
  }
  async deletePlan(id: string) {
    const me = this.me();
    const s = store();
    const i = s.plans.findIndex((p) => p.id === id && p.createdBy === me);
    if (i < 0) deny();
    s.plans.splice(i, 1);
    this.touch();
  }

  async getPreferences() { return { ...store().prefs[this.me()] }; }
  async updatePreferences(p: Preferences) { store().prefs[this.me()] = { ...p }; }
  async updateProfile(p: { displayName: string; handwriting: boolean }) {
    const me = this.me();
    store().profiles[me] = { ...store().profiles[me], ...p };
    this.touch();
  }

  async setSignature(path: string | null) {
    const me = this.me();
    store().profiles[me].signaturePath = path;
    this.touch();
  }

  // Vales: mismas reglas que la RLS.
  async listVouchers() {
    const me = this.me();
    return store().vouchers.filter((v) => v.authorId === me || v.recipientId === me)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((v) => ({ ...v }));
  }

  async giveVoucher(input: VoucherInput) {
    const me = this.me();
    const s = store();
    if (s.vouchers.filter((v) => v.authorId === me && Date.now() - new Date(v.createdAt).getTime() < 3600e3).length >= 20)
      throw new RepoError("rate", "Demasiados vales seguidos. Intenta en un rato.");
    s.vouchers.push({
      id: crypto.randomUUID(), authorId: me, recipientId: me === I ? L : I, title: input.title, detail: input.detail,
      paperColor: input.paperColor, stamp: input.stamp, used: false, usedAt: null, createdAt: new Date().toISOString(),
    });
    this.touch();
  }

  async useVoucher(id: string) {
    const me = this.me();
    const v = store().vouchers.find((x) => x.id === id);
    if (!v || v.recipientId !== me) throw new RepoError("denied", "Ese vale no es tuyo para usar.");
    if (v.used) throw new RepoError("used", "Este vale ya se usó");
    v.used = true; v.usedAt = new Date().toISOString();
    this.touch();
  }

  async withdrawVoucher(id: string) {
    const me = this.me();
    const s = store();
    const i = s.vouchers.findIndex((x) => x.id === id && x.authorId === me && !x.used);
    if (i < 0) throw new RepoError("denied", "Ese vale ya se usó o no es tuyo.");
    s.vouchers.splice(i, 1);
    this.touch();
  }

  async exportData() {
    const me = this.me();
    const s = store();
    return {
      exported_at: new Date().toISOString(),
      profile: { id: me, ...s.profiles[me] },
      notes_written: s.notes.filter((n) => n.authorId === me),
      notes_received: s.notes.filter((n) => n.recipientId === me && this.canSee(n, me)),
      favorites: [...s.favs].filter((k) => k.endsWith(me)).map((k) => k.split(":")[0]),
      vouchers: s.vouchers.filter((v) => v.authorId === me || v.recipientId === me),
      notification_preferences: s.prefs[me],
    };
  }
}
