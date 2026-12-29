"use server";

import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getRepo, RepoError } from "@/lib/data";
import { PartialSaveError, SAVE_FAILED } from "@/lib/data/repo";
import { emailLoginEnabled, isPreviewMode } from "@/lib/env";
import { normalizeInviteCode } from "@/lib/invitations";
import { isPushEndpoint } from "@/lib/push-endpoint";
import { afterSignInPath, clearActiveSpace, forgetInvite, readPendingInvite, rememberInvite, setActiveSpace, spaceDestination } from "@/lib/space-cookies";
import { rateLimit } from "@/lib/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { cleanSignaturePath, commitmentChangeSchema, commitmentEditSchema, commitmentSchema, commitmentSignSchema, dedicationSchema, displayNameSchema, MAX_IMAGE_BYTES, memorySchema, noteEditSchema, noteInputSchema, noteReactionSchema, planSchema, profileCardSchema, sniffImage, songCommentSchema, songReactionSchema, songTargetSchema, voucherSchema } from "@/lib/validation";
import { parseSensory, SENSORY_COOKIE } from "@/lib/sensory";
import type { Invitation, UploadFile } from "@/lib/types";

export type ActionResult<T = object> = ({ ok: true } & T) | { ok: false; error: string };

const GENERIC = "No pudimos completar eso. Inténtalo nuevamente.";
const uuid = z.uuid();

async function run<T extends object>(fn: () => Promise<T>, fallback = GENERIC): Promise<ActionResult<T>> {
  try {
    const value = await fn();
    revalidatePath("/", "layout");
    return { ok: true, ...value };
  } catch (e) {
    if (e instanceof RepoError) return { ok: false, error: e.userMessage };
    if (e instanceof z.ZodError) return { ok: false, error: e.issues[0]?.message ?? fallback };
    console.error("[noticas] action error", (e as Error)?.name ?? "unknown");
    return { ok: false, error: fallback };
  }
}

async function readImage(value: FormDataEntryValue | null, kind: UploadFile["kind"]): Promise<UploadFile | null> {
  if (!value || typeof value === "string" || value.size === 0) return null;
  if (value.size > MAX_IMAGE_BYTES) throw new RepoError("too big", "La imagen pesa más de 8 MB.");
  const bytes = new Uint8Array(await value.arrayBuffer());
  const mime = sniffImage(bytes);
  if (!mime) throw new RepoError("bad type", "Solo podemos guardar imágenes JPG, PNG o WebP.");
  return { bytes, mime, kind };
}

async function clientKey(prefix: string) {
  const h = await headers();
  return `${prefix}:${h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local"}`;
}

// ---------------------------------------------------------------- Notas

/** `draft`: the save failed, but this note already exists with these images. */
export type SaveNoteResult = ActionResult<{ id: string; scheduled: boolean; imageIds: string[] }> & {
  draft?: { id: string; imageIds: string[] };
};

export async function saveNoteAction(formData: FormData): Promise<SaveNoteResult> {
  let draft: SaveNoteResult["draft"];
  const result = await run(async () => {
    const raw = JSON.parse(String(formData.get("payload") ?? "{}"));
    const input = noteInputSchema.parse(raw);
    const files = (await Promise.all([readImage(formData.get("photo"), "photo"), readImage(formData.get("drawing"), "drawing")]))
      .filter((f): f is UploadFile => f !== null);
    const repo = await getRepo();
    try {
      const { id, deliveredAt, imageIds } = await repo.saveNote(input, files);
      return { id, scheduled: Boolean(deliveredAt && new Date(deliveredAt) > new Date()), imageIds };
    } catch (e) {
      if (e instanceof PartialSaveError) draft = { id: e.noteId, imageIds: e.imageIds };
      throw e;
    }
  }, SAVE_FAILED);
  return draft && !result.ok ? { ...result, draft } : result;
}

export async function removeDraftImageAction(noteId: string, imageId: string) {
  return run(async () => {
    await (await getRepo()).removeDraftImage(uuid.parse(noteId), uuid.parse(imageId));
    return {};
  }, "No pudimos quitar la imagen. Inténtalo nuevamente.");
}

