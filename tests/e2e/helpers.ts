import { expect, type Browser, type Page } from "@playwright/test";

/** `legacyLink`: la cartica de ejemplo trae un enlace guardado que ya no pasa la validación (puerto y usuario en un host de YouTube). */
export async function resetData(page: Page, seed: "demo" | "empty" = "demo", opts: { legacyLink?: boolean; retiredSongReaction?: boolean; nudges?: { today: number; before: number } } = {}) {
  const nudges = opts.nudges ? `&nudgesToday=${opts.nudges.today}&nudgesBefore=${opts.nudges.before}` : "";
  const r = await page.request.post(`/api/preview/reset?seed=${seed}${opts.legacyLink ? "&legacyLink=1" : ""}${opts.retiredSongReaction ? "&retiredSongReaction=1" : ""}${nudges}`);
  expect(r.ok()).toBeTruthy();
}

export async function signIn(page: Page, who: "ivan" | "laura" | "extrano") {
  await page.goto("/entrar");
  await page.getByTestId(`preview-${who}`).click();
  // «extrano» es una cuenta recién registrada: todavía no tiene espacio.
  await page.waitForURL(who === "extrano" ? "**/empezar" : "**/inicio");
}

export async function newSession(browser: Browser, who: "ivan" | "laura", opts: Parameters<Browser["newContext"]>[0] = {}) {
  const ctx = await browser.newContext({ locale: "es-CO", timezoneId: "America/Bogota", viewport: { width: 390, height: 844 }, ...opts });
  const page = await ctx.newPage();
  await signIn(page, who);
  return { ctx, page };
}

/** Escribe y envía una notica; devuelve su id. */
export async function writeNote(page: Page, text: string, opts: { schedule?: { date: string; time: string } } = {}) {
  await page.goto("/escribir");
  await page.getByTestId("note-content").fill(text);
  if (opts.schedule) {
    await page.getByRole("button", { name: "Elegir fecha" }).click();
    await page.getByTestId("schedule-date").fill(opts.schedule.date);
    await page.getByTestId("schedule-time").fill(opts.schedule.time);
  }
  await page.getByTestId("send-note").click();
  await page.waitForURL("**/inicio");
}

/** Abre la hoja de «Rincones» de la barra inferior. */
export async function openCorners(page: Page) {
  const sheet = page.getByTestId("corners-sheet");
  // Antes de hidratar el toque se pierde: se insiste hasta que abra.
  await expect(async () => {
    if (!(await sheet.isVisible())) await page.getByTestId("corners-open").click({ timeout: 1000 });
    await expect(sheet).toBeVisible({ timeout: 3000 });
  }).toPass({ timeout: 15_000 });
}

/** Primera apertura de la notica recibida que está cerrada en pantalla (sello, doblez o sobre). */
export async function openClosedNote(page: Page) {
  await expect(async () => {
    const button = page.getByTestId("closed-note").getByRole("button");
    // Antes de hidratar el toque se pierde: se insiste hasta que abra.
    if (await button.isVisible()) await button.click({ timeout: 1000 });
    await expect(page.getByTestId("note-sheet")).toBeVisible({ timeout: 3000 });
  }).toPass({ timeout: 15_000 });
}

/** Laura abre la cartica sellada de ejemplo: desde ahí su texto y su canción vuelven a verse en las listas. */
export async function openSealedLetter(page: Page) {
  await page.goto("/noticas?ver=recibidas");
  await page.getByTestId("note-card").filter({ hasText: "Una carta sellada para ti" }).click();
  await page.waitForURL(/\/notica\//);
  await openClosedNote(page);
}

export async function noHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, "desbordamiento horizontal").toBeLessThanOrEqual(0);
}

export function tomorrowBogota() {
  const d = new Date(Date.now() + 36 * 3600e3);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota" }).format(d);
}
