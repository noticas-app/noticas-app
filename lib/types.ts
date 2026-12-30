export const PAPER_COLORS = ["mantequilla", "rosa", "salvia", "azul", "lavanda", "crema"] as const;
export const PAPER_STYLES = ["postit", "carta", "tarjeta", "cuaderno"] as const;
export const INKS = ["grafito", "azul", "sepia", "bosque"] as const;
export const STAMPS = ["ninguna", "cafe", "hoja", "luna", "sol", "pajaro", "montana"] as const;
export const NOTE_KINDS = ["notica", "del_dia", "abre_cuando"] as const;
/** What a note or a playlist song can get, in the order of the buttons. */
export const REACTIONS = ["me_encanta", "me_gusta", "me_divierte", "me_entristece", "me_enoja", "me_diablito"] as const;
/** The earlier reactions: they have no button, but the ones already stored keep showing. */
export const RETIRED_REACTIONS = ["corazon", "abrazo", "sonrisa", "beso", "ternura"] as const;
/** Lo que pasa la primera vez que la otra persona abre la notica (lo elige quien escribe). */
export const OPENING_EFFECTS = ["ninguno", "confeti", "escarcha", "petalos"] as const;

export type PaperColor = (typeof PAPER_COLORS)[number];
export type PaperStyle = (typeof PAPER_STYLES)[number];
export type NoteKind = (typeof NOTE_KINDS)[number];
/** A reaction that can be chosen. */
export type ReactionKind = (typeof REACTIONS)[number];
/** Any reaction a note or a song may have stored. */
export type StoredReaction = ReactionKind | (typeof RETIRED_REACTIONS)[number];
export const STORED_REACTIONS: readonly StoredReaction[] = [...REACTIONS, ...RETIRED_REACTIONS];
export const isChoosable = (reaction: StoredReaction): reaction is ReactionKind => (REACTIONS as readonly StoredReaction[]).includes(reaction);
export type Ink = (typeof INKS)[number];
export type Stamp = (typeof STAMPS)[number];
export type OpeningEffectKind = (typeof OPENING_EFFECTS)[number];

export const OPENING_EFFECT_LABEL: Record<OpeningEffectKind, string> = {
  ninguno: "Sin efecto",
  confeti: "Confeti",
  escarcha: "Escarcha",
  petalos: "Pétalos",
};

export const INK_LABEL: Record<Ink, string> = {
  grafito: "Grafito",
  azul: "Tinta azul",
  sepia: "Sepia",
  bosque: "Verde bosque",
};

export const STAMP_LABEL: Record<Stamp, string> = {
  ninguna: "Sin estampilla",
  cafe: "Tacita de café",
  hoja: "Hojita",
  luna: "Luna",
  sol: "Sol",
  pajaro: "Pajarito",
  montana: "Cerros",
};

export const PAPER_COLOR_LABEL: Record<PaperColor, string> = {
  mantequilla: "Mantequilla",
  rosa: "Rosa empolvado",
  salvia: "Salvia",
  azul: "Azul suave",
  lavanda: "Lavanda",
  crema: "Papel natural",
};

export const PAPER_STYLE_LABEL: Record<PaperStyle, string> = {
  postit: "Post-it",
  carta: "Cartica",
  tarjeta: "Tarjeta",
  cuaderno: "Hoja de cuaderno",
};

/** How each reaction looks. Only presentation: the database stores the key. */
export const REACTION_EMOJI: Record<StoredReaction, string> = {
  corazon: "❤️",
  abrazo: "🤗",
  sonrisa: "😊",
  beso: "😘",
  ternura: "🥰",
  me_encanta: "❤️",
  me_gusta: "👍",
  me_divierte: "😂",
  me_entristece: "😢",
  me_enoja: "😡",
  me_diablito: "😈",
};

export const REACTION_LABEL: Record<StoredReaction, string> = {
  corazon: "Corazón",
  abrazo: "Abrazo",
  sonrisa: "Sonrisa",
  beso: "Beso",
  ternura: "Ternura",
  me_encanta: "Me encanta",
  me_gusta: "Me gusta",
  me_divierte: "Me divierte",
  me_entristece: "Me entristece",
  me_enoja: "Me enoja",
  me_diablito: "Me 😈",
};

export type Person = { id: string; displayName: string };

export type SpaceSummary = {
  id: string;
  /** La otra persona de ese espacio, o null si todavía no hay nadie. */
  partner: Person | null;
  /** Solo un espacio que nunca fue de dos, sin pausa ni borrado, admite invitaciones. */
  canInvite: boolean;
  neverPaired: boolean;
  /** En pausa: se lee todo, no se crea, envía, cambia ni borra nada. */
  paused: boolean;
  pausedByMe: boolean;
  pausedByPartner: boolean;
  /** Fecha en que se borra la cuenta de la otra persona, si la tiene programada. */
  partnerLeavesAt: string | null;
  /** Fuera de tu lista; solo mientras está en pausa. */
  hidden: boolean;
  /** Borrado pedido. Sin fecha: falta la aprobación de la otra persona. */
  deletion: { mine: boolean; purgeAfter: string | null } | null;
};