/** Editar el texto y el enlace de una notica propia que ya llegó. */
export async function editNoteAction(input: unknown): Promise<ActionResult<{ editedAt: string | null }>> {
  return run(async () => {
    const parsed = noteEditSchema.parse(input);
    return (await getRepo()).editNote(parsed);
  }, "No pudimos guardar los cambios. Tu texto sigue aquí, inténtalo nuevamente.");
}

export async function deleteNoteAction(id: string) {
  return run(async () => { await (await getRepo()).deleteNote(uuid.parse(id)); return {}; });
}

export async function archiveNoteAction(id: string, archived: boolean) {
  return run(async () => { await (await getRepo()).setArchived(uuid.parse(id), Boolean(archived)); return {}; });
}

/**
 * Abrir una notica recibida: guarda la lectura (ahí aparece el visto para quien
 * la escribió) y la pantalla vuelve ya con el contenido.
 */
export async function openNoteAction(id: string) {
  return run(async () => { await (await getRepo()).markRead(uuid.parse(id)); return {}; }, "No pudimos abrirla. Inténtalo nuevamente.");
}

export async function reactAction(id: string, reaction: string | null) {
  return run(async () => { await (await getRepo()).setReaction(uuid.parse(id), noteReactionSchema.parse(reaction)); return {}; });
}

export async function favoriteAction(id: string, favorite: boolean) {
  return run(async () => { await (await getRepo()).setFavorite(uuid.parse(id), Boolean(favorite)); return {}; });
}

export async function nudgeAction(spaceId: string) {
  return run(async () => { await (await getRepo()).sendNudge(uuid.parse(spaceId)); return {}; });
}

// ------------------------------------------------------ Recuerdos y planes

export async function createMemoryAction(formData: FormData) {
  return run(async () => {
    const input = memorySchema.parse({
      spaceId: formData.get("spaceId") ?? "",
      title: formData.get("title") ?? "",
      description: formData.get("description") || null,
      anecdote: formData.get("anecdote") || null,
      memoryDate: formData.get("memoryDate") || null,
      songUrl: formData.get("songUrl") || null,
      noteId: formData.get("noteId") || null,
    });
    const photo = await readImage(formData.get("photo"), "photo");
    const { id } = await (await getRepo()).createMemory({ ...input, photo });
    return { id };
  }, "No pudimos guardar el recuerdo. Inténtalo nuevamente.");
}

export async function deleteMemoryAction(id: string) {
  return run(async () => { await (await getRepo()).deleteMemory(uuid.parse(id)); return {}; });
}

export async function addPlanAction(spaceId: string, description: string) {
  return run(async () => { await (await getRepo()).addPlan(uuid.parse(spaceId), planSchema.parse(description)); return {}; });
}

export async function togglePlanAction(id: string, done: boolean) {
  return run(async () => { await (await getRepo()).setPlanDone(uuid.parse(id), Boolean(done)); return {}; });
}

export async function deletePlanAction(id: string) {
  return run(async () => { await (await getRepo()).deletePlan(uuid.parse(id)); return {}; });
}

// ------------------------------------------------------ Nuestra playlist

/**
 * Dedicar una canción de YouTube o Spotify, con un mensaje corto. Se ve al
 * instante en la playlist de las dos personas. Sin aviso push (por ahora).
 */
export async function dedicateSongAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const parsed = dedicationSchema.parse(input);
    if (!rateLimit(await clientKey("dedicar"), 30, 60 * 60 * 1000)) throw new RepoError("rate", "Demasiadas canciones seguidas. Intenta en un rato.");
    return (await getRepo()).createDedication(parsed);
  }, "No pudimos guardar la canción. Inténtalo nuevamente.");
}

export async function deleteDedicationAction(id: string) {
  return run(async () => { await (await getRepo()).deleteDedication(uuid.parse(id)); return {}; });
}

async function limitSongResponses() {
  if (!rateLimit(await clientKey("respuesta"), 300, 60 * 60 * 1000)) throw new RepoError("rate", "Demasiados cambios seguidos. Intenta en un rato.");
}

