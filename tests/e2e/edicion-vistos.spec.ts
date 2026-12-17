import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { newSession, noHorizontalOverflow, openClosedNote, resetData, writeNote } from "./helpers";

// Editar una notica ya entregada y el visto discreto para quien la escribió.
// Las reglas (quién puede, columnas, privacidad) se imponen en la base y se
// prueban en `npm run test:db`; aquí se prueba lo que ve cada persona.

test.beforeEach(async ({ page }) => {
  await resetData(page);
});

// El mes abreviado tiene 3 o 4 letras según el ICU («sep» / «sept») y el año
// solo aparece si no es el actual (p. ej. una lectura de hace dos días el 1 de enero).
const STAMP = String.raw`\d{1,2} [a-zñ]{3,4}( \d{4})?, \d{1,2}:\d{2} [ap]\. m\.`;
const SEEN = new RegExp(`^Vista el ${STAMP}$`);
const EDITED = new RegExp(`^Editada el ${STAMP}$`);

async function newestSentId(page: Page) {
  await page.goto("/noticas?ver=enviadas");
  await page.getByTestId("note-card").first().click();
  await page.waitForURL(/\/notica\//);
  return page.url().split("/notica/")[1];
}

async function toggleShare(page: Page) {
  await page.goto("/perfil");
  await page.getByTestId("pref-share-reads").locator("xpath=..").click();
  await expect(page.getByText("Listo, quedó guardado.")).toBeVisible();
}

/** Espera a que terminen las animaciones finitas (la apertura del papel) en vez de dormir un rato fijo. */
async function settle(page: Page) {
  await page.evaluate(async () => {
    const finite = document.getAnimations().filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime ?? 0));
    await Promise.allSettled(finite.map((a) => a.finished));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });
}

/** Una persona abrió la notica: ya no figura «sin abrir» en sus recibidas (la lectura quedó guardada). */
async function expectOpened(page: Page, text: string) {
  await expect(async () => {
    await page.goto("/noticas?ver=recibidas");
    const card = page.getByTestId("note-card").filter({ hasText: text });
    await expect(card).toBeVisible({ timeout: 1000 });
    await expect(card).not.toHaveAttribute("aria-label", /sin abrir/, { timeout: 1000 });
  }).toPass({ timeout: 10_000 });
}

async function expectNoSeriousViolations(page: Page) {
  await settle(page);
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  const serious = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(serious.map((v) => `${page.url()}: ${v.id} (${v.nodes.length})`)).toEqual([]);
}

test("editar: validación en el sitio, cancelar no cambia nada y guardar deja la marca «editada»", async ({ browser }) => {
  const ivan = await newSession(browser, "ivan");
  await writeNote(ivan.page, "Primera versión");
  const id = await newestSentId(ivan.page);
  await expect(ivan.page.getByTestId("edited-mark")).toHaveCount(0);

  await ivan.page.getByTestId("edit-note").click();
  await expect(ivan.page).toHaveURL(new RegExp(`/notica/${id}$`));
  await expect(ivan.page.getByTestId("edit-content")).toHaveValue("Primera versión");
  // Al abrir el editor el foco va al texto.
  await expect(ivan.page.getByTestId("edit-content")).toBeFocused();
  await noHorizontalOverflow(ivan.page);
  await expectNoSeriousViolations(ivan.page);

  // Errores claros, sin diálogos del navegador.
  let dialogs = 0;
  ivan.page.on("dialog", (d) => { dialogs += 1; void d.dismiss(); });
  await ivan.page.getByTestId("edit-content").fill("   ");
  await ivan.page.getByTestId("save-edit").click();
  await expect(ivan.page.getByTestId("edit-error")).toContainText("Escribe algo antes de guardar");
  await ivan.page.getByTestId("edit-content").fill("Versión corregida");
  await ivan.page.getByTestId("edit-music").fill("http://ejemplo.test/cancion");
  await expect(ivan.page.getByTestId("link-problem")).toHaveText("Ese enlace usa http://. Debe empezar por https://");
  await ivan.page.getByTestId("save-edit").click();
  await expect(ivan.page.getByTestId("edit-error")).toHaveText("Ese enlace usa http://. Debe empezar por https://");

  // Cancelar deja la notica como estaba.
  await ivan.page.getByTestId("cancel-edit").click();
  await expect(ivan.page.getByTestId("inline-editor")).toHaveCount(0);
  await expect(ivan.page.getByTestId("edit-note")).toBeFocused();
  await expect(ivan.page.getByTestId("note-sheet")).toContainText("Primera versión");
  await expect(ivan.page.getByTestId("edited-mark")).toHaveCount(0);

  // Guardar de verdad.
  await ivan.page.getByTestId("edit-note").click();
  await ivan.page.getByTestId("edit-content").fill("Versión corregida");
  await ivan.page.getByTestId("edit-music").fill("https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC");
  await ivan.page.getByTestId("save-edit").click();
  await expect(ivan.page.getByTestId("inline-editor")).toHaveCount(0);
  await expect(ivan.page.getByTestId("edit-note")).toBeFocused();
  await expect(ivan.page.getByTestId("note-sheet")).toContainText("Versión corregida");
  // Un enlace de Spotify con id válido se ve como tarjeta (la prueba de la tarjeta está en cancion.spec.ts).
  await expect(ivan.page.getByTestId("song-preview").getByRole("link", { name: "Abrir en Spotify" })).toHaveAttribute("href", "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC");
  await expect(ivan.page.getByTestId("edited-mark")).toContainText("editada");
  // Para lectores de pantalla se dice una sola vez, con la fecha.
  await expect(ivan.page.getByTestId("edited-mark").locator(".visually-hidden")).toHaveText(EDITED);
  await expect(ivan.page.getByTestId("edited-mark").locator("[aria-hidden=true]")).toHaveText("· editada");
  await expect(ivan.page.getByTestId("edited-mark")).toHaveAttribute("title", EDITED);

  expect(dialogs).toBe(0);

  // La otra persona la ve igual, con la marca apenas visible y sin poder editar.
  const laura = await newSession(browser, "laura");
  await laura.page.goto(`/notica/${id}`);
  await openClosedNote(laura.page);
  await expect(laura.page.getByTestId("note-sheet")).toContainText("Versión corregida");
  await expect(laura.page.getByTestId("edited-mark")).toContainText("editada");
  await expect(laura.page.getByTestId("edited-mark")).toHaveAttribute("title", EDITED);
  await expect(laura.page.getByTestId("edit-note")).toHaveCount(0);
  await expectNoSeriousViolations(laura.page);

  // El editor completo ya no sirve para lo entregado: lleva a la notica.
  await ivan.page.goto(`/escribir?editar=${id}`);
  await expect(ivan.page).toHaveURL(new RegExp(`/notica/${id}$`));
  await ivan.ctx.close();
  await laura.ctx.close();
});

