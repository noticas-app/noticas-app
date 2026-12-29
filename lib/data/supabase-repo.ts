import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { after } from "next/server";
import { createSupabaseServerClient } from "../supabase/server";
import { isClosed, sealUnopened } from "../opening";
import { announcementFromRow, type AnnouncementRow } from "../announcement";
import { pendingFor } from "../commitments";
import { countsAsPending, UNREAD_SCAN_LIMIT } from "../pending";
import { PLAYLIST_PAGE, playlistFetchSize, playlistFromRows, playlistNewsFromJson, songResponsesFromJson, type PlaylistRow } from "../playlist";
import { notifyOnce, notifyUser } from "../push";
import { readActiveSpace } from "../space-cookies";
import { summarizeSpaces } from "../spaces";
import { ALREADY_SENT, EMPTY_NOTE, NOT_A_DRAFT, PartialSaveError, PAUSED_SPACE, RepoError, STALE_SPACE, type Repo } from "./repo";
import type {
  DedicationInput, Invitation, InvitationPreview, Memory, MemoryInput, NoteDetail, NoteEditInput, NoteInput, NoteSummary, Nudge, Plan, Preferences,
  Announcement, NoteReactionKind, PlaylistNews, PlaylistPage, ReactionKind, SealedNote, SongReactionKind, SongResponses, SongTarget, UploadFile, Viewer, Voucher, VoucherInput,
  CardExtra, Commitment, CommitmentEdit, CommitmentInput, PendingCommitments, ProfileCard, ProfileCardPatch, UnreadNotes,
} from "../types";

const SIGNED_URL_TTL = 60 * 10; // 10 minutos
const BUCKET = "noticas";
const NOTE_COLUMNS =
  "id, author_id, recipient_id, content, paper_color, paper_style, ink, stamp, opening_effect, signed, signature_path, note_kind, envelope_title, music_url, status, scheduled_at, delivered_at, created_at, updated_at, edited_at, author_archived_at, parent_note_id, note_attachments(id), note_reactions(reaction_type)";
/** Tope de la base (note_read_status) por llamada. */
const READ_STATUS_BATCH = 200;

type Row = Record<string, unknown>;

type Session = {
  id: string;
  me: { displayName: string; handwriting: boolean; timezone: string; signaturePath: string | null; shareReads: boolean };
  spaces: Viewer["spaces"];
  deletesAt: string | null;
  announcement: Announcement | null;
};

function ext(mime: UploadFile["mime"]) {
  return mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
}

function fail(error: { message: string; code?: string } | null, userMessage = "No pudimos completar eso. Inténtalo nuevamente."): never {
  // Nunca registramos contenido de las notas: solo el código del error.
  console.error("[noticas] supabase error", error?.code ?? "unknown");
  const friendly = error?.code === "P0001" ? error.message : userMessage;
  throw new RepoError(error?.message ?? "error", friendly);
}

/** Lo accesorio (avisos y contadores) falla en silencio: se registra el código y no se muestra nada. */
function quiet(what: string, error: unknown): null {
  console.error(`[noticas] ${what} error`, (error as { code?: string } | null)?.code ?? "unknown");
  return null;
}

export class SupabaseRepo implements Repo {
  readonly mode = "supabase" as const;
  private uidCache: Promise<string | null> | null = null;
  private sessionCache: Promise<Session | null> | null = null;
  private constructor(private sb: SupabaseClient) {}

  static async create() {
    return new SupabaseRepo(await createSupabaseServerClient());
  }

  private uid() {
    this.uidCache ??= this.sb.auth.getUser().then(({ data }) => data.user?.id ?? null);
    return this.uidCache;
  }

  async isAuthenticated() {
    return (await this.uid()) !== null;
  }

  private session() {
    this.sessionCache ??= (async () => {
      const id = await this.uid();
      if (!id) return null;
      const [members, spaces, profiles, pauses, hidden, deletions, accounts, notices] = await Promise.all([
        this.sb.from("space_members").select("space_id, user_id, joined_at").order("joined_at").order("space_id"),
        this.sb.from("spaces").select("id, paired_at"),
        this.sb.from("profiles").select("id, display_name, handwriting, timezone, signature_path, share_reads"),
        this.sb.from("space_pauses").select("space_id, user_id"),
        this.sb.from("space_hidden").select("space_id"),
        this.sb.from("space_deletions").select("space_id, requested_by, purge_after"),
        this.sb.from("account_deletions").select("user_id, purge_after"),
        // El aviso pendiente viaja con la sesión (sin otra vuelta). Es un extra: su fallo no rompe nada.
        this.sb.from("announcements").select("id, title, body, link_path, link_label, confirm_question, closing_title, closing_body")
          .eq("user_id", id).is("seen_at", null).order("created_at", { ascending: false }).limit(1)
          .then((r) => r, (e: unknown) => ({ data: null, error: e as { code?: string } })),
      ]);
      // Un fallo no puede confundirse con «no tienes espacio»: se mostraría la bienvenida.
      const error = members.error ?? spaces.error ?? profiles.error ?? pauses.error ?? hidden.error ?? deletions.error ?? accounts.error;
      if (error) fail(error);
      const me = profiles.data?.find((p) => p.id === id);
      if (!me) return null;
      const names = new Map((profiles.data ?? []).map((p) => [p.id as string, p.display_name as string]));
      const accountDeletions = new Map((accounts.data ?? []).map((a) => [a.user_id as string, a.purge_after as string]));
      if (notices.error) console.error("[noticas] announcement load error", notices.error.code ?? "unknown");
      return {
        id,
        announcement: announcementFromRow((notices.data as AnnouncementRow[] | null)?.[0]),
        me: { displayName: me.display_name, handwriting: me.handwriting, timezone: me.timezone, signaturePath: me.signature_path ?? null, shareReads: me.share_reads ?? true },
        deletesAt: accountDeletions.get(id) ?? null,
        spaces: summarizeSpaces(id, {
          members: (members.data ?? []).map((m) => ({ spaceId: m.space_id as string, userId: m.user_id as string })),
          paired: new Set((spaces.data ?? []).filter((s) => s.paired_at).map((s) => s.id as string)),
          names,
          pauses: (pauses.data ?? []).map((p) => ({ spaceId: p.space_id as string, userId: p.user_id as string })),
          hidden: new Set((hidden.data ?? []).map((h) => h.space_id as string)),
          deletions: new Map((deletions.data ?? []).map((d) => [d.space_id as string, { requestedBy: d.requested_by as string | null, purgeAfter: d.purge_after as string | null }])),
          accountDeletions,
        }),
      };
    })();
    return this.sessionCache;
  }