export async function setSongReactionAction(song: unknown, reaction: string | null) {
  return run(async () => {
    const target = songTargetSchema.parse(song);
    const next = songReactionSchema.parse(reaction);
    await limitSongResponses();
    await (await getRepo()).setSongReaction(target, next);
    return {};
  }, "No pudimos guardar tu reacción. Inténtalo nuevamente.");
}

/** An empty or null value removes the comment. */
export async function setSongCommentAction(song: unknown, comment: string | null) {
  return run(async () => {
    const target = songTargetSchema.parse(song);
    const next = songCommentSchema.parse(comment);
    await limitSongResponses();
    await (await getRepo()).setSongComment(target, next);
    return {};
  }, "No pudimos guardar tu comentario. Lo que escribiste sigue aquí, inténtalo nuevamente.");
}

/**
 * Play was tapped. Nothing is revalidated (the player is not interrupted) and no
 * error is reported: it is a detail, not something the person asked to save.
 */
export async function markSongHeardAction(song: unknown): Promise<void> {
  const target = songTargetSchema.safeParse(song);
  if (!target.success) return;
  try {
    await (await getRepo()).markSongHeard(target.data);
  } catch (e) {
    console.error("[noticas] action error", (e as Error)?.name ?? "unknown");
  }
}

/** The playlist was seen: whatever was pending up to `checkedAt` no longer is. */
export async function markPlaylistSeenAction(spaceId: string, checkedAt: string) {
  return run(async () => {
    await (await getRepo()).markPlaylistSeen(uuid.parse(spaceId), z.iso.datetime({ offset: true }).parse(checkedAt));
    return {};
  });
}

// ------------------------------------------------------- Compromisos

/**
 * Escribir sobre un compromiso puede fallar porque la otra persona lo cambió,
 * lo firmó o lo retiró: entonces también se repinta, para que se vea lo actual.
 */
async function onCommitment(fn: () => Promise<object>, fallback: string): Promise<ActionResult> {
  const result = await run(fn, fallback);
  if (!result.ok) revalidatePath("/", "layout");
  return result;
}

export async function proposeCommitmentAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const parsed = commitmentSchema.parse(input);
    if (!rateLimit(await clientKey("compromiso"), 30, 60 * 60 * 1000)) throw new RepoError("rate", "Demasiados compromisos seguidos. Intenta en un rato.");
    return (await getRepo()).proposeCommitment(parsed);
  }, "No pudimos guardar el compromiso. Inténtalo nuevamente.");
}

export async function editCommitmentAction(input: unknown) {
  return onCommitment(async () => { await (await getRepo()).editCommitment(commitmentEditSchema.parse(input)); return {}; },
    "No pudimos guardar los cambios. Inténtalo nuevamente.");
}

export async function withdrawCommitmentAction(id: string) {
  return onCommitment(async () => { await (await getRepo()).withdrawCommitment(uuid.parse(id)); return {}; }, GENERIC);
}

export async function requestCommitmentChangeAction(input: unknown) {
  return onCommitment(async () => {
    const { id, revision, message } = commitmentChangeSchema.parse(input);
    await (await getRepo()).requestCommitmentChange(id, revision, message);
    return {};
  }, "No pudimos enviar el mensaje. Inténtalo nuevamente.");
}

/** `revision` es la versión que quien firma tenía a la vista: si cambió, no se firma. */
export async function signCommitmentAction(input: unknown) {
  return onCommitment(async () => {
    const { id, revision } = commitmentSignSchema.parse(input);
    await (await getRepo()).signCommitment(id, revision);
    return {};
  }, "No pudimos firmar. Inténtalo nuevamente.");
}

// ---------------------------------------------------------- Nosotros

/** Guarda una parte de la ficha propia. */
export async function saveProfileCardAction(input: unknown) {
  return run(async () => { await (await getRepo()).saveProfileCard(profileCardSchema.parse(input)); return {}; },
    "No pudimos guardar. Lo que escribiste sigue aquí, inténtalo nuevamente.");
}

// ------------------------------------------------------------- Avisos

/**
 * Marca un aviso como visto. Sin revalidar: el diálogo ya se cerró y no hay
 * nada que repintar; si falla, saldrá de nuevo en otra carga.
 */
