import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseServerClient } from "../supabase/server";
import { notifyUser } from "../push";
import { RepoError, type Repo } from "./repo";
import type {
  Memory, MemoryInput, NoteDetail, NoteInput, NoteSummary, Nudge, Plan, Preferences,
  ReactionKind, SealedNote, UploadFile, Viewer, Voucher, VoucherInput,
} from "../types";

const SIGNED_URL_TTL = 60 * 10; // 10 minutos
const BUCKET = "noticas";
const NOTE_COLUMNS =
  "id, author_id, recipient_id, content, paper_color, paper_style, ink, stamp, signed, signature_path, note_kind, envelope_title, music_url, status, scheduled_at, delivered_at, created_at, updated_at, author_archived_at, parent_note_id, note_attachments(id), note_reactions(reaction_type)";

type Row = Record<string, unknown>;

function ext(mime: UploadFile["mime"]) {
  return mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
}

function fail(error: { message: string; code?: string } | null, userMessage = "No pudimos completar eso. Inténtalo nuevamente."): never {
  // Nunca registramos contenido de las notas: solo el código del error.
  console.error("[noticas] supabase error", error?.code ?? "unknown");
  const friendly = error?.code === "P0001" ? error.message : userMessage;
  throw new RepoError(error?.message ?? "error", friendly);
}

export class SupabaseRepo implements Repo {
  readonly mode = "supabase" as const;
  private viewerCache: Promise<Viewer | null> | null = null;
  private constructor(private sb: SupabaseClient) {}

  static async create() {
    return new SupabaseRepo(await createSupabaseServerClient());
  }

  private async uid() {
    const { data } = await this.sb.auth.getUser();
    return data.user?.id ?? null;
  }

  async isAuthenticated() {
    return (await this.uid()) !== null;
  }

  getViewer() {
    this.viewerCache ??= (async () => {
      const id = await this.uid();
      if (!id) return null;
      const [{ data: members }, { data: profiles }] = await Promise.all([
        this.sb.from("space_members").select("space_id, user_id"),
        this.sb.from("profiles").select("id, display_name, handwriting, timezone, signature_path"),
      ]);
      const mine = members?.find((m) => m.user_id === id);
      const me = profiles?.find((p) => p.id === id);
      if (!mine || !me) return null;
      const partner = profiles?.find((p) => p.id !== id) ?? null;
      return {
        spaceId: mine.space_id as string,
        me: { id, displayName: me.display_name, handwriting: me.handwriting, timezone: me.timezone, signaturePath: me.signature_path ?? null },
        partner: partner ? { id: partner.id, displayName: partner.display_name } : null,
      };
    })();
    return this.viewerCache;
  }

  private async requireViewer() {
    const v = await this.getViewer();
    if (!v) throw new RepoError("no viewer", "Tu sesión expiró. Vuelve a entrar.");
    return v;
  }

  private async decorate(rows: Row[], meId: string): Promise<NoteSummary[]> {
    const ids = rows.map((r) => r.id as string);
    if (!ids.length) return [];
    const [{ data: reads }, { data: favs }] = await Promise.all([
      this.sb.from("note_reads").select("note_id").in("note_id", ids),
      this.sb.from("favorites").select("note_id").in("note_id", ids),
    ]);
    const readSet = new Set((reads ?? []).map((r) => r.note_id));
    const favSet = new Set((favs ?? []).map((r) => r.note_id));
    return rows.map((r) => ({
      id: r.id as string,
      authorId: r.author_id as string,
      recipientId: r.recipient_id as string,
      content: r.content as string,
      paperColor: r.paper_color as NoteSummary["paperColor"],
      paperStyle: r.paper_style as NoteSummary["paperStyle"],
      ink: (r.ink as NoteSummary["ink"]) ?? "grafito",
      stamp: (r.stamp as NoteSummary["stamp"]) ?? "ninguna",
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
      isFavorite: favSet.has(r.id),
      reaction: ((r.note_reactions as { reaction_type: ReactionKind }[] | null)?.[0]?.reaction_type) ?? null,
      hasAttachments: ((r.note_attachments as unknown[] | null)?.length ?? 0) > 0,
    }));
  }