  async getAccount() {
    const session = await this.session();
    return session ? { id: session.id, deletesAt: session.deletesAt, hidden: session.spaces.filter((s) => s.hidden) } : null;
  }

  async getAnnouncement() {
    return (await this.session())?.announcement ?? null;
  }

  async markAnnouncementSeen(announcementId: string) {
    const id = await this.uid();
    if (!id) throw new RepoError("no viewer", "Tu sesión expiró. Vuelve a entrar.");
    // La RLS y el permiso por columna ya lo limitan a lo propio y a `seen_at`.
    const { error } = await this.sb.from("announcements").update({ seen_at: new Date().toISOString() })
      .eq("id", announcementId).eq("user_id", id).is("seen_at", null);
    if (error) fail(error);
    this.sessionCache = null;
  }

  async getViewer(): Promise<Viewer | null> {
    const session = await this.session();
    const visible = session?.spaces.filter((s) => !s.hidden) ?? [];
    if (!session || !visible.length) return null;
    // La cookie solo elige entre las membresías propias.
    const preferred = await readActiveSpace();
    const active = visible.find((s) => s.id === preferred) ?? visible[0];
    return {
      me: { id: session.id, ...session.me },
      partner: active.partner,
      spaceId: active.id,
      canInvite: active.canInvite,
      space: active,
      spaces: visible,
      hidden: session.spaces.filter((s) => s.hidden),
      accountDeletesAt: session.deletesAt,
    };
  }

  private async requireViewer() {
    const v = await this.getViewer();
    if (!v) throw new RepoError("no viewer", "Tu sesión expiró. Vuelve a entrar.");
    return v;
  }

  /** Para crear contenido: el espacio que se estaba viendo debe seguir activo. */
  private async requireSpace(spaceId: string) {
    const v = await this.requireViewer();
    if (v.spaceId !== spaceId) throw new RepoError("stale space", STALE_SPACE);
    return this.open(v);
  }

  /** La base lo impide de todos modos; esto da el motivo (un borrado en pausa no afecta filas). */
  private open(v: Viewer) {
    if (v.space.paused) throw new RepoError("paused", PAUSED_SPACE);
    return v;
  }

  private async manage(rpc: string, args?: Record<string, string>) {
    const { error } = await this.sb.rpc(rpc, args);
    if (error) fail(error);
    this.sessionCache = null;
  }

  async pauseSpace(spaceId: string) { await this.manage("pause_space", { p_space: spaceId }); }
  async resumeSpace(spaceId: string) { await this.manage("resume_space", { p_space: spaceId }); }
  async hideSpace(spaceId: string) { await this.manage("hide_space", { p_space: spaceId }); }
  async unhideSpace(spaceId: string) { await this.manage("unhide_space", { p_space: spaceId }); }
  async requestSpaceDeletion(spaceId: string) { await this.manage("request_space_deletion", { p_space: spaceId }); }
  async approveSpaceDeletion(spaceId: string) { await this.manage("approve_space_deletion", { p_space: spaceId }); }
  async cancelSpaceDeletion(spaceId: string) { await this.manage("cancel_space_deletion", { p_space: spaceId }); }
  async scheduleAccountDeletion() { await this.manage("schedule_account_deletion"); }
  async cancelAccountDeletion() { await this.manage("cancel_account_deletion"); }

  /** La RLS deja pasar noticas de cualquier espacio propio; aquí se exige el activo. */
  private async requireNoteHere(id: string) {
    const v = await this.requireViewer();
    const { data, error } = await this.sb.from("notes").select("id").eq("id", id).eq("space_id", v.spaceId).maybeSingle();
    if (error) fail(error);
    if (!data) throw new RepoError("not found", "Esa notica no está en este espacio o ya no existe.");
    return v;
  }

  async createSpace() {
    const { data, error } = await this.sb.rpc("create_space");
    if (error) fail(error, "No pudimos crear tu espacio. Inténtalo nuevamente.");
    this.sessionCache = null;
    return { spaceId: data as string };
  }

  async createInvitation(spaceId: string): Promise<Invitation> {
    const { data, error } = await this.sb.rpc("create_invitation", { p_space: spaceId });
    if (error) fail(error, "No pudimos crear la invitación. Inténtalo nuevamente.");
    const row = (data as { code: string; expires_at: string }[])[0];
    return { code: row.code, expiresAt: row.expires_at };
  }

  async previewInvitation(code: string): Promise<InvitationPreview> {
    const { data, error } = await this.sb.rpc("preview_invitation", { p_code: code });
    if (error) fail(error);
    const row = (data as { status: string; inviter_name: string | null; space_id: string | null }[])[0];
    if (row?.status === "ok") return { status: "ok", inviterName: row.inviter_name ?? "Alguien" };
    if (row?.status === "member" && row.space_id) return { status: "member", spaceId: row.space_id };
    return { status: "invalid" };
  }

  async acceptInvitation(code: string) {
    const { data, error } = await this.sb.rpc("accept_invitation", { p_code: code });
    if (error) fail(error, "No pudimos unirte a ese espacio. Inténtalo nuevamente.");
    this.sessionCache = null;
    return { spaceId: data as string };
  }

  async locateNote(id: string) {
    const v = await this.requireViewer();
    const { data } = await this.sb.from("notes").select("space_id").eq("id", id).neq("space_id", v.spaceId).maybeSingle();
    const space = v.spaces.find((s) => s.id === data?.space_id);
    return space ? { spaceId: space.id, partnerName: space.partner?.displayName ?? null } : null;
  }

  /**
   * Cuándo abrió la otra persona las noticas que escribió quien mira. Pasa por
   * note_read_status(): note_reads sigue siendo ilegible para el remitente y la
   * base decide si esa lectura se comparte. Si la llamada falla, la pantalla
   * sigue sin marcas de lectura (nunca se rompe por esto).
   */
  private async readStatus(rows: Row[], meId: string) {
    const seen = new Map<string, string>();
    const now = Date.now();
    const ids = rows
      .filter((r) => r.author_id === meId && r.status === "sent" && r.delivered_at && new Date(r.delivered_at as string).getTime() <= now)
      .map((r) => r.id as string);
    for (let i = 0; i < ids.length; i += READ_STATUS_BATCH) {
      const { data, error } = await this.sb.rpc("note_read_status", { p_notes: ids.slice(i, i + READ_STATUS_BATCH) });
      if (error) {
        console.error("[noticas] read status error", error.code ?? "unknown");
        break;
      }
      for (const r of (data ?? []) as { note_id: string; read_at: string }[]) seen.set(r.note_id, r.read_at);
    }
    return seen;
  }

