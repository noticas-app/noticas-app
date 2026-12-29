import type {
  Account, Announcement, DedicationInput, Invitation, InvitationPreview, Memory, MemoryInput, NoteDetail, NoteEditInput, NoteInput, NoteSummary, Nudge, Plan, Preferences,
  NoteReactionKind, PlaylistNews, PlaylistPage, SealedNote, SongReactionKind, SongResponses, SongTarget, UploadFile, Viewer, Voucher, VoucherInput,
  Commitment, CommitmentEdit, CommitmentInput, PendingCommitments, ProfileCard, ProfileCardPatch, UnreadNotes,
} from "../types";

/**
 * Contrato de acceso a datos. La implementación real usa Supabase con la
 * sesión del usuario (toda autorización la aplica la RLS). La de vista
 * previa existe solo para desarrollo y pruebas visuales.
 *
 * La RLS permite ver todos los espacios de una persona, así que cada
 * implementación acota lecturas y escrituras al espacio activo.
 */
export interface Repo {
  readonly mode: "supabase" | "preview";
  getViewer(): Promise<Viewer | null>;
  /** Usuario autenticado, tenga o no un espacio. */
  isAuthenticated(): Promise<boolean>;
  getAccount(): Promise<Account | null>;
  /** El aviso pendiente más nuevo de quien mira, o null. Nunca lanza por no poder cargarlo. */
  getAnnouncement(): Promise<Announcement | null>;
  markAnnouncementSeen(id: string): Promise<void>;

  createSpace(): Promise<{ spaceId: string }>;
  createInvitation(spaceId: string): Promise<Invitation>;
  previewInvitation(code: string): Promise<InvitationPreview>;
  acceptInvitation(code: string): Promise<{ spaceId: string }>;
  /** Pausa propia: solo quien la puso la quita. */
  pauseSpace(spaceId: string): Promise<void>;
  resumeSpace(spaceId: string): Promise<void>;
  hideSpace(spaceId: string): Promise<void>;
  unhideSpace(spaceId: string): Promise<void>;
  /** Con dos personas deja un pedido; con una fija la fecha. */
  requestSpaceDeletion(spaceId: string): Promise<void>;
  approveSpaceDeletion(spaceId: string): Promise<void>;
  cancelSpaceDeletion(spaceId: string): Promise<void>;
  scheduleAccountDeletion(): Promise<void>;
  cancelAccountDeletion(): Promise<void>;
  /** Una notica visible que pertenece a otro de tus espacios, no al activo. */
  locateNote(id: string): Promise<{ spaceId: string; partnerName: string | null } | null>;

  listReceived(opts?: { limit?: number }): Promise<NoteSummary[]>;
  listSent(opts?: { archived?: boolean; limit?: number }): Promise<NoteSummary[]>;
  listDrafts(): Promise<NoteSummary[]>;
  listSealed(): Promise<SealedNote[]>;
  /** Para «Tienes pendiente». Null si no se pudo cargar; nunca lanza. */
  unreadNotes(): Promise<UnreadNotes | null>;
  listFavorites(): Promise<NoteSummary[]>;
  getNote(id: string): Promise<NoteDetail | null>;
  /**
   * The same notes, with `previewUrl` on the opened ones that are only an image.
   * One batch for what is about to be shown; never throws.
   */
  withImagePreviews(notes: NoteSummary[]): Promise<NoteSummary[]>;

  /** `imageIds` follow the order of `files`. */
  saveNote(input: NoteInput, files: UploadFile[]): Promise<{ id: string; deliveredAt: string | null; imageIds: string[] }>;
  /** Takes an image off the author's own draft. Never off a sent or scheduled note. */
  removeDraftImage(noteId: string, imageId: string): Promise<void>;
  /**
   * Cambia el texto y el enlace de una notica propia ya entregada. La marca de
   * «editada» la pone la base; esto devuelve la fecha resultante.
   */
  editNote(input: NoteEditInput): Promise<{ editedAt: string | null }>;
  deleteNote(id: string): Promise<void>;
  setArchived(id: string, archived: boolean): Promise<void>;
  markRead(id: string): Promise<void>;
  setReaction(id: string, reaction: NoteReactionKind | null): Promise<void>;
  setFavorite(id: string, favorite: boolean): Promise<void>;

  latestNudge(): Promise<Nudge | null>;
  /**
   * Cuántos «Pensé en ti» te mandó la pareja en el espacio activo, desde
   * `since` o en total. Null sin pareja o si no se pudo contar: nunca un número
   * equivocado, y nunca lanza.
   */
  countNudges(since?: string): Promise<number | null>;
  sendNudge(spaceId: string): Promise<void>;

  listMemories(): Promise<Memory[]>;
  createMemory(input: MemoryInput): Promise<{ id: string }>;
  deleteMemory(id: string): Promise<void>;

  listPlans(): Promise<Plan[]>;
  addPlan(spaceId: string, description: string): Promise<void>;
  setPlanDone(id: string, done: boolean): Promise<void>;
  deletePlan(id: string): Promise<void>;