test("editar: en pausa no se guarda y el botón desaparece", async ({ browser }) => {
  const ivan = await newSession(browser, "ivan");
  const laura = await newSession(browser, "laura");
  await writeNote(ivan.page, "Antes de la pausa");
  const id = await newestSentId(ivan.page);
  await ivan.page.getByTestId("edit-note").click();
  await ivan.page.getByTestId("edit-content").fill("Durante la pausa");

  await laura.page.goto("/perfil");
  await laura.page.getByTestId("pause-space").click();
  await laura.page.getByTestId("confirm-space").click();
  await expect(laura.page.getByTestId("resume-space")).toBeVisible();

  await ivan.page.getByTestId("save-edit").click();
  await expect(ivan.page.getByTestId("edit-error")).toContainText("pausa");
  await expect(ivan.page.getByTestId("edit-content")).toHaveValue("Durante la pausa");
  await ivan.page.goto(`/notica/${id}`);
  await expect(ivan.page.getByTestId("note-sheet")).toContainText("Antes de la pausa");
  await expect(ivan.page.getByTestId("edit-note")).toHaveCount(0);
  await ivan.ctx.close();
  await laura.ctx.close();
});

test("visto: «enviada» hasta que la otra persona abre; después «vista» con la hora solo en el título", async ({ browser }) => {
  const ivan = await newSession(browser, "ivan");
  const laura = await newSession(browser, "laura");
  await writeNote(ivan.page, "Una notica para ver si llega");

  // Enviadas: un solo visto, sin color de acento y con nombre accesible.
  await ivan.page.goto("/noticas?ver=enviadas");
  const card = ivan.page.getByTestId("note-card").filter({ hasText: "Una notica para ver si llega" });
  const mark = card.getByTestId("read-receipt");
  await expect(mark).toHaveAttribute("data-state", "sent");
  await expect(mark).toHaveAttribute("aria-label", "Enviada");
  await expect(card).toHaveAttribute("aria-label", /, enviada$/);
  expect((await mark.boundingBox())!.height).toBeLessThanOrEqual(16);
  await noHorizontalOverflow(ivan.page);

  // Lo que escribió la otra persona no lleva marca de lectura.
  await ivan.page.goto("/noticas?ver=recibidas");
  await expect(ivan.page.getByTestId("read-receipt")).toHaveCount(0);

  // Laura la abre.
  const id = await newestSentId(ivan.page);
  await expect(ivan.page.getByTestId("read-receipt")).toHaveAttribute("data-state", "sent");
  await laura.page.goto(`/notica/${id}`);
  await openClosedNote(laura.page);
  await expect(laura.page.getByTestId("note-sheet")).toContainText("Una notica para ver si llega");
  await expect(laura.page.getByTestId("read-receipt")).toHaveCount(0);

  await expect(async () => {
    await ivan.page.goto("/noticas?ver=enviadas");
    await expect(card.getByTestId("read-receipt")).toHaveAttribute("data-state", "seen", { timeout: 1000 });
  }).toPass({ timeout: 10_000 });
  await expect(card.getByTestId("read-receipt")).toHaveAttribute("aria-label", SEEN);
  await expect(card.getByTestId("read-receipt")).toHaveAttribute("title", SEEN);
  await expect(card).not.toContainText("Vista el");

  // En la notica y en el inicio, para quien la escribió.
  await ivan.page.goto(`/notica/${id}`);
  await expect(ivan.page.getByTestId("read-receipt")).toHaveAttribute("data-state", "seen");
  await expect(ivan.page.getByTestId("read-receipt")).toHaveAttribute("aria-label", SEEN);
  await ivan.page.goto("/inicio");
  await expect(ivan.page.getByTestId("note-card").filter({ hasText: "Una notica para ver si llega" }).getByTestId("read-receipt")).toHaveAttribute("data-state", "seen");
  await expectNoSeriousViolations(ivan.page);
  await ivan.ctx.close();
  await laura.ctx.close();
});

