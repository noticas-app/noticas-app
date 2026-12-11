import type {
  Memory, MemoryInput, NoteDetail, NoteInput, NoteSummary, Nudge, Plan, Preferences,
  ReactionKind, SealedNote, UploadFile, Viewer, Voucher, VoucherInput,
} from "../types";

/**
 * Contrato de acceso a datos. La implementación real usa Supabase con la
 * sesión del usuario (toda autorización la aplica la RLS). La de vista
 * previa existe solo para desarrollo y pruebas visuales.
 */
export interface Repo {
  readonly mode: "supabase" | "preview";
  getViewer(): Promise<Viewer | null>;
  /** Usuario autenticado pero sin espacio (p. ej. alguien no invitado). */
  isAuthenticated(): Promise<boolean>;

  listReceived(opts?: { limit?: number }): Promise<NoteSummary[]>;
  listSent(opts?: { archived?: boolean; limit?: number }): Promise<NoteSummary[]>;
  listDrafts(): Promise<NoteSummary[]>;
  listSealed(): Promise<SealedNote[]>;
  listFavorites(): Promise<NoteSummary[]>;
  getNote(id: string): Promise<NoteDetail | null>;

  saveNote(input: NoteInput, files: UploadFile[]): Promise<{ id: string; deliveredAt: string | null }>;
  deleteNote(id: string): Promise<void>;
  setArchived(id: string, archived: boolean): Promise<void>;
  markRead(id: string): Promise<void>;
  setReaction(id: string, reaction: ReactionKind | null): Promise<void>;
  setFavorite(id: string, favorite: boolean): Promise<void>;

  latestNudge(): Promise<Nudge | null>;
  sendNudge(): Promise<void>;

  listMemories(): Promise<Memory[]>;
  createMemory(input: MemoryInput): Promise<{ id: string }>;
  deleteMemory(id: string): Promise<void>;

  listPlans(): Promise<Plan[]>;
  addPlan(description: string): Promise<void>;
  setPlanDone(id: string, done: boolean): Promise<void>;
  deletePlan(id: string): Promise<void>;

  getPreferences(): Promise<Preferences>;
  updatePreferences(p: Preferences): Promise<void>;
  updateProfile(p: { displayName: string; handwriting: boolean }): Promise<void>;
  /** Firma dibujada (trazo SVG ya validado) o null para quitarla. */
  setSignature(path: string | null): Promise<void>;

  listVouchers(): Promise<Voucher[]>;
  giveVoucher(input: VoucherInput): Promise<void>;
  useVoucher(id: string): Promise<void>;
  withdrawVoucher(id: string): Promise<void>;
  exportData(): Promise<unknown>;

  /** Marca de cambios para la sincronización de la vista previa. */
  version?(): number;
}

export class RepoError extends Error {
  constructor(message: string, readonly userMessage: string) {
    super(message);
  }
}