  getPreferences(): Promise<Preferences>;
  updatePreferences(p: Preferences): Promise<void>;
  updateProfile(p: { displayName: string; handwriting: boolean }): Promise<void>;
  /**
   * Si la otra persona puede ver cuándo lees sus noticas. Es de dos vías: quien
   * lo apaga tampoco ve cuándo lee la otra persona las suyas.
   */
  setShareReads(share: boolean): Promise<void>;
  /** Firma dibujada (trazo SVG ya validado) o null para quitarla. */
  setSignature(path: string | null): Promise<void>;

  listVouchers(): Promise<Voucher[]>;
  giveVoucher(spaceId: string, input: VoucherInput): Promise<void>;
  useVoucher(id: string): Promise<void>;
  withdrawVoucher(id: string): Promise<void>;

  /**
   * «Nuestra playlist» del espacio activo: las canciones dedicadas y las de las
   * noticas que quien mira ya puede ver, de la más nueva a la más vieja (hasta
   * 100). Las reglas de privacidad se aplican aquí, no en la pantalla.
   */
  /** Las `limit` canciones más nuevas (100 de entrada, hasta 500) y si hay más. */
  listPlaylist(limit?: number): Promise<PlaylistPage>;
  /** Una canción de YouTube o Spotify (ya validada) con un mensaje corto. Se ve al instante. */
  createDedication(input: DedicationInput): Promise<{ id: string }>;
  /** Solo quien la dedicó. Las canciones que vienen de una notica no se quitan: se borra la notica. */
  deleteDedication(id: string): Promise<void>;

  /**
   * Reactions, comments and heard signals for these songs of the active space,
   * limited to the ones the viewer can see. Null if they could not be loaded;
   * never throws.
   */
  songResponses(songIds: string[]): Promise<SongResponses | null>;
  /** The viewer's own reaction to a visible song; null removes it. */
  setSongReaction(song: SongTarget, reaction: SongReactionKind | null): Promise<void>;
  /** The viewer's own comment (already validated, up to 140); null removes it. */
  setSongComment(song: SongTarget, comment: string | null): Promise<void>;
  /** The viewer tapped play. Only counts if the song is the partner's; never throws. */
  markSongHeard(song: SongTarget): Promise<void>;
  /** What is new since the last playlist visit. Null if it could not be loaded; never throws. */
  playlistNews(): Promise<PlaylistNews | null>;
  /** Marks as seen everything up to `until` (the `checkedAt` of the reading). */
  markPlaylistSeen(spaceId: string, until: string): Promise<void>;

  /** Los compromisos del espacio activo, del más nuevo al más viejo. */
  listCommitments(): Promise<Commitment[]>;
  /** Para «Tienes pendiente» y el número de Rincones. Null si no se pudo cargar; nunca lanza. */
  pendingCommitments(): Promise<PendingCommitments | null>;
  proposeCommitment(input: CommitmentInput): Promise<{ id: string }>;
  /** Solo quien lo propuso y mientras está pendiente. */
  editCommitment(input: CommitmentEdit): Promise<void>;
  withdrawCommitment(id: string): Promise<void>;
  /** Solo la otra persona, sobre la versión que leyó. */
  requestCommitmentChange(id: string, revision: number, message: string): Promise<void>;
  /** Solo la otra persona, sobre la versión que leyó. Lo sella para siempre. */
  signCommitment(id: string, revision: number): Promise<void>;

  /** Las fichas («Nosotros») de las personas del espacio activo. */
  listProfileCards(): Promise<ProfileCard[]>;
  /** Guarda una parte de la ficha propia. */
  saveProfileCard(patch: ProfileCardPatch): Promise<void>;

  exportData(): Promise<unknown>;

  /** Marca de cambios para la sincronización de la vista previa. */
  version?(): number;
}

export const STALE_SPACE = "Cambiaste de espacio. Vuelve a abrir esta página antes de continuar.";
/** El mismo texto que lanza la base (guard_paused_space). */
export const PAUSED_SPACE = "Este espacio está en pausa: por ahora no se puede enviar ni cambiar nada.";

/** Same wording as the database trigger that enforces the rule. */
export const EMPTY_NOTE = "Una notica enviada necesita un texto o una imagen.";

/** A draft save must not touch a note that already left (delivered or scheduled). */
export const ALREADY_SENT = "Esa notica ya se envió, así que no se guarda como borrador. Ábrela desde tus noticas para cambiarla.";

export const NOT_A_DRAFT = "Solo puedes quitar imágenes de tus borradores.";

export class RepoError extends Error {
  constructor(message: string, readonly userMessage: string) {
    super(message);
  }
}

export const SAVE_FAILED = "No pudimos guardar tu notica. Tu mensaje sigue aquí, inténtalo nuevamente.";

/**
 * A save that failed after its note was written. The composer goes on with that
 * draft: `imageIds` are the first of the submitted files, already stored.
 */
export class PartialSaveError extends RepoError {
  constructor(cause: unknown, readonly noteId: string, readonly imageIds: string[]) {
    super("partial save", cause instanceof RepoError ? cause.userMessage : SAVE_FAILED);
  }
}