test("visto: lo programado y los borradores no muestran nada", async ({ browser }) => {
  const ivan = await newSession(browser, "ivan");
  await ivan.page.goto("/noticas?ver=enviadas");
  // En los datos de ejemplo hay una programada de Iván: sin marca.
  const scheduled = ivan.page.getByTestId("note-card").filter({ hasText: "Buenos días. Que hoy sea un día suavecito." });
  await expect(scheduled).toBeVisible();
  await expect(scheduled.getByTestId("read-receipt")).toHaveCount(0);
  // La primera de Iván ya la abrió Laura: se ve como vista.
  const opened = ivan.page.getByTestId("note-card").filter({ hasText: "Vi este café en la esquina" });
  await expect(opened.getByTestId("read-receipt")).toHaveAttribute("data-state", "seen");
  await ivan.page.goto("/noticas?ver=borradores");
  await expect(ivan.page.getByTestId("read-receipt")).toHaveCount(0);
  await ivan.ctx.close();
});

test("visto: quien apaga «Que vean cuando leo» ni ve ni es visto", async ({ browser }) => {
  const ivan = await newSession(browser, "ivan");
  const laura = await newSession(browser, "laura");

  // Laura lo apaga antes de leer.
  await laura.page.goto("/perfil");
  await expect(laura.page.getByTestId("pref-share-reads")).toBeChecked();
  // El texto no promete que apagarlo sea invisible: dice qué se garantiza.
  await expect(laura.page.getByText("tú tampoco verás cuándo lee las tuyas")).toBeVisible();
  await expect(laura.page.getByText("quizá note que lo apagaste")).toBeVisible();
  await toggleShare(laura.page);
  await laura.page.reload();
  await expect(laura.page.getByTestId("pref-share-reads")).not.toBeChecked();

  await writeNote(ivan.page, "De Iván para Laura");
  await writeNote(laura.page, "De Laura para Iván");
  const toLaura = await newestSentId(ivan.page);
  const toIvan = await newestSentId(laura.page);
  await laura.page.goto(`/notica/${toLaura}`);
  await openClosedNote(laura.page);
  await expect(laura.page.getByTestId("note-sheet")).toContainText("De Iván para Laura");
  await ivan.page.goto(`/notica/${toIvan}`);
  await openClosedNote(ivan.page);
  await expect(ivan.page.getByTestId("note-sheet")).toContainText("De Laura para Iván");
  // Esperamos a que las dos lecturas queden guardadas antes de mirar el visto.
  await expectOpened(laura.page, "De Iván para Laura");
  await expectOpened(ivan.page, "De Laura para Iván");

  // Iván no ve que Laura leyó, aunque ella sí; Laura tampoco ve que él leyó.
  await ivan.page.goto(`/notica/${toLaura}`);
  await expect(ivan.page.getByTestId("read-receipt")).toHaveAttribute("data-state", "sent");
  await laura.page.goto(`/notica/${toIvan}`);
  await expect(laura.page.getByTestId("read-receipt")).toHaveAttribute("data-state", "sent");

  // Al volver a compartir NO se destapa lo que Laura leyó mientras estaba
  // apagado: el permiso se fijó al leer. Lo que Iván leyó compartiendo sí se
  // ve, porque ahora las dos personas comparten.
  await toggleShare(laura.page);
  await ivan.page.goto(`/notica/${toLaura}`);
  await expect(ivan.page.getByTestId("read-receipt")).toHaveAttribute("data-state", "sent");
  await laura.page.goto(`/notica/${toIvan}`);
  await expect(laura.page.getByTestId("read-receipt")).toHaveAttribute("data-state", "seen");

  // Lo que Laura lea de ahora en adelante, compartiendo, sí se ve.
  await writeNote(ivan.page, "Otra de Iván para Laura");
  const later = await newestSentId(ivan.page);
  await laura.page.goto(`/notica/${later}`);
  await openClosedNote(laura.page);
  await expect(laura.page.getByTestId("note-sheet")).toContainText("Otra de Iván para Laura");
  await expectOpened(laura.page, "Otra de Iván para Laura");
  await ivan.page.goto(`/notica/${later}`);
  await expect(ivan.page.getByTestId("read-receipt")).toHaveAttribute("data-state", "seen");
  // …y la de antes sigue oculta.
  await ivan.page.goto(`/notica/${toLaura}`);
  await expect(ivan.page.getByTestId("read-receipt")).toHaveAttribute("data-state", "sent");
  await ivan.ctx.close();
  await laura.ctx.close();
});