  private async decorate(rows: Row[], meId: string): Promise<NoteSummary[]> {
    const ids = rows.map((r) => r.id as string);
    if (!ids.length) return [];
    const [{ data: reads, error: readsError }, { data: favs }] = await Promise.all([
      this.sb.from("note_reads").select("note_id").in("note_id", ids),
      this.sb.from("favorites").select("note_id").in("note_id", ids),
    ]);
    // Sin saber qué está leído, todo lo recibido parecería sin abrir: mejor decirlo.
    if (readsError) fail(readsError, "No pudimos cargar tus noticas. Inténtalo nuevamente.");
    const readSet = new Set((reads ?? []).map((r) => r.note_id));
    const favSet = new Set((favs ?? []).map((r) => r.note_id));
    const seenAt = await this.readStatus(rows, meId);
    return rows.map((r) => sealUnopened<NoteSummary>({
      id: r.id as string,
      authorId: r.author_id as string,
      recipientId: r.recipient_id as string,
      content: r.content as string,
      paperColor: r.paper_color as NoteSummary["paperColor"],
      paperStyle: r.paper_style as NoteSummary["paperStyle"],
      ink: (r.ink as NoteSummary["ink"]) ?? "grafito",
      stamp: (r.stamp as NoteSummary["stamp"]) ?? "ninguna",
      openingEffect: (r.opening_effect as NoteSummary["openingEffect"]) ?? "ninguno",
      signed: r.signed !== false,
      signaturePath: (r.signature_path as string) ?? null,
      kind: r.note_kind as NoteSummary["kind"],
      envelopeTitle: (r.envelope_title as string) ?? null,
      musicUrl: (r.music_url as string) ?? null,
      status: r.status as NoteSummary["status"],
      scheduledAt: (r.scheduled_at as string) ?? null,
      deliveredAt: (r.delivered_at as string) ?? null,
      createdAt: r.created_at as string,
      updatedAt: r.updated_at as string,
      archived: Boolean(r.author_archived_at),
      parentNoteId: (r.parent_note_id as string) ?? null,
      isRead: r.author_id === meId || readSet.has(r.id),
      editedAt: (r.edited_at as string) ?? null,
      readAt: seenAt.get(r.id as string) ?? null,
      isFavorite: favSet.has(r.id),
      reaction: ((r.note_reactions as { reaction_type: ReactionKind }[] | null)?.[0]?.reaction_type) ?? null,
      hasAttachments: ((r.note_attachments as unknown[] | null)?.length ?? 0) > 0,
    }, meId));
  }

  async listReceived({ limit = 60 } = {}) {
    const v = await this.requireViewer();
    const { data, error } = await this.sb.from("notes").select(NOTE_COLUMNS)
      .eq("space_id", v.spaceId).eq("recipient_id", v.me.id).eq("status", "sent").lte("delivered_at", new Date().toISOString())
      .order("delivered_at", { ascending: false }).limit(limit);
    if (error) fail(error);
    return this.decorate(data ?? [], v.me.id);
  }

  async listSent({ archived = false, limit = 60 } = {}) {
    const v = await this.requireViewer();
    let q = this.sb.from("notes").select(NOTE_COLUMNS).eq("space_id", v.spaceId).eq("author_id", v.me.id).eq("status", "sent");
    q = archived ? q.not("author_archived_at", "is", null) : q.is("author_archived_at", null);
    const { data, error } = await q.order("created_at", { ascending: false }).limit(limit);
    if (error) fail(error);
    return this.decorate(data ?? [], v.me.id);
  }

  async listDrafts() {
    const v = await this.requireViewer();
    const { data, error } = await this.sb.from("notes").select(NOTE_COLUMNS)
      .eq("space_id", v.spaceId).eq("author_id", v.me.id).eq("status", "draft").order("updated_at", { ascending: false });
    if (error) fail(error);
    return this.decorate(data ?? [], v.me.id);
  }

  async listSealed(): Promise<SealedNote[]> {
    const v = await this.requireViewer();
    const { data, error } = await this.sb.rpc("sealed_notes", { p_space: v.spaceId });
    if (error) fail(error);
    return (data ?? []).map((r: Row) => ({
      id: r.id as string, authorId: r.author_id as string, kind: r.note_kind as SealedNote["kind"],
      paperColor: r.paper_color as SealedNote["paperColor"], deliveredAt: r.delivered_at as string,
    }));
  }

  async unreadNotes(): Promise<UnreadNotes | null> {
    try {
      const v = await this.requireViewer();
      // Una sola vuelta, solo ids. La lectura viaja incrustada (la RLS deja ver las propias).
      const { data, error } = await this.sb.from("notes").select("id, note_kind, scheduled_at, note_reads(user_id)")
        .eq("space_id", v.spaceId).eq("recipient_id", v.me.id).eq("status", "sent").lte("delivered_at", new Date().toISOString())
        .order("delivered_at", { ascending: false }).limit(UNREAD_SCAN_LIMIT);
      if (error || !data) return quiet("unread notes", error);
      const unread = data.filter((n) => countsAsPending(n.note_kind as string, n.scheduled_at as string | null) && !((n.note_reads ?? []) as { user_id: string }[]).some((r) => r.user_id === v.me.id));
      return { count: unread.length, latestId: (unread[0]?.id as string) ?? null };
    } catch (e) {
      return quiet("unread notes", e);
    }
  }

  async listFavorites() {
    const v = await this.requireViewer();
    const { data: favs, error } = await this.sb.from("favorites").select("note_id, created_at").order("created_at", { ascending: false });
    if (error) fail(error);
    const ids = (favs ?? []).map((f) => f.note_id as string);
    if (!ids.length) return [];
    const { data } = await this.sb.from("notes").select(NOTE_COLUMNS).eq("space_id", v.spaceId).in("id", ids);
    const order = new Map(ids.map((id, i) => [id, i]));
    const rows = (data ?? []).sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
    return this.decorate(rows, v.me.id);
  }

  async withImagePreviews(notes: NoteSummary[]): Promise<NoteSummary[]> {
    try {
      const v = await this.requireViewer();
      const wanted = notes.filter((n) => !n.content && n.hasAttachments && !isClosed(n, v.me.id)).map((n) => n.id);
      if (!wanted.length) return notes;
      const urls = await this.signFirstImages(wanted);
      return notes.map((n) => (urls.has(n.id) ? { ...n, previewUrl: urls.get(n.id) } : n));
    } catch (e) {
      quiet("note previews", e);
      return notes;
    }
  }