  async listReceived({ limit = 60 } = {}) {
    const v = await this.requireViewer();
    const { data, error } = await this.sb.from("notes").select(NOTE_COLUMNS)
      .eq("recipient_id", v.me.id).eq("status", "sent").lte("delivered_at", new Date().toISOString())
      .order("delivered_at", { ascending: false }).limit(limit);
    if (error) fail(error);
    return this.decorate(data ?? [], v.me.id);
  }

  async listSent({ archived = false, limit = 60 } = {}) {
    const v = await this.requireViewer();
    let q = this.sb.from("notes").select(NOTE_COLUMNS).eq("author_id", v.me.id).eq("status", "sent");
    q = archived ? q.not("author_archived_at", "is", null) : q.is("author_archived_at", null);
    const { data, error } = await q.order("created_at", { ascending: false }).limit(limit);
    if (error) fail(error);
    return this.decorate(data ?? [], v.me.id);
  }

  async listDrafts() {
    const v = await this.requireViewer();
    const { data, error } = await this.sb.from("notes").select(NOTE_COLUMNS)
      .eq("author_id", v.me.id).eq("status", "draft").order("updated_at", { ascending: false });
    if (error) fail(error);
    return this.decorate(data ?? [], v.me.id);
  }

  async listSealed(): Promise<SealedNote[]> {
    const { data, error } = await this.sb.rpc("sealed_notes");
    if (error) fail(error);
    return (data ?? []).map((r: Row) => ({
      id: r.id as string, authorId: r.author_id as string, kind: r.note_kind as SealedNote["kind"],
      paperColor: r.paper_color as SealedNote["paperColor"], deliveredAt: r.delivered_at as string,
    }));
  }

  async listFavorites() {
    const v = await this.requireViewer();
    const { data: favs, error } = await this.sb.from("favorites").select("note_id, created_at").order("created_at", { ascending: false });
    if (error) fail(error);
    const ids = (favs ?? []).map((f) => f.note_id as string);
    if (!ids.length) return [];
    const { data } = await this.sb.from("notes").select(NOTE_COLUMNS).in("id", ids);
    const order = new Map(ids.map((id, i) => [id, i]));
    const rows = (data ?? []).sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
    return this.decorate(rows, v.me.id);
  }

  async getNote(id: string): Promise<NoteDetail | null> {
    const v = await this.requireViewer();
    const { data, error } = await this.sb.from("notes").select(NOTE_COLUMNS).eq("id", id).maybeSingle();
    if (error) fail(error);
    if (!data) return null;
    const [summary] = await this.decorate([data], v.me.id);
    const { data: atts } = await this.sb.from("note_attachments").select("id, storage_path, attachment_type").eq("note_id", id).order("created_at");
    let attachments: NoteDetail["attachments"] = [];
    if (atts?.length) {
      const { data: signed } = await this.sb.storage.from(BUCKET).createSignedUrls(atts.map((a) => a.storage_path), SIGNED_URL_TTL);
      attachments = atts.flatMap((a, i) => (signed?.[i]?.signedUrl ? [{ id: a.id, type: a.attachment_type, url: signed[i].signedUrl }] : []));
    }
    let parent: NoteDetail["parent"] = null;
    if (summary.parentNoteId) {
      const { data: p } = await this.sb.from("notes").select("id, content").eq("id", summary.parentNoteId).maybeSingle();
      if (p) parent = { id: p.id, excerpt: (p.content as string).slice(0, 140) };
    }
    return { ...summary, attachments, parent };
  }