/** Lo de la cuenta, tenga o no un espacio a la vista. */
export type Account = { id: string; deletesAt: string | null; hidden: SpaceSummary[] };

export type Viewer = {
  me: Person & { handwriting: boolean; timezone: string; signaturePath: string | null; shareReads: boolean };
  /** Pareja del espacio activo. */
  partner: Person | null;
  /** Espacio activo: toda lectura y escritura se acota a él. */
  spaceId: string;
  canInvite: boolean;
  /** Estado del espacio activo. */
  space: SpaceSummary;
  /** Los que están en la lista (sin los ocultos). */
  spaces: SpaceSummary[];
  hidden: SpaceSummary[];
  accountDeletesAt: string | null;
};

export type Invitation = { code: string; expiresAt: string };

export type InvitationPreview =
  | { status: "ok"; inviterName: string }
  | { status: "member"; spaceId: string }
  | { status: "invalid" };

export type NoteSummary = {
  id: string;
  authorId: string;
  recipientId: string;
  content: string;
  paperColor: PaperColor;
  paperStyle: PaperStyle;
  ink: Ink;
  stamp: Stamp;
  openingEffect: OpeningEffectKind;
  signed: boolean;
  /** Copia de la firma al enviar (la pone la base de datos). */
  signaturePath: string | null;
  kind: NoteKind;
  envelopeTitle: string | null;
  musicUrl: string | null;
  status: "draft" | "sent";
  scheduledAt: string | null;
  deliveredAt: string | null;
  createdAt: string;
  updatedAt: string;
  archived: boolean;
  parentNoteId: string | null;
  isRead: boolean;
  /**
   * Cuándo se cambió el texto o el enlace de una notica ya entregada (lo pone
   * la base). Lo ven las dos personas.
   */
  editedAt: string | null;
  /**
   * Cuándo la abrió la otra persona. Solo se llena en noticas que escribió quien
   * mira, y solo si las dos comparten sus lecturas y la lectura se hizo
   * compartiendo; null puede ser «sin abrir» o «no lo comparte» (aunque la otra
   * persona podría notar que el interruptor está apagado).
   */
  readAt: string | null;
  isFavorite: boolean;
  reaction: StoredReaction | null; // la reacción de quien recibe
  hasAttachments: boolean;
  /**
   * Signed address of the picture of an image-only note, filled by
   * `withImagePreviews` for the cards on screen. Never for an unopened one.
   */
  previewUrl?: string | null;
};

export type Attachment = { id: string; type: "photo" | "drawing"; url: string };

export type NoteDetail = NoteSummary & {
  attachments: Attachment[];
  /** An empty `excerpt` is a note not yet opened, unless `imageOnly`. */
  parent: { id: string; excerpt: string; imageOnly: boolean; imageUrl: string | null } | null;
};

export type SealedNote = {
  id: string;
  authorId: string;
  kind: NoteKind;
  paperColor: PaperColor;
  deliveredAt: string;
};

export type Memory = {
  id: string;
  createdBy: string | null;
  noteId: string | null;
  title: string;
  description: string | null;
  anecdote: string | null;
  memoryDate: string | null;
  songUrl: string | null;
  photoUrl: string | null;
  createdAt: string;
};

export type Plan = {
  id: string;
  createdBy: string | null;
  description: string;
  done: boolean;
  createdAt: string;
};

export type Preferences = {
  newNotes: boolean;
  reactions: boolean;
  surprises: boolean;
  thinkingOfYou: boolean;
};

export type Nudge = { fromId: string; at: string };

export type NoteInput = {
  /** Espacio que la persona estaba viendo al escribir. */
  spaceId: string;
  id?: string;
  content: string;
  paperColor: PaperColor;
  paperStyle: PaperStyle;
  ink: Ink;
  stamp: Stamp;
  openingEffect: OpeningEffectKind;
  signed: boolean;
  kind: NoteKind;
  envelopeTitle: string | null;
  musicUrl: string | null;
  scheduledAt: string | null;
  parentNoteId: string | null;
  send: boolean;
};

/** Cambio de una notica ya entregada: solo el texto y el enlace (`musicUrl: undefined` = dejar el enlace como está). */
export type NoteEditInput = {
  spaceId: string;
  id: string;
  content: string;
  musicUrl?: string | null;
};