  /** Note id → signed address of its first image, in one query and one signing call. Failures leave it empty. */
  private async signFirstImages(noteIds: string[]) {
    const urls = new Map<string, string>();
    const { data, error } = await this.sb.from("note_attachments").select("note_id, storage_path").in("note_id", noteIds).order("created_at");
    if (error || !data?.length) {
      if (error) quiet("note previews", error);
      return urls;
    }
    const first = new Map<string, string>();
    for (const a of data) if (!first.has(a.note_id as string)) first.set(a.note_id as string, a.storage_path as string);
    const signed = await this.sb.storage.from(BUCKET).createSignedUrls([...first.values()], SIGNED_URL_TTL);
    if (signed.error) quiet("note previews", signed.error);
    const byPath = new Map((signed.data ?? []).map((s) => [s.path, s.signedUrl]));
    for (const [noteId, path] of first) {
      const url = byPath.get(path);
      if (url) urls.set(noteId, url);
    }
    return urls;
  }

  async getNote(id: string): Promise<NoteDetail | null> {
    const v = await this.requireViewer();
    const { data, error } = await this.sb.from("notes").select(NOTE_COLUMNS).eq("id", id).eq("space_id", v.spaceId).maybeSingle();
    if (error) fail(error);
    if (!data) return null;
    const [summary] = await this.decorate([data], v.me.id);
    // Cerrada: ni siquiera se firman las direcciones de sus imágenes.
    const { data: atts } = isClosed(summary, v.me.id)
      ? { data: [] }
      : await this.sb.from("note_attachments").select("id, storage_path, attachment_type").eq("note_id", id).order("created_at");
    let attachments: NoteDetail["attachments"] = [];
    if (atts?.length) {
      const { data: signed } = await this.sb.storage.from(BUCKET).createSignedUrls(atts.map((a) => a.storage_path), SIGNED_URL_TTL);
      attachments = atts.flatMap((a, i) => (signed?.[i]?.signedUrl ? [{ id: a.id, type: a.attachment_type, url: signed[i].signedUrl }] : []));
    }
    let parent: NoteDetail["parent"] = null;
    if (summary.parentNoteId) {
      const { data: p } = await this.sb.from("notes").select("id, content, recipient_id").eq("id", summary.parentNoteId).eq("space_id", v.spaceId).maybeSingle();
      if (p) {
        // La notica a la que responde puede ser una que quien mira aún no abre.
        let closed = false;
        if (p.recipient_id === v.me.id) {
          const { data: read, error: readError } = await this.sb.from("note_reads").select("note_id").eq("note_id", p.id).eq("user_id", v.me.id).maybeSingle();
          if (readError) fail(readError, "No pudimos cargar tus noticas. Inténtalo nuevamente.");
          closed = !read;
        }
        const imageOnly = !closed && !p.content;
        const imageUrl = imageOnly ? (await this.signFirstImages([p.id as string]).catch(() => null))?.get(p.id as string) ?? null : null;
        parent = { id: p.id, excerpt: closed ? "" : (p.content as string).slice(0, 140), imageOnly, imageUrl };
      }
    }
    return { ...summary, attachments, parent };
  }

  async saveNote(input: NoteInput, files: UploadFile[]) {
    const v = await this.requireSpace(input.spaceId);
    if (!v.partner) throw new RepoError("no partner", "Todavía no hay nadie más en tu rinconcito.");
    const base = {
      content: input.content,
      paper_color: input.paperColor,
      paper_style: input.paperStyle,
      ink: input.ink,
      stamp: input.stamp,
      opening_effect: input.openingEffect,
      signed: input.signed,
      note_kind: input.kind,
      envelope_title: input.kind === "abre_cuando" ? input.envelopeTitle : null,
      music_url: input.musicUrl,
      scheduled_at: input.scheduledAt,
      parent_note_id: input.parentNoteId,
    };
    if (input.send && !input.content && !files.length) {
      // Only a note that already has an image can be sent without words.
      const stored = input.id ? await this.sb.from("note_attachments").select("id").eq("note_id", input.id).limit(1) : null;
      if (stored?.error) fail(stored.error);
      if (!stored?.data?.length) throw new RepoError("empty note", EMPTY_NOTE);
    }
    // A note that was already sent cannot lose its text before the new image is in.
    const textAfterImages = Boolean(input.id) && !input.content && files.length > 0;
    // Con adjuntos, primero se guarda como borrador para poder subirlos
    // (la política de storage exige que la nota ya exista y sea propia).
    const firstStatus = input.send && !files.length ? "sent" : "draft";
    let id = input.id;
    // Volver a guardar una notica que ya llegó no es una entrega nueva.
    let alreadyDelivered = false;
    if (id) {
      const before = await this.sb.from("notes").select("status, delivered_at").eq("id", id).eq("space_id", v.spaceId).maybeSingle();
      if (before.error) fail(before.error);
      // Also when the answer to a send was lost and the composer still thinks it has a draft.
      if (!input.send && before.data?.status === "sent") throw new RepoError("already sent", ALREADY_SENT);
      alreadyDelivered = before.data?.status === "sent" && new Date(before.data.delivered_at as string) <= new Date();
      const patch: Partial<typeof base> = { ...base };
      if (textAfterImages) delete patch.content;
      let update = this.sb.from("notes").update({ ...patch, ...(firstStatus === "sent" ? { status: "sent" } : {}) })
        .eq("id", id).eq("space_id", v.spaceId);
      // In the same statement, so a send from elsewhere in between is not overwritten.
      if (!input.send) update = update.eq("status", "draft");
      const { data, error } = await update.select("id").maybeSingle();
      if (error) fail(error);
      if (!data) throw new RepoError("not found", "Esa notica no es tuya o ya no existe.");
    } else {
      const { data, error } = await this.sb.from("notes")
        .insert({ ...base, space_id: v.spaceId, author_id: v.me.id, recipient_id: v.partner.id, status: firstStatus })
        .select("id").single();
      if (error) fail(error, "No pudimos guardar tu notica. Tu mensaje sigue aquí, inténtalo nuevamente.");
      id = data.id as string;
    }

    // From here the note exists: a failure says which one and what it already holds.
    const imageIds: string[] = [];
    // An insert without an answer may have gone through.
    let unconfirmed = false;
    let deliveredAt: string | null = null;
    try {
      for (const f of files) {
        const path = `notes/${v.spaceId}/${id}/${crypto.randomUUID()}.${ext(f.mime)}`;
        const up = await this.sb.storage.from(BUCKET).upload(path, f.bytes, { contentType: f.mime, upsert: false });
        if (up.error) fail({ message: up.error.message }, "No pudimos subir la imagen. Inténtalo con otra más liviana.");
        const { data, error } = await this.sb.from("note_attachments").insert({ note_id: id, storage_path: path, attachment_type: f.kind }).select("id").single();
        if (error) {
          // Only a refusal (it has a code) proves the file is not stored with the note.
          if (error.code) await this.sb.storage.from(BUCKET).remove([path]);
          else unconfirmed = true;
          fail(error);
        }
        imageIds.push(data!.id as string);
      }
      if (textAfterImages) {
        let update = this.sb.from("notes").update({ content: input.content }).eq("id", id);
        if (!input.send) update = update.eq("status", "draft");
        const { error } = await update;
        if (error) fail(error);
      }
      if (input.send) {
        if (firstStatus === "draft") {
          const { error } = await this.sb.from("notes").update({ status: "sent" }).eq("id", id);
          if (error) fail(error);
        }
        const { data } = await this.sb.from("notes").select("delivered_at").eq("id", id).single();
        deliveredAt = (data?.delivered_at as string) ?? null;
      }
    } catch (e) {
      // A new note that was only an image and got none leaves no empty draft behind.
      if (!input.id && !input.content && !imageIds.length && !unconfirmed) {
        const { error } = await this.sb.from("notes").delete().eq("id", id);
        if (!error) throw e;
      }
      throw new PartialSaveError(e, id!, imageIds);
    }

    if (!alreadyDelivered && deliveredAt && new Date(deliveredAt) <= new Date()) {
      const partnerId = v.partner.id;
      after(() => notifyOnce("notified_at", partnerId, "new_notes", { spaceId: v.spaceId, noteId: id! }));
    }
    return { id: id!, deliveredAt, imageIds };
  }