  async saveNote(input: NoteInput, files: UploadFile[]) {
    const v = await this.requireViewer();
    if (!v.partner) throw new RepoError("no partner", "Todavía no hay nadie más en tu rinconcito.");
    const base = {
      content: input.content,
      paper_color: input.paperColor,
      paper_style: input.paperStyle,
      ink: input.ink,
      stamp: input.stamp,
      signed: input.signed,
      note_kind: input.kind,
      envelope_title: input.kind === "abre_cuando" ? input.envelopeTitle : null,
      music_url: input.musicUrl,
      scheduled_at: input.scheduledAt,
      parent_note_id: input.parentNoteId,
    };
    // Con adjuntos, primero se guarda como borrador para poder subirlos
    // (la política de storage exige que la nota ya exista y sea propia).
    const firstStatus = input.send && !files.length ? "sent" : "draft";
    let id = input.id;
    if (id) {
      const { data, error } = await this.sb.from("notes").update({ ...base, ...(firstStatus === "sent" ? { status: "sent" } : {}) })
        .eq("id", id).select("id").maybeSingle();
      if (error) fail(error);
      if (!data) throw new RepoError("not found", "Esa notica no es tuya o ya no existe.");
    } else {
      const { data, error } = await this.sb.from("notes")
        .insert({ ...base, space_id: v.spaceId, author_id: v.me.id, recipient_id: v.partner.id, status: firstStatus })
        .select("id").single();
      if (error) fail(error, "No pudimos guardar tu notica. Tu mensaje sigue aquí, inténtalo nuevamente.");
      id = data.id as string;
    }

    for (const f of files) {
      const path = `notes/${v.spaceId}/${id}/${crypto.randomUUID()}.${ext(f.mime)}`;
      const up = await this.sb.storage.from(BUCKET).upload(path, f.bytes, { contentType: f.mime, upsert: false });
      if (up.error) fail({ message: up.error.message }, "No pudimos subir la imagen. Inténtalo con otra más liviana.");
      const { error } = await this.sb.from("note_attachments").insert({ note_id: id, storage_path: path, attachment_type: f.kind });
      if (error) fail(error);
    }

    let deliveredAt: string | null = null;
    if (input.send) {
      if (firstStatus === "draft") {
        const { error } = await this.sb.from("notes").update({ status: "sent" }).eq("id", id);
        if (error) fail(error);
      }
      const { data } = await this.sb.from("notes").select("delivered_at").eq("id", id).single();
      deliveredAt = (data?.delivered_at as string) ?? null;
      if (deliveredAt && new Date(deliveredAt) <= new Date()) {
        await notifyUser(v.partner.id, "new_notes", { noteId: id });
      }
    }
    return { id: id!, deliveredAt };
  }

  async deleteNote(id: string) {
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
    const { error } = await this.sb.from("notes").update({ author_archived_at: archived ? new Date().toISOString() : null }).eq("id", id);
    if (error) fail(error);
  }

  async markRead(id: string) {
    const v = await this.requireViewer();
    await this.sb.from("note_reads").upsert({ note_id: id, user_id: v.me.id }, { onConflict: "note_id,user_id", ignoreDuplicates: true });
  }

  async setReaction(id: string, reaction: ReactionKind | null) {
    const v = await this.requireViewer();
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
    if (v.partner) await notifyUser(v.partner.id, "reactions", { noteId: id });
  }

  async setFavorite(id: string, favorite: boolean) {
    const v = await this.requireViewer();
    const { error } = favorite
      ? await this.sb.from("favorites").upsert({ note_id: id, user_id: v.me.id }, { onConflict: "note_id,user_id", ignoreDuplicates: true })
      : await this.sb.from("favorites").delete().eq("note_id", id).eq("user_id", v.me.id);
    if (error) fail(error);
  }

  async latestNudge(): Promise<Nudge | null> {
    const v = await this.requireViewer();
    const since = new Date(Date.now() - 12 * 3600e3).toISOString();
    const { data } = await this.sb.from("nudges").select("from_user, created_at").eq("to_user", v.me.id)
      .gte("created_at", since).order("created_at", { ascending: false }).limit(1).maybeSingle();
    return data ? { fromId: data.from_user, at: data.created_at } : null;
  }

  async sendNudge() {
    const v = await this.requireViewer();
    if (!v.partner) return;
    const { error } = await this.sb.from("nudges").insert({ space_id: v.spaceId, from_user: v.me.id, to_user: v.partner.id });
    if (error) fail(error);
    await notifyUser(v.partner.id, "thinking_of_you", {});
  }