export type UploadFile = { bytes: Uint8Array; mime: "image/jpeg" | "image/png" | "image/webp"; kind: "photo" | "drawing" };

export type MemoryInput = {
  spaceId: string;
  title: string;
  description: string | null;
  anecdote: string | null;
  memoryDate: string | null;
  songUrl: string | null;
  noteId: string | null;
  photo: UploadFile | null;
};

export type Voucher = {
  id: string;
  authorId: string;
  recipientId: string;
  title: string;
  detail: string | null;
  paperColor: PaperColor;
  stamp: Stamp;
  used: boolean;
  usedAt: string | null;
  createdAt: string;
};

export type VoucherInput = { title: string; detail: string | null; paperColor: PaperColor; stamp: Stamp };

/** De dónde sale una canción de «Nuestra playlist». */
export type PlaylistSource = "dedication" | "note";

/**
 * Una canción de la playlist del espacio: una dedicatoria o la canción de una
 * notica que quien mira ya puede ver. Solo YouTube y Spotify.
 */
export type PlaylistEntry = {
  /** Id de la dedicatoria o de la notica; es único junto con `source`. */
  id: string;
  source: PlaylistSource;
  /** La notica con la que llegó la canción (solo si `source` es «note»). */
  noteId: string | null;
  authorId: string;
  musicUrl: string;
  /** Hasta 140 caracteres, en una línea; el inicio del texto si viene de una notica. */
  message: string | null;
  /** Cuándo se dedicó, o cuándo llegó la notica. */
  at: string;
};

/** Una página de la playlist: `more` dice que puede haber canciones más viejas. */
export type PlaylistPage = { entries: PlaylistEntry[]; more: boolean };

/** Un aviso emergente para una sola persona, que se muestra una vez. */
export type Announcement = {
  id: string;
  title: string;
  body: string;
  link: { path: string; label: string } | null;
  /** Si hay pregunta, el aviso no se cierra sin contestarla y después muestra el cierre. */
  confirm: { question: string; closingTitle: string | null; closingBody: string | null } | null;
};

export type DedicationInput = { spaceId: string; musicUrl: string; message: string | null };

/** A song of the playlist of the space that was on screen. */
export type SongTarget = { spaceId: string; source: PlaylistSource; id: string };
/** What a person left on a song: a reaction, a short comment or both. */
export type SongFeedback = { source: PlaylistSource; songId: string; userId: string; reaction: StoredReaction | null; comment: string | null };
/** `heard` lists the viewer's songs that the partner has already played. */
export type SongResponses = { feedback: SongFeedback[]; heard: string[] };
/**
 * What is new in the playlist since the last visit. `checkedAt` is the time of this
 * reading, set by the database: that is how far it gets marked as seen.
 */
export type PlaylistNews = { newSongs: number; newReplies: number; checkedAt: string };

/**
 * Un compromiso de la pareja. Con `signedAt` está sellado: nadie lo cambia ni lo
 * borra. `proposedBy` y `signedBy` quedan nulos si esa cuenta se borra; los
 * nombres son los que tenían al firmar.
 */
export type Commitment = {
  id: string;
  proposedBy: string | null;
  signedBy: string | null;
  title: string;
  detail: string | null;
  /** El cambio que pidió la otra persona, mientras está pendiente. */
  changeRequest: string | null;
  /** Sube con cada cambio del texto: se firma una versión concreta. */
  revision: number;
  /** Sube con cada pedido de cambio: al editar se indica cuál se vio. */
  requestRevision: number;
  signedAt: string | null;
  proposerName: string | null;
  signerName: string | null;
  createdAt: string;
};

export type PendingCommitments = { toSign: number; toReview: number };
/** Lo recibido que se puede abrir y sigue sin abrir; `latestId` es la más nueva de ellas. */
export type UnreadNotes = { count: number; latestId: string | null };
export type CommitmentInput = { spaceId: string; title: string; detail: string | null };
/** `revision` y `requestRevision` son lo que quien edita tenía a la vista. */
export type CommitmentEdit = { id: string; revision: number; requestRevision: number; title: string; detail: string | null };

export type CardExtra = { label: string; value: string };

/** La ficha de una persona en un espacio («Nosotros»). */
export type ProfileCard = {
  userId: string;
  /** «aaaa-mm-dd» */
  birthday: string | null;
  fields: Record<string, string>;
  extras: CardExtra[];
};

/**
 * Lo que se guarda de una vez: solo lo editado. Vacío quita; `extras` nulo no se
 * toca. `extrasBase` es la lista que había al abrir el formulario: así no se
 * borra lo que se agregó desde otro lado.
 */
export type ProfileCardPatch = { spaceId: string; fields: Record<string, string>; extras: CardExtra[] | null; extrasBase: CardExtra[] | null };