  async removeDraftImage(noteId: string, imageId: string) {
    const v = this.open(await this.requireNoteHere(noteId));
    const note = await this.sb.from("notes").select("author_id, status").eq("id", noteId).eq("space_id", v.spaceId).maybeSingle();
    if (note.error) fail(note.error);
    if (note.data?.author_id !== v.me.id || note.data.status !== "draft") throw new RepoError("not a draft", NOT_A_DRAFT);
    const found = await this.sb.from("note_attachments").select("id, storage_path").eq("id", imageId).eq("note_id", noteId).maybeSingle();
    if (found.error) fail(found.error);
    // Already gone: nothing left to do.
    if (found.data) await this.removeAttachment(noteId, found.data as { id: string; storage_path: string });
  }

  /**
   * The row goes first, so the database rule can refuse before any file is lost.
   * A file left behind by a failed cleanup is referenced by nothing.
   */
  private async removeAttachment(noteId: string, attachment: { id: string; storage_path: string }) {
    const { error } = await this.sb.from("note_attachments").delete().eq("id", attachment.id).eq("note_id", noteId);
    if (error) fail(error, "No pudimos quitar la imagen. Inténtalo nuevamente.");
    await this.sb.storage.from(BUCKET).remove([attachment.storage_path]);
  }

  async editNote(input: NoteEditInput) {
    const v = await this.requireSpace(input.spaceId);
    // Solo el texto y el enlace, y solo de una notica propia que ya llegó:
    // lo demás de una notica entregada no cambia. La base lo exige también y
    // es quien pone `edited_at`. Sin `musicUrl` el enlace no se toca (ni se reenvía).
    const patch = input.musicUrl === undefined ? { content: input.content } : { content: input.content, music_url: input.musicUrl };
    const { data, error } = await this.sb.from("notes").update(patch)
      .eq("id", input.id).eq("space_id", v.spaceId).eq("author_id", v.me.id).eq("status", "sent")
      .lte("delivered_at", new Date().toISOString()).select("edited_at").maybeSingle();
    if (error) fail(error, "No pudimos guardar los cambios. Tu texto sigue aquí, inténtalo nuevamente.");
    if (!data) throw new RepoError("not found", "Esa notica no es tuya, todavía no llega o ya no existe.");
    return { editedAt: (data.edited_at as string) ?? null };
  }

  async deleteNote(id: string) {
    this.open(await this.requireNoteHere(id));
    const { data: atts, error: attsError } = await this.sb.from("note_attachments").select("storage_path").eq("note_id", id);
    if (attsError) fail(attsError);
    // Los archivos van primero: storage solo permite borrarlos mientras la nota existe.
    if (atts?.length) await this.removeFiles(atts.map((a) => a.storage_path));
    const { error, count } = await this.sb.from("notes").delete({ count: "exact" }).eq("id", id);
    if (error) fail(error);
    if (!count) throw new RepoError("not found", "Esa notica no es tuya o ya no existe.");
  }

  private async removeFiles(paths: string[]) {
    const { error } = await this.sb.storage.from(BUCKET).remove(paths);
    if (error) fail({ message: error.message }, "No pudimos borrar la imagen. Inténtalo nuevamente.");
  }

  async setArchived(id: string, archived: boolean) {
    const v = this.open(await this.requireViewer());
    const { data, error } = await this.sb.from("notes").update({ author_archived_at: archived ? new Date().toISOString() : null })
      .eq("id", id).eq("space_id", v.spaceId).select("id");
    if (error) fail(error);
    if (!data?.length) throw new RepoError("not found", "Esa notica no es tuya o ya no existe.");
  }

  async markRead(id: string) {
    const v = await this.requireNoteHere(id);
    const { error } = await this.sb.from("note_reads").upsert({ note_id: id, user_id: v.me.id }, { onConflict: "note_id,user_id", ignoreDuplicates: true });
    // Sin lectura guardada la notica sigue cerrada: hay que decirlo.
    if (error) fail(error, "No pudimos abrirla. Inténtalo nuevamente.");
  }

  async setReaction(id: string, reaction: NoteReactionKind | null) {
    const v = this.open(await this.requireNoteHere(id));
    if (!reaction) {
      const { error } = await this.sb.from("note_reactions").delete().eq("note_id", id).eq("user_id", v.me.id);
      if (error) fail(error);
      return;
    }
    // Sin upsert de fusión: reescribiría note_id y user_id, y solo reaction_type es editable.
    const { error: insertError } = await this.sb.from("note_reactions")
      .upsert({ note_id: id, user_id: v.me.id, reaction_type: reaction }, { onConflict: "note_id,user_id", ignoreDuplicates: true });
    if (insertError) fail(insertError);
    const { error } = await this.sb.from("note_reactions").update({ reaction_type: reaction }).eq("note_id", id).eq("user_id", v.me.id);
    if (error) fail(error);
    const partnerId = v.partner?.id;
    if (partnerId) after(() => notifyOnce("reaction_notified_at", partnerId, "reactions", { spaceId: v.spaceId, noteId: id }));
  }