  async listMemories(): Promise<Memory[]> {
    const { data, error } = await this.sb.from("memories")
      .select("id, created_by, note_id, title, description, anecdote, memory_date, song_url, photo_path, created_at")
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
    const v = await this.requireViewer();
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
    if (error) fail(error);
    return { id: data.id as string };
  }

  async deleteMemory(id: string) {
    const { data, error: readError } = await this.sb.from("memories").select("photo_path").eq("id", id).maybeSingle();
    if (readError) fail(readError);
    // La foto va primero: storage solo permite borrarla mientras el recuerdo existe.
    if (data?.photo_path) await this.removeFiles([data.photo_path]);
    const { error } = await this.sb.from("memories").delete().eq("id", id);
    if (error) fail(error);
  }

  async listPlans(): Promise<Plan[]> {
    const { data, error } = await this.sb.from("plans").select("id, created_by, description, status, created_at").order("created_at", { ascending: false });
    if (error) fail(error);
    return (data ?? []).map((p) => ({ id: p.id, createdBy: p.created_by, description: p.description, done: p.status === "hecho", createdAt: p.created_at }));
  }

  async addPlan(description: string) {
    const v = await this.requireViewer();
    const { error } = await this.sb.from("plans").insert({ space_id: v.spaceId, created_by: v.me.id, description });
    if (error) fail(error);
  }

  async setPlanDone(id: string, done: boolean) {
    const { error } = await this.sb.from("plans").update({ status: done ? "hecho" : "pendiente", done_at: done ? new Date().toISOString() : null }).eq("id", id);
    if (error) fail(error);
  }

  async deletePlan(id: string) {
    const { error } = await this.sb.from("plans").delete().eq("id", id);
    if (error) fail(error);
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

  async setSignature(path: string | null) {
    const v = await this.requireViewer();
    const { error } = await this.sb.from("profiles").update({ signature_path: path }).eq("id", v.me.id);
    if (error) fail(error, "No pudimos guardar tu firma. Inténtalo nuevamente.");
  }

  async listVouchers(): Promise<Voucher[]> {
    const { data, error } = await this.sb.from("vouchers")
      .select("id, author_id, recipient_id, title, detail, paper_color, stamp, status, used_at, created_at")
      .order("created_at", { ascending: false });
    if (error) fail(error);
    return (data ?? []).map((r) => ({
      id: r.id, authorId: r.author_id, recipientId: r.recipient_id, title: r.title, detail: r.detail ?? null,
      paperColor: r.paper_color, stamp: r.stamp, used: r.status === "usado", usedAt: r.used_at ?? null, createdAt: r.created_at,
    }));
  }

  async giveVoucher(input: VoucherInput) {
    const v = await this.requireViewer();
    if (!v.partner) throw new RepoError("no partner", "Todavía no hay nadie más en tu rinconcito.");
    const { error } = await this.sb.from("vouchers").insert({
      space_id: v.spaceId, author_id: v.me.id, recipient_id: v.partner.id,
      title: input.title, detail: input.detail, paper_color: input.paperColor, stamp: input.stamp,
    });
    if (error) fail(error, "No pudimos guardar el vale. Inténtalo nuevamente.");
    void notifyUser(v.partner.id, "voucher", {});
  }

  async useVoucher(id: string) {
    const v = await this.requireViewer();
    const { data, error } = await this.sb.from("vouchers").update({ status: "usado" }).eq("id", id).select("author_id").maybeSingle();
    if (error) fail(error);
    if (!data) throw new RepoError("not found", "Ese vale no es tuyo para usar.");
    if (v.partner) void notifyUser(v.partner.id, "voucher_used", {});
  }

  async withdrawVoucher(id: string) {
    const { data, error } = await this.sb.from("vouchers").delete().eq("id", id).select("id").maybeSingle();
    if (error) fail(error);
    if (!data) throw new RepoError("not found", "Ese vale ya se usó o no es tuyo.");
  }

  async exportData() {
    const { data, error } = await this.sb.rpc("export_my_data");
    if (error) fail(error);
    return data;
  }
}