export async function markAnnouncementSeenAction(id: string): Promise<{ ok: boolean }> {
  try {
    await (await getRepo()).markAnnouncementSeen(uuid.parse(id));
    return { ok: true };
  } catch (e) {
    console.error("[noticas] announcement seen error", (e as Error)?.name ?? "unknown");
    return { ok: false };
  }
}

// ------------------------------------------------------------- Perfil

const prefsSchema = z.object({ newNotes: z.boolean(), reactions: z.boolean(), surprises: z.boolean(), thinkingOfYou: z.boolean() });

export async function setSignatureAction(path: string | null) {
  return run(async () => {
    if (path === null) { await (await getRepo()).setSignature(null); return {}; }
    if (typeof path !== "string" || path.length > 12000) throw new RepoError("bad", "Esa firma es muy larga. Intenta con un trazo más sencillo.");
    const clean = cleanSignaturePath(path);
    if (!clean) throw new RepoError("bad", "No pudimos leer tu firma. Intenta dibujarla otra vez.");
    await (await getRepo()).setSignature(clean);
    return {};
  });
}

/** Preferencias del dispositivo: se guardan en una cookie, no en la base. */
export async function setSensoryAction(prefs: unknown) {
  const clean = parseSensory(JSON.stringify(prefs ?? {}));
  const jar = await cookies();
  jar.set(SENSORY_COOKIE, JSON.stringify(clean), {
    httpOnly: false, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 400,
  });
  revalidatePath("/", "layout");
  return { ok: true as const };
}

// ---------------------------------------------------------------- Vales

export async function giveVoucherAction(spaceId: string, input: unknown) {
  return run(async () => {
    if (!rateLimit(await clientKey("vale"), 20, 60 * 60 * 1000)) throw new RepoError("rate", "Demasiados vales seguidos. Intenta en un rato.");
    await (await getRepo()).giveVoucher(uuid.parse(spaceId), voucherSchema.parse(input));
    return {};
  });
}

export async function redeemVoucherAction(id: string) {
  return run(async () => { await (await getRepo()).useVoucher(uuid.parse(id)); return {}; });
}

export async function withdrawVoucherAction(id: string) {
  return run(async () => { await (await getRepo()).withdrawVoucher(uuid.parse(id)); return {}; });
}

export async function updatePreferencesAction(prefs: unknown) {
  return run(async () => { await (await getRepo()).updatePreferences(prefsSchema.parse(prefs)); return {}; });
}

export async function updateProfileAction(displayName: string, handwriting: boolean) {
  return run(async () => {
    await (await getRepo()).updateProfile({ displayName: displayNameSchema.parse(displayName), handwriting: Boolean(handwriting) });
    return {};
  });
}

/** Si la otra persona ve cuándo lees sus noticas (y tú cuándo lee las tuyas). */
export async function setShareReadsAction(share: boolean) {
  return run(async () => { await (await getRepo()).setShareReads(Boolean(share)); return {}; });
}

const pushSchema = z.object({
  endpoint: z.string().refine(isPushEndpoint, "No reconocemos el servicio de avisos de este navegador."),
  keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
});

export async function savePushSubscriptionAction(sub: unknown) {
  return run(async () => {
    const s = pushSchema.parse(sub);
    if (isPreviewMode()) return {};
    const repo = await getRepo();
    const v = await repo.getViewer();
    if (!v) throw new RepoError("auth", "Tu sesión expiró.");
    const sb = await createSupabaseServerClient();
    const { error } = await sb.from("push_subscriptions").upsert(
      { user_id: v.me.id, endpoint: s.endpoint, p256dh: s.keys.p256dh, auth: s.keys.auth },
      { onConflict: "endpoint" },
    );
    if (error) throw new RepoError(error.message, "No pudimos activar las notificaciones.");
    return {};
  });
}

export async function removePushSubscriptionAction(endpoint: string) {
  return run(async () => {
    if (isPreviewMode()) return {};
    const sb = await createSupabaseServerClient();
    await sb.from("push_subscriptions").delete().eq("endpoint", z.url().parse(endpoint));
    return {};
  });
}

// ------------------------------------------------- Espacios e invitaciones