  async setFavorite(id: string, favorite: boolean) {
    const v = await this.requireNoteHere(id);
    const { error } = favorite
      ? await this.sb.from("favorites").upsert({ note_id: id, user_id: v.me.id }, { onConflict: "note_id,user_id", ignoreDuplicates: true })
      : await this.sb.from("favorites").delete().eq("note_id", id).eq("user_id", v.me.id);
    if (error) fail(error);
  }

  async latestNudge(): Promise<Nudge | null> {
    const v = await this.requireViewer();
    const since = new Date(Date.now() - 12 * 3600e3).toISOString();
    const { data } = await this.sb.from("nudges").select("from_user, created_at").eq("space_id", v.spaceId).eq("to_user", v.me.id)
      .gte("created_at", since).order("created_at", { ascending: false }).limit(1).maybeSingle();
    return data ? { fromId: data.from_user, at: data.created_at } : null;
  }

  async countNudges(since?: string): Promise<number | null> {
    try {
      const v = await this.requireViewer();
      if (!v.partner) return null;
      // Solo la cuenta: no baja ninguna fila.
      let query = this.sb.from("nudges").select("id", { count: "exact", head: true })
        .eq("space_id", v.spaceId).eq("to_user", v.me.id).eq("from_user", v.partner.id);
      if (since) query = query.gte("created_at", since);
      const { count, error } = await query;
      if (error || count === null) return quiet("nudge count", error);
      return count;
    } catch (e) {
      return quiet("nudge count", e);
    }
  }

  async sendNudge(spaceId: string) {
    const v = await this.requireSpace(spaceId);
    if (!v.partner) return;
    const { error } = await this.sb.from("nudges").insert({ space_id: v.spaceId, from_user: v.me.id, to_user: v.partner.id });
    if (error) fail(error);
    const partnerId = v.partner.id;
    after(() => notifyUser(partnerId, "thinking_of_you", { spaceId: v.spaceId }));
  }

  async listMemories(): Promise<Memory[]> {
    const v = await this.requireViewer();
    const { data, error } = await this.sb.from("memories")
      .select("id, created_by, note_id, title, description, anecdote, memory_date, song_url, photo_path, created_at")
      .eq("space_id", v.spaceId)
      .order("memory_date", { ascending: false, nullsFirst: false }).order("created_at", { ascending: false });
    if (error) fail(error);
    const paths = (data ?? []).map((m) => m.photo_path).filter(Boolean) as string[];
    const signed = paths.length ? (await this.sb.storage.from(BUCKET).createSignedUrls(paths, SIGNED_URL_TTL)).data ?? [] : [];
    const urlByPath = new Map(signed.map((s) => [s.path, s.signedUrl]));
    return (data ?? []).map((m) => ({
      id: m.id, createdBy: m.created_by, noteId: m.note_id, title: m.title, description: m.description,
      anecdote: m.anecdote, memoryDate: m.memory_date, songUrl: m.song_url,
      photoUrl: m.photo_path ? urlByPath.get(m.photo_path) ?? null : null, createdAt: m.created_at,
    }));
  }

  async createMemory(input: MemoryInput) {
    const v = await this.requireSpace(input.spaceId);
    let photoPath: string | null = null;
    if (input.photo) {
      photoPath = `memories/${v.spaceId}/${crypto.randomUUID()}.${ext(input.photo.mime)}`;
      const up = await this.sb.storage.from(BUCKET).upload(photoPath, input.photo.bytes, { contentType: input.photo.mime });
      if (up.error) fail({ message: up.error.message }, "No pudimos subir la foto.");
    }
    const { data, error } = await this.sb.from("memories").insert({
      space_id: v.spaceId, created_by: v.me.id, note_id: input.noteId, title: input.title,
      description: input.description, anecdote: input.anecdote, memory_date: input.memoryDate,
      song_url: input.songUrl, photo_path: photoPath,
    }).select("id").single();
    if (error) {
      // Sin recuerdo la foto no sirve y cuenta para el tope de imágenes.
      if (photoPath) await this.sb.storage.from(BUCKET).remove([photoPath]);
      fail(error);
    }
    return { id: data.id as string };
  }

  async deleteMemory(id: string) {
    const v = this.open(await this.requireViewer());
    const missing = "Ese recuerdo no es tuyo o ya no existe.";
    const { data, error: readError } = await this.sb.from("memories").select("photo_path")
      .eq("id", id).eq("space_id", v.spaceId).eq("created_by", v.me.id).maybeSingle();
    if (readError) fail(readError);
    if (!data) throw new RepoError("not found", missing);
    // La foto va primero: storage solo permite borrarla mientras el recuerdo existe.
    if (data.photo_path) await this.removeFiles([data.photo_path]);
    const removed = await this.sb.from("memories").delete().eq("id", id).eq("space_id", v.spaceId).select("id");
    if (removed.error) fail(removed.error);
    if (!removed.data?.length) throw new RepoError("not found", missing);
  }

  async listPlans(): Promise<Plan[]> {
    const v = await this.requireViewer();
    const { data, error } = await this.sb.from("plans").select("id, created_by, description, status, created_at").eq("space_id", v.spaceId).order("created_at", { ascending: false });
    if (error) fail(error);
    return (data ?? []).map((p) => ({ id: p.id, createdBy: p.created_by, description: p.description, done: p.status === "hecho", createdAt: p.created_at }));
  }

  async addPlan(spaceId: string, description: string) {
    const v = await this.requireSpace(spaceId);
    const { error } = await this.sb.from("plans").insert({ space_id: v.spaceId, created_by: v.me.id, description });
    if (error) fail(error);
  }

  async setPlanDone(id: string, done: boolean) {
    const v = this.open(await this.requireViewer());
    const { data, error } = await this.sb.from("plans").update({ status: done ? "hecho" : "pendiente", done_at: done ? new Date().toISOString() : null })
      .eq("id", id).eq("space_id", v.spaceId).select("id");
    if (error) fail(error);
    if (!data?.length) throw new RepoError("not found", "Ese plan ya no existe.");
  }

