import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { newSession, noHorizontalOverflow, openClosedNote, openCorners, resetData, signIn } from "./helpers";

// «Tienes pendiente», el número de «Rincones» y los contadores de «Pensé en ti».
// En el ejemplo, a Iván le esperan una notica y un compromiso; a Laura, tres
// noticas (la programada todavía no cuenta) y ningún compromiso.

// Alguna prueba retiene peticiones, y en WebKit `page.route` no ve las de una
// página controlada por el service worker.
test.use({ serviceWorkers: "block" });

test.beforeEach(async ({ page }) => {
  await resetData(page);
});

const badges = (page: Page) => page.getByTestId("pending-badge");
const corners = (page: Page) => page.getByTestId("corners-open");
const tab = (page: Page, name: string) => page.getByTestId("bottom-nav").getByRole("link", { name });
/** Sin sincronización, como con Supabase para los compromisos: nada repinta solo. */
const freeze = (page: Page) => page.route("**/api/preview/version", (route) => route.abort());

/** Antes de hidratar el toque se pierde: se insiste hasta que abra. */
async function openWith(page: Page, button: ReturnType<Page["getByTestId"]>, shows: ReturnType<Page["getByTestId"]>) {
  await expect(async () => {
    if (await button.isVisible()) await button.click({ timeout: 1000 });
    await expect(shows).toBeVisible({ timeout: 3000 });
  }).toPass({ timeout: 15_000 });
}

async function propose(page: Page, title: string) {
  await page.goto("/compromisos");
  await openWith(page, page.getByTestId("commitment-new"), page.getByTestId("commitment-form"));
  await page.getByTestId("commitment-title").fill(title);
  await page.getByTestId("commitment-save").click();
  await expect(page.getByTestId("pending-commitment").filter({ hasText: title })).toBeVisible();
}

test("la tarjeta muestra lo pendiente y cada cosa se limpia al resolverla, sin recargar", async ({ page }) => {
  await freeze(page);
  await signIn(page, "ivan");
  const card = page.getByTestId("pending-card");
  await expect(card.getByRole("heading", { name: "Tienes pendiente" })).toBeVisible();
  await expect(card.getByRole("link")).toHaveText(["1 notica sin abrir", "1 compromiso espera tu firma"]);
  await expect(page.getByRole("button", { name: /^Rincones\s+1 compromiso pendiente$/ })).toBeVisible();
  await noHorizontalOverflow(page);
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  expect(results.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);

  // Marca de «misma página»: se pierde si algo recarga el documento.
  await page.evaluate(() => { document.body.dataset.same = "si"; });

  await page.getByTestId("pending-notes").click();
  await page.waitForURL(/\/notica\//);
  await openClosedNote(page);
  await page.getByRole("button", { name: "Volver" }).click();
  await page.waitForURL("**/inicio");
  await expect(page.getByTestId("pending-notes")).toHaveCount(0);
  await expect(page.getByTestId("pending-sign")).toBeVisible();

  await page.getByTestId("pending-sign").click();
  await page.waitForURL("**/compromisos");
  const mine = page.getByTestId("pending-commitment").filter({ hasText: "Los domingos" });
  await openWith(page, mine.getByTestId("commitment-sign"), mine.getByTestId("sign-confirm"));
  await mine.getByTestId("sign-confirm-yes").click();
  await expect(mine).toHaveCount(0);
  await expect(badges(page)).toHaveCount(0);

  await tab(page, "Inicio").click();
  await page.waitForURL("**/inicio");
  await expect(card).toHaveCount(0);
  await expect(page.locator("body")).toHaveAttribute("data-same", "si");
});

test("pedir un cambio pasa lo pendiente a la otra persona; lo programado no cuenta", async ({ browser, page }) => {
  await freeze(page);
  await signIn(page, "ivan");
  await page.goto("/compromisos");
  await expect(corners(page).getByTestId("pending-badge")).toBeVisible();
  const theirs = page.getByTestId("pending-commitment").filter({ hasText: "Los domingos" });
  await openWith(page, theirs.getByTestId("commitment-ask"), theirs.getByTestId("change-form"));
  await theirs.getByTestId("change-message").fill("Mejor solo en la cena.");
  await theirs.getByTestId("change-send").click();
  await expect(theirs.getByTestId("commitment-request")).toBeVisible();
  await expect(badges(page)).toHaveCount(0);

  const laura = await newSession(browser, "laura");
  await expect(laura.page.getByTestId("pending-card").getByRole("link")).toHaveText(["2 noticas sin abrir", "Te pidieron un cambio en 1 compromiso"]);
  await expect(corners(laura.page).getByTestId("pending-badge")).toContainText("1 compromiso pendiente");
  await openCorners(laura.page);
  await expect(laura.page.getByTestId("corners-sheet").getByRole("link", { name: /^Compromisos\s+1 compromiso pendiente$/ })).toBeVisible();
  await laura.page.getByTestId("corners-close").click();
  await laura.page.getByTestId("pending-notes").click();
  await laura.page.waitForURL(/\/noticas\?ver=recibidas$/);
  await laura.ctx.close();
});

test("lo que cambia la otra persona se ve al navegar, aunque el layout no se repinte", async ({ browser, page }) => {
  await freeze(page);
  await signIn(page, "ivan");
  await page.goto("/perfil");
  await expect(corners(page).getByTestId("pending-badge")).toContainText("1 compromiso pendiente");

  const laura = await newSession(browser, "laura");
  await propose(laura.page, "Desayunar sin afán");

  await tab(page, "Inicio").click();
  await page.waitForURL("**/inicio");
  await expect(page.getByTestId("pending-sign")).toContainText("2 compromisos esperan tu firma");
  await expect(corners(page).getByTestId("pending-badge")).toContainText("2 compromisos pendientes");

  const mine = laura.page.getByTestId("pending-commitment").filter({ hasText: "Desayunar" });
  await openWith(laura.page, mine.getByTestId("commitment-withdraw"), mine.getByTestId("commitment-withdraw-confirm"));
  await mine.getByTestId("commitment-withdraw-confirm").click();
  await expect(mine).toHaveCount(0);

  await openCorners(page);
  await page.getByTestId("corners-sheet").getByRole("link", { name: "Compromisos" }).click();
  await page.waitForURL("**/compromisos");
  await expect(corners(page).getByTestId("pending-badge")).toContainText("1 compromiso pendiente");
  await laura.ctx.close();
});

test("sin nada pendiente no hay tarjeta ni número", async ({ page }) => {
  await resetData(page, "empty");
  await signIn(page, "ivan");
  await expect(page.getByTestId("greeting")).toBeVisible();
  await expect(page.getByTestId("pending-card")).toHaveCount(0);
  await expect(badges(page)).toHaveCount(0);
});

test("en pausa los compromisos no se cuentan; las noticas sin abrir sí", async ({ browser, page }) => {
  const laura = await newSession(browser, "laura");
  await laura.page.goto("/perfil");
  await laura.page.getByTestId("pause-space").click();
  await laura.page.getByTestId("confirm-space").click();
  await expect(laura.page.getByTestId("resume-space")).toBeVisible();

  await signIn(page, "ivan");
  await expect(page.getByTestId("pending-card").getByRole("link")).toHaveText(["1 notica sin abrir"]);
  await expect(badges(page)).toHaveCount(0);
  await laura.ctx.close();
});

test("en escritorio, el número va en «Rincones» y en «Compromisos»", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, "ivan");
  const side = page.getByRole("navigation", { name: "Principal" });
  await expect(side.getByTestId("pending-badge")).toHaveCount(2);
  await expect(side.getByRole("link", { name: /^Compromisos\s+1 compromiso pendiente$/ })).toBeVisible();
});