/** Crea un espacio, lo deja activo y devuelve su primera invitación. */
export async function createSpaceAction(): Promise<ActionResult<{ invitation: Invitation | null; spaceId: string }>> {
  return run(async () => {
    const repo = await getRepo();
    const { spaceId } = await repo.createSpace();
    await setActiveSpace(spaceId);
    // Si la invitación falla, el espacio ya existe: se puede crear desde Inicio.
    const invitation = await repo.createInvitation(spaceId).catch(() => null);
    return { spaceId, invitation };
  }, "No pudimos crear tu espacio. Inténtalo nuevamente.");
}

export async function createInvitationAction(spaceId: string): Promise<ActionResult<{ invitation: Invitation }>> {
  return run(async () => ({ invitation: await (await getRepo()).createInvitation(uuid.parse(spaceId)) }),
    "No pudimos crear la invitación. Inténtalo nuevamente.");
}

/** Cambia de espacio. Solo entre los propios y hacia destinos fijos. */
export async function switchSpaceAction(formData: FormData) {
  const repo = await getRepo();
  const viewer = await repo.getViewer();
  const spaceId = uuid.safeParse(formData.get("spaceId"));
  if (!viewer || !spaceId.success || !viewer.spaces.some((s) => s.id === spaceId.data)) redirect("/inicio");
  await setActiveSpace(spaceId.data);
  // Desde /unirme, cuando la persona ya era parte del espacio invitado.
  if (formData.get("olvidar") === "invitacion") await forgetInvite();
  revalidatePath("/", "layout");
  const note = uuid.safeParse(formData.get("nota"));
  redirect(note.success ? `/notica/${note.data}` : spaceDestination(String(formData.get("a") ?? "")));
}

/** «Tengo un código»: lo recuerda y lleva a la confirmación; no une a nadie. */
export async function enterCodeAction(raw: string): Promise<ActionResult> {
  const code = normalizeInviteCode(raw);
  if (!code) return { ok: false, error: "Ese código no parece completo. Son 12 letras y números." };
  await rememberInvite(code);
  redirect("/unirme");
}

/**
 * Acepta exactamente la invitación que se vio en pantalla: el código viaja con
 * el botón, no se toma de la cookie (otra pestaña pudo cambiarla).
 */
export async function acceptInvitationAction(shown: string): Promise<ActionResult> {
  const code = normalizeInviteCode(String(shown));
  if (!code) return { ok: false, error: "Esa invitación ya no sirve. Pide una nueva." };
  const result = await run(async () => {
    const { spaceId } = await (await getRepo()).acceptInvitation(code);
    await setActiveSpace(spaceId);
    if ((await readPendingInvite()) === code) await forgetInvite();
    return {};
  }, "No pudimos unirte a ese espacio. Inténtalo nuevamente.");
  if (!result.ok) return result;
  redirect("/inicio");
}

export async function dismissInvitationAction() {
  await forgetInvite();
  redirect("/inicio");
}

// -------------------------------------- Pausar, ocultar y borrar espacios

type SpaceOp = "pauseSpace" | "resumeSpace" | "hideSpace" | "requestSpaceDeletion" | "approveSpaceDeletion" | "cancelSpaceDeletion";

// La base comprueba que quien llama sea parte de ese espacio.
function manageSpace(op: SpaceOp, spaceId: string) {
  return run(async () => { await (await getRepo())[op](uuid.parse(spaceId)); return {}; });
}

export async function pauseSpaceAction(spaceId: string) { return manageSpace("pauseSpace", spaceId); }
export async function resumeSpaceAction(spaceId: string) { return manageSpace("resumeSpace", spaceId); }
export async function hideSpaceAction(spaceId: string) { return manageSpace("hideSpace", spaceId); }
export async function requestSpaceDeletionAction(spaceId: string) { return manageSpace("requestSpaceDeletion", spaceId); }
export async function approveSpaceDeletionAction(spaceId: string) { return manageSpace("approveSpaceDeletion", spaceId); }
export async function cancelSpaceDeletionAction(spaceId: string) { return manageSpace("cancelSpaceDeletion", spaceId); }