  async deletePlan(id: string) {
    const v = this.open(await this.requireViewer());
    const { data, error } = await this.sb.from("plans").delete().eq("id", id).eq("space_id", v.spaceId).select("id");
    if (error) fail(error);
    if (!data?.length) throw new RepoError("not found", "Ese plan no es tuyo o ya no existe.");
  }

  async getPreferences(): Promise<Preferences> {
    const { data } = await this.sb.from("notification_preferences").select("*").maybeSingle();
    return {
      newNotes: data?.new_notes ?? true, reactions: data?.reactions ?? true,
      surprises: data?.surprises ?? true, thinkingOfYou: data?.thinking_of_you ?? false,
    };
  }

  async updatePreferences(p: Preferences) {
    const v = await this.requireViewer();
    const { error } = await this.sb.from("notification_preferences").upsert({
      user_id: v.me.id, new_notes: p.newNotes, reactions: p.reactions, surprises: p.surprises,
      thinking_of_you: p.thinkingOfYou, updated_at: new Date().toISOString(),
    });
    if (error) fail(error);
  }

  async updateProfile(p: { displayName: string; handwriting: boolean }) {
    const v = await this.requireViewer();
    const { error } = await this.sb.from("profiles").update({ display_name: p.displayName, handwriting: p.handwriting }).eq("id", v.me.id);
    if (error) fail(error);
  }

  async setShareReads(share: boolean) {
    const v = await this.requireViewer();
    const { error } = await this.sb.from("profiles").update({ share_reads: share }).eq("id", v.me.id);
    if (error) fail(error);
    this.sessionCache = null;
  }

  async setSignature(path: string | null) {
    const v = await this.requireViewer();
    const { error } = await this.sb.from("profiles").update({ signature_path: path }).eq("id", v.me.id);
    if (error) fail(error, "No pudimos guardar tu firma. Inténtalo nuevamente.");
  }

  async listVouchers(): Promise<Voucher[]> {
    const v = await this.requireViewer();
    const { data, error } = await this.sb.from("vouchers")
      .select("id, author_id, recipient_id, title, detail, paper_color, stamp, status, used_at, created_at")
      .eq("space_id", v.spaceId)
      .order("created_at", { ascending: false });
    if (error) fail(error);
    return (data ?? []).map((r) => ({
      id: r.id, authorId: r.author_id, recipientId: r.recipient_id, title: r.title, detail: r.detail ?? null,
      paperColor: r.paper_color, stamp: r.stamp, used: r.status === "usado", usedAt: r.used_at ?? null, createdAt: r.created_at,
    }));
  }

  async giveVoucher(spaceId: string, input: VoucherInput) {
    const v = await this.requireSpace(spaceId);
    if (!v.partner) throw new RepoError("no partner", "Todavía no hay nadie más en tu rinconcito.");
    const { error } = await this.sb.from("vouchers").insert({
      space_id: v.spaceId, author_id: v.me.id, recipient_id: v.partner.id,
      title: input.title, detail: input.detail, paper_color: input.paperColor, stamp: input.stamp,
    });
    if (error) fail(error, "No pudimos guardar el vale. Inténtalo nuevamente.");
    const partnerId = v.partner.id;
    after(() => notifyUser(partnerId, "voucher", { spaceId: v.spaceId }));
  }

  async useVoucher(id: string) {
    const v = this.open(await this.requireViewer());
    const { data, error } = await this.sb.from("vouchers").update({ status: "usado" }).eq("id", id).eq("space_id", v.spaceId).select("author_id").maybeSingle();
    if (error) fail(error);
    if (!data) throw new RepoError("not found", "Ese vale no es tuyo para usar.");
    const partnerId = v.partner?.id;
    if (partnerId) after(() => notifyUser(partnerId, "voucher_used", { spaceId: v.spaceId }));
  }

  async withdrawVoucher(id: string) {
    const v = this.open(await this.requireViewer());
    const { data, error } = await this.sb.from("vouchers").delete().eq("id", id).eq("space_id", v.spaceId).select("id").maybeSingle();
    if (error) fail(error);
    if (!data) throw new RepoError("not found", "Ese vale ya se usó o no es tuyo.");
  }

  // ------------------------------------------------------- Nuestra playlist

  async listPlaylist(limit = PLAYLIST_PAGE): Promise<PlaylistPage> {
    const v = await this.requireViewer();
    // Una sola consulta: la base junta dedicatorias y canciones de noticas y aplica
    // lo que no se puede ver todavía (space_playlist, con la RLS de quien llama).
    const { data, error } = await this.sb.rpc("space_playlist", { p_space: v.spaceId, p_limit: playlistFetchSize(limit) });
    if (error) fail(error, "No pudimos cargar la playlist. Inténtalo nuevamente.");
    return playlistFromRows(data as PlaylistRow[] | null, limit);
  }

  async createDedication(input: DedicationInput) {
    const v = await this.requireSpace(input.spaceId);
    if (!v.partner) throw new RepoError("no partner", "Todavía no hay nadie más en tu rinconcito.");
    const { data, error } = await this.sb.from("dedications")
      .insert({ space_id: v.spaceId, author_id: v.me.id, music_url: input.musicUrl, message: input.message })
      .select("id").single();
    if (error) fail(error, "No pudimos guardar la canción. Inténtalo nuevamente.");
    return { id: data.id as string };
  }

  async deleteDedication(id: string) {
    const v = this.open(await this.requireViewer());
    const { data, error } = await this.sb.from("dedications").delete()
      .eq("id", id).eq("space_id", v.spaceId).eq("author_id", v.me.id).select("id");
    if (error) fail(error);
    if (!data?.length) throw new RepoError("not found", "Esa canción no es tuya o ya no existe.");
  }

  // Reactions, comments, listens and news. The tables are read-only for clients:
  // every write goes through database functions, which decide who can see the
  // song and enforce the pause. These reads are optional: if they fail, the
  // playlist and navigation keep working.

  async songResponses(songIds: string[]): Promise<SongResponses | null> {
    if (!songIds.length) return { feedback: [], heard: [] };
    try {
      const v = await this.requireViewer();
      const { data, error } = await this.sb.rpc("song_responses", { p_space: v.spaceId, p_songs: songIds });
      return error ? quiet("song responses", error) : songResponsesFromJson(data);
    } catch (e) {
      return quiet("song responses", e);
    }
  }

  async setSongReaction(song: SongTarget, reaction: SongReactionKind | null) {
    const v = await this.requireSpace(song.spaceId);
    const { error } = await this.sb.rpc("set_song_reaction", { p_space: v.spaceId, p_source: song.source, p_song: song.id, p_reaction: reaction });
    if (error) fail(error, "No pudimos guardar tu reacción. Inténtalo nuevamente.");
  }

