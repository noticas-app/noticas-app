import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { newSession, noHorizontalOverflow, resetData, signIn } from "./helpers";

// El aviso emergente de una sola vez. En vista previa se siembra uno de prueba
// para Laura (`?announcement=laura`); quién puede leerlo y marcarlo se impone en
// la base (`npm run test:db`).

async function resetWithNotice(page: Page) {
  const r = await page.request.post("/api/preview/reset?seed=demo&announcement=laura");
  expect(r.ok()).toBeTruthy();
}

/** La respuesta de la server action que marca el aviso como visto. */
const marked = (page: Page) => page.waitForResponse((r) => r.request().method() === "POST" && Boolean(r.request().headers()["next-action"]));

const notice = (page: Page) => page.getByTestId("announcement");

test.beforeEach(async ({ page }) => {
  await resetWithNotice(page);
});

test.afterAll(async ({ browser }) => {
  // Que no quede un aviso pendiente para las pruebas siguientes.
  const page = await browser.newPage();
  await resetData(page);
  await page.close();
});

test("se abre solo para su destinataria, con su texto, el foco dentro y confeti", async ({ page, browser }) => {
  await signIn(page, "laura");
  const dialog = page.getByRole("dialog", { name: "Hay algo nuevo" });
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute("aria-modal", "true");
  // Los saltos de línea se respetan.
  expect(await page.getByTestId("announcement-body").innerText()).toBe("Primera línea de ejemplo.\nSegunda línea de ejemplo.");
  await expect(page.getByTestId("announcement-close")).toBeFocused();
  await expect(dialog.getByTestId("opening-effect")).toHaveAttribute("data-effect", "confeti");
  await expect(page.getByTestId("announcement-link")).toHaveText("Ver la novedad");
  // El confeti dura un par de segundos y se va solo.
  await expect(page.getByTestId("opening-effect")).toHaveCount(0, { timeout: 6000 });
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  expect(results.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);

  const ivan = await newSession(browser, "ivan");
  await expect(ivan.page.getByRole("heading", { level: 1 })).toBeVisible();
  await ivan.page.waitForTimeout(500);
  await expect(notice(ivan.page)).toHaveCount(0);
  await ivan.ctx.close();
});

test("al cerrarlo no vuelve: ni al navegar ni al recargar", async ({ page }) => {
  await signIn(page, "laura");
  await expect(notice(page)).toBeVisible();
  const saved = marked(page);
  await page.getByTestId("announcement-close").click();
  await expect(notice(page)).toHaveCount(0);
  await saved;
  await page.getByTestId("bottom-nav").getByRole("link", { name: "Noticas" }).click();
  await page.waitForURL("**/noticas");
  await expect(notice(page)).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Noticas", level: 1 })).toBeVisible();
  await page.waitForTimeout(500);
  await expect(notice(page)).toHaveCount(0);
});

test("Escape también lo cierra y lo marca", async ({ page }) => {
  await signIn(page, "laura");
  await expect(page.getByTestId("announcement-close")).toBeFocused();
  const saved = marked(page);
  await page.keyboard.press("Escape");
  await expect(notice(page)).toHaveCount(0);
  await saved;
  await page.reload();
  await page.waitForTimeout(500);
  await expect(notice(page)).toHaveCount(0);
});

test("el botón del aviso lleva a la ruta y queda visto", async ({ page }) => {
  await signIn(page, "laura");
  await expect(notice(page)).toBeVisible();
  const saved = marked(page);
  await page.getByTestId("announcement-link").click();
  await page.waitForURL("**/playlist");
  await expect(page.getByRole("heading", { name: "Nuestra playlist" })).toBeVisible();
  await expect(notice(page)).toHaveCount(0);
  await saved;
  await page.reload();
  await expect(page.getByRole("heading", { name: "Nuestra playlist" })).toBeVisible();
  await page.waitForTimeout(500);
  await expect(notice(page)).toHaveCount(0);
});

test("si no se puede marcar, igual se cierra (y saldrá en otra carga)", async ({ page }) => {
  await signIn(page, "laura");
  await expect(notice(page)).toBeVisible();
  await page.route("**/inicio", (route) => (route.request().headers()["next-action"] ? route.fulfill({ status: 500, contentType: "text/plain", body: "boom" }) : route.continue()));
  const failed = marked(page);
  await page.getByTestId("announcement-close").click();
  await expect(notice(page)).toHaveCount(0);
  expect((await failed).status()).toBe(500);
  // La app sigue usable.
  await page.getByTestId("bottom-nav").getByRole("link", { name: "Noticas" }).click();
  await page.waitForURL("**/noticas");
  await expect(page.getByRole("heading", { name: "Noticas", level: 1 })).toBeVisible();
  await page.reload();
  await expect(notice(page)).toBeVisible();
});

test("en un celular pequeño cabe, con botones tocables y sin confeti si se pide menos movimiento", async ({ browser }) => {
  const { ctx, page } = await newSession(browser, "laura", { viewport: { width: 375, height: 667 }, reducedMotion: "reduce" });
  await expect(notice(page)).toBeVisible();
  await page.waitForTimeout(300);
  await expect(page.getByTestId("opening-effect")).toHaveCount(0);
  await noHorizontalOverflow(page);
  const card = (await notice(page).boundingBox())!;
  expect(card.x).toBeGreaterThanOrEqual(0);
  expect(card.x + card.width).toBeLessThanOrEqual(375);
  expect(card.y + card.height).toBeLessThanOrEqual(667);
  for (const id of ["announcement-close", "announcement-link"]) {
    expect((await page.getByTestId(id).boundingBox())!.height, id).toBeGreaterThanOrEqual(44);
  }
  await ctx.close();
});

test("sin aviso pendiente no se abre nada", async ({ page }) => {
  await resetData(page);
  await signIn(page, "laura");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForTimeout(500);
  await expect(notice(page)).toHaveCount(0);
});