export async function unhideSpaceAction(spaceId: string) {
  return run(async () => {
    const id = uuid.parse(spaceId);
    await (await getRepo()).unhideSpace(id);
    await setActiveSpace(id);
    return {};
  });
}

/** «Seguir en este espacio» desde una pestaña que quedó atrás. */
export async function stayInSpaceAction(spaceId: string): Promise<ActionResult> {
  const viewer = await (await getRepo()).getViewer();
  const id = uuid.safeParse(spaceId);
  if (!id.success || !viewer?.spaces.some((s) => s.id === id.data)) return { ok: false, error: "Ese espacio ya no está en tu lista." };
  await setActiveSpace(id.data);
  return { ok: true };
}

export async function scheduleAccountDeletionAction(confirmation: string): Promise<ActionResult> {
  if (String(confirmation).trim().toLowerCase() !== "borrar") return { ok: false, error: "Escribe «borrar» para confirmar." };
  return run(async () => { await (await getRepo()).scheduleAccountDeletion(); return {}; });
}

export async function cancelAccountDeletionAction() {
  return run(async () => { await (await getRepo()).cancelAccountDeletion(); return {}; });
}

// ------------------------------------------------------- Autenticación

const emailSchema = z.email("Revisa el correo, parece incompleto.").max(254).transform((v) => v.trim().toLowerCase());

/** Envía un código de un solo uso a una cuenta que ya existe. Nunca crea usuarios. */
export async function sendCodeAction(email: string): Promise<ActionResult> {
  if (isPreviewMode()) return { ok: false, error: "En la vista previa se entra con los botones de abajo." };
  if (!emailLoginEnabled) return { ok: false, error: "La entrada por correo no está disponible. Usa Google." };
  const parsed = emailSchema.safeParse(email);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  if (!rateLimit(await clientKey("otp"), 5, 15 * 60e3)) return { ok: false, error: "Ya pediste varios códigos. Espera unos minutos." };
  const sb = await createSupabaseServerClient();
  const { error } = await sb.auth.signInWithOtp({ email: parsed.data, options: { shouldCreateUser: false } });
  // Misma respuesta exista o no la cuenta, para no revelar quién usa Noticas.
  if (error && error.status !== 422 && error.status !== 400) console.error("[noticas] otp error", error.status);
  return { ok: true };
}

export async function verifyCodeAction(email: string, code: string): Promise<ActionResult> {
  if (isPreviewMode() || !emailLoginEnabled) return { ok: false, error: "La entrada por correo no está disponible." };
  const parsedEmail = emailSchema.safeParse(email);
  const parsedCode = z.string().regex(/^\d{6,10}$/).safeParse(code.trim());
  if (!parsedEmail.success || !parsedCode.success) return { ok: false, error: "Ese código no parece correcto." };
  if (!rateLimit(await clientKey("verify"), 10, 15 * 60e3)) return { ok: false, error: "Demasiados intentos. Espera unos minutos." };
  const sb = await createSupabaseServerClient();
  const { error } = await sb.auth.verifyOtp({ email: parsedEmail.data, token: parsedCode.data, type: "email" });
  if (error) return { ok: false, error: "Ese código no funcionó o ya expiró. Pide uno nuevo." };
  redirect(await afterSignInPath());
}

export async function previewSignInAction(who: string) {
  if (!isPreviewMode()) return;
  const { PREVIEW_COOKIE } = await import("@/lib/data/preview-repo");
  const value = z.enum(["ivan", "laura", "extrano"]).parse(who);
  (await cookies()).set(PREVIEW_COOKIE, value, { httpOnly: true, sameSite: "lax", path: "/" });
  redirect(await afterSignInPath());
}

async function endSession() {
  if (isPreviewMode()) {
    const { PREVIEW_COOKIE } = await import("@/lib/data/preview-repo");
    (await cookies()).delete(PREVIEW_COOKIE);
  } else {
    const sb = await createSupabaseServerClient();
    await sb.auth.signOut();
  }
  await clearActiveSpace();
}

export async function signOutAction() {
  await endSession();
  await forgetInvite();
  redirect("/");
}

/** Salir para entrar con otra cuenta, conservando la invitación pendiente. */
export async function switchAccountAction() {
  await endSession();
  redirect("/entrar");
}
