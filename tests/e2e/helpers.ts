import { expect, type Browser, type Page } from "@playwright/test";

/** `legacyLink`: la cartica de ejemplo trae un enlace guardado que ya no pasa la validación (puerto y usuario en un host de YouTube). */
export async function resetData(page: Page, seed: "demo" | "empty" = "demo", opts: { legacyLink?: boolean } = {}) {
  const r = await page.request.post(`/api/preview/reset?seed=${seed}${opts.legacyLink ? "&legacyLink=1" : ""}`);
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

export async function noHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, "desbordamiento horizontal").toBeLessThanOrEqual(0);
}

export function tomorrowBogota() {
  const d = new Date(Date.now() + 36 * 3600e3);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota" }).format(d);
}