  async setSongComment(song: SongTarget, comment: string | null) {
    const v = await this.requireSpace(song.spaceId);
    const { error } = await this.sb.rpc("set_song_comment", { p_space: v.spaceId, p_source: song.source, p_song: song.id, p_comment: comment });
    if (error) fail(error, "No pudimos guardar tu comentario. Lo que escribiste sigue aquí, inténtalo nuevamente.");
  }

  async markSongHeard(song: SongTarget) {
    try {
      const v = await this.requireViewer();
      if (v.spaceId !== song.spaceId || v.space.paused) return;
      const { error } = await this.sb.rpc("mark_song_heard", { p_space: v.spaceId, p_source: song.source, p_song: song.id });
      if (error) quiet("song listen", error);
    } catch (e) {
      quiet("song listen", e);
    }
  }

  async playlistNews(): Promise<PlaylistNews | null> {
    try {
      const v = await this.requireViewer();
      const { data, error } = await this.sb.rpc("playlist_news", { p_space: v.spaceId });
      return error ? quiet("playlist news", error) : playlistNewsFromJson(data);
    } catch (e) {
      return quiet("playlist news", e);
    }
  }

  async markPlaylistSeen(spaceId: string, until: string) {
    const v = await this.requireViewer();
    if (v.spaceId !== spaceId) throw new RepoError("stale space", STALE_SPACE);
    const { error } = await this.sb.rpc("mark_playlist_seen", { p_space: v.spaceId, p_until: until });
    if (error) fail(error);
  }

  // ------------------------------------------------------------ Compromisos
  // La tabla es de solo lectura para el cliente: todo se escribe con las
  // funciones de la base, que mandan sobre pareja, pausa, turno y versión.

  async listCommitments(): Promise<Commitment[]> {
    const v = await this.requireViewer();
    const { data, error } = await this.sb.from("commitments")
      .select("id, proposed_by, signed_by, title, detail, change_request, revision, request_revision, signed_at, proposer_name, signer_name, created_at")
      .eq("space_id", v.spaceId).order("created_at", { ascending: false });
    if (error) fail(error, "No pudimos cargar los compromisos. Inténtalo nuevamente.");
    return (data ?? []).map((c) => ({
      id: c.id, proposedBy: c.proposed_by, signedBy: c.signed_by, title: c.title, detail: c.detail,
      changeRequest: c.change_request, revision: c.revision, requestRevision: c.request_revision, signedAt: c.signed_at,
      proposerName: c.proposer_name, signerName: c.signer_name, createdAt: c.created_at,
    }));
  }

  async pendingCommitments(): Promise<PendingCommitments | null> {
    try {
      const v = await this.requireViewer();
      const { data, error } = await this.sb.from("commitments").select("proposed_by, change_request")
        .eq("space_id", v.spaceId).is("signed_at", null);
      // Es un aviso: su fallo no puede tumbar la página.
      if (error) return quiet("commitments notice", error);
      return pendingFor((data ?? []).map((c) => ({ proposedBy: c.proposed_by, changeRequest: c.change_request, signedAt: null })), v.me.id);
    } catch (e) {
      return quiet("commitments notice", e);
    }
  }

  /** La base deja actuar sobre cualquier espacio propio; aquí se exige el activo. */
  private async requireCommitmentHere(id: string) {
    const v = this.open(await this.requireViewer());
    const { data, error } = await this.sb.from("commitments").select("id").eq("id", id).eq("space_id", v.spaceId).maybeSingle();
    if (error) fail(error);
    if (!data) throw new RepoError("not found", "Ese compromiso ya no existe.");
  }

  async proposeCommitment(input: CommitmentInput) {
    const v = await this.requireSpace(input.spaceId);
    const { data, error } = await this.sb.rpc("propose_commitment", { p_space: v.spaceId, p_title: input.title, p_detail: input.detail });
    if (error) fail(error, "No pudimos guardar el compromiso. Inténtalo nuevamente.");
    return { id: data as string };
  }

  async editCommitment(input: CommitmentEdit) {
    await this.requireCommitmentHere(input.id);
    const { error } = await this.sb.rpc("edit_commitment", {
      p_id: input.id, p_revision: input.revision, p_request_revision: input.requestRevision, p_title: input.title, p_detail: input.detail,
    });
    if (error) fail(error, "No pudimos guardar los cambios. Inténtalo nuevamente.");
  }

  async withdrawCommitment(id: string) {
    await this.requireCommitmentHere(id);
    const { error } = await this.sb.rpc("withdraw_commitment", { p_id: id });
    if (error) fail(error);
  }

  async requestCommitmentChange(id: string, revision: number, message: string) {
    await this.requireCommitmentHere(id);
    const { error } = await this.sb.rpc("request_commitment_change", { p_id: id, p_revision: revision, p_message: message });
    if (error) fail(error, "No pudimos enviar el mensaje. Inténtalo nuevamente.");
  }

  async signCommitment(id: string, revision: number) {
    await this.requireCommitmentHere(id);
    const { error } = await this.sb.rpc("sign_commitment", { p_id: id, p_revision: revision });
    if (error) fail(error, "No pudimos firmar. Inténtalo nuevamente.");
  }

  // --------------------------------------------------------------- Nosotros

  async listProfileCards(): Promise<ProfileCard[]> {
    const v = await this.requireViewer();
    const { data, error } = await this.sb.from("profile_cards").select("user_id, birthday, fields, extras").eq("space_id", v.spaceId);
    if (error) fail(error, "No pudimos cargar las fichas. Inténtalo nuevamente.");
    return (data ?? []).map((c) => ({
      userId: c.user_id, birthday: c.birthday ?? null,
      fields: (c.fields ?? {}) as Record<string, string>, extras: (c.extras ?? []) as CardExtra[],
    }));
  }

  async saveProfileCard(patch: ProfileCardPatch) {
    const v = await this.requireSpace(patch.spaceId);
    const { error } = await this.sb.rpc("save_profile_card", {
      p_space: v.spaceId, p_fields: patch.fields, p_extras: patch.extras, p_extras_base: patch.extrasBase,
    });
    if (error) fail(error, "No pudimos guardar. Lo que escribiste sigue aquí, inténtalo nuevamente.");
  }

  async exportData() {
    const v = await this.requireViewer();
    const { data, error } = await this.sb.rpc("export_my_data", { p_space: v.spaceId });
    if (error) fail(error);
    return data;
  }
}