test("«Pensé en ti»: hoy en Inicio y en total en Recuerdos, solo lo recibido", async ({ browser, page }) => {
  await resetData(page, "demo", { nudges: { today: 2, before: 3 } });
  await signIn(page, "laura");
  await expect(page.getByTestId("subline")).toHaveText("Iván pensó en ti 2 veces hoy 🤍");
  await page.goto("/recuerdos");
  await expect(page.getByTestId("nudges-total")).toHaveText("Iván ha pensado en ti 5 veces 🤍");

  const ivan = await newSession(browser, "ivan");
  await expect(ivan.page.getByTestId("nudges-today")).toHaveCount(0);
  await ivan.page.goto("/recuerdos");
  await expect(ivan.page.getByTestId("album")).toBeVisible();
  await expect(ivan.page.getByTestId("nudges-total")).toHaveCount(0);
  await ivan.ctx.close();
});

test("«Pensé en ti»: en cero no se muestra, una es «1 vez» y sube sin recargar", async ({ browser, page }) => {
  await resetData(page, "demo", { nudges: { today: 0, before: 0 } });
  await signIn(page, "laura");
  await expect(page.getByTestId("greeting")).toBeVisible();
  await expect(page.getByTestId("nudges-today")).toHaveCount(0);
  await page.goto("/recuerdos");
  await expect(page.getByTestId("album")).toBeVisible();
  await expect(page.getByTestId("nudges-total")).toHaveCount(0);

  await page.goto("/inicio");
  const ivan = await newSession(browser, "ivan");
  await ivan.page.getByTestId("nudge").click();
  await expect(page.getByTestId("subline")).toHaveText("Iván pensó en ti 1 vez hoy 🤍", { timeout: 10_000 });
  await page.goto("/recuerdos");
  await expect(page.getByTestId("nudges-total")).toHaveText("Iván ha pensado en ti 1 vez 🤍");
  await ivan.ctx.close();
});
