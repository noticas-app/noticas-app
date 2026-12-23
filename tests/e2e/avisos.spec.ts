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

test.describe("aviso en dos pasos", () => {
  test.use({ serviceWorkers: "block" });

  test.beforeEach(async ({ page }) => {
    expect((await page.request.post("/api/preview/reset?seed=demo&announcement=laura&confirm=1")).ok()).toBeTruthy();
  });

  const title = (page: Page) => page.getByTestId("announcement-title");
  /** Antes de hidratar no hay diálogo: cuando aparece ya responde. */
  const toQuestion = async (page: Page) => {
    await expect(notice(page)).toBeVisible();
    await page.getByTestId("announcement-accept").click();
    await expect(title(page)).toHaveText("¿Leíste todo?");
  };

  test("no se cierra sin contestar; se lee, se confirma y se ve el cierre", async ({ page, browser }) => {
    await signIn(page, "laura");
    await expect(notice(page)).toBeVisible();
    await expect(page.getByTestId("announcement-accept")).toBeFocused();
    await expect(page.getByTestId("announcement-close")).toHaveCount(0);
    await expect(page.getByTestId("announcement-link")).toHaveCount(0);
    await expect(page.getByTestId("opening-effect")).toHaveCount(0);
    // Ni Escape (dos veces) ni tocar fuera.
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await page.mouse.click(5, 5);
    await expect(notice(page)).toBeVisible();

    await toQuestion(page);
    await expect(title(page)).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(notice(page)).toBeVisible();
    await page.getByTestId("announcement-reread").click();
    expect(await page.getByTestId("announcement-body").innerText()).toBe("Primera línea de ejemplo.\nSegunda línea de ejemplo.");
    await toQuestion(page);

    const saved = marked(page);
    await page.getByTestId("announcement-confirm").click();
    await saved;
    await expect(title(page)).toHaveText("Gracias");
    expect(await page.getByTestId("announcement-body").innerText()).toBe("Cierre de ejemplo.\nSegunda línea del cierre.");
    await expect(page.getByTestId("announcement-link")).toHaveText("Ver la novedad");
    await expect(notice(page).getByTestId("opening-effect")).toHaveAttribute("data-effect", "confeti");

    // El servidor ya no lo devuelve: un repintado no se lleva el cierre.
    await expect(page.getByTestId("pending-sign")).toHaveCount(0);
    const ivan = await newSession(browser, "ivan");
    await ivan.page.goto("/compromisos");
    await expect(async () => {
      await ivan.page.getByTestId("commitment-new").click({ timeout: 1000 });
      await expect(ivan.page.getByTestId("commitment-form")).toBeVisible({ timeout: 3000 });
    }).toPass({ timeout: 15_000 });
    await ivan.page.getByTestId("commitment-title").fill("Algo nuevo");
    await ivan.page.getByTestId("commitment-save").click();
    await expect(page.getByTestId("pending-sign")).toContainText("1 compromiso espera tu firma", { timeout: 10_000 });
    await expect(title(page)).toHaveText("Gracias");
    await ivan.ctx.close();

    await page.getByTestId("announcement-link").click();
    await page.waitForURL("**/playlist");
    await expect(notice(page)).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole("heading", { name: "Nuestra playlist" })).toBeVisible();
    await page.waitForTimeout(500);
    await expect(notice(page)).toHaveCount(0);
  });

  const failSaving = (page: Page) =>
    page.route("**/inicio", (route) => (route.request().headers()["next-action"] ? route.fulfill({ status: 500, contentType: "text/plain", body: "boom" }) : route.continue()));

  test("si no se puede guardar lo dice y deja reintentar", async ({ page }) => {
    await signIn(page, "laura");
    await toQuestion(page);
    await failSaving(page);
    await page.getByTestId("announcement-confirm").click();
    await expect(page.getByTestId("announcement-error")).toContainText("No pudimos guardar tu respuesta");
    await expect(title(page)).toHaveText("¿Leíste todo?");
    await page.unroute("**/inicio");
    await page.getByTestId("announcement-confirm").click();
    await expect(title(page)).toHaveText("Gracias");
    await page.getByTestId("announcement-close").click();
    await expect(notice(page)).toHaveCount(0);
    await page.reload();
    await page.waitForTimeout(500);
    await expect(notice(page)).toHaveCount(0);
  });

  test("si sigue fallando no deja a nadie encerrado, y vuelve a salir en otra carga", async ({ page }) => {
    await signIn(page, "laura");
    await toQuestion(page);
    await expect(page.getByTestId("announcement-later")).toHaveCount(0);
    await failSaving(page);
    await page.getByTestId("announcement-confirm").click();
    await page.getByTestId("announcement-later").click();
    await expect(notice(page)).toHaveCount(0);
    await page.unroute("**/inicio");
    await page.getByTestId("bottom-nav").getByRole("link", { name: "Noticas" }).click();
    await page.waitForURL("**/noticas");
    await page.reload();
    await expect(page.getByTestId("announcement-accept")).toBeVisible();
  });

  test("en un celular pequeño cabe, accesible y sin confeti si se pide menos movimiento", async ({ browser }) => {
    const { ctx, page } = await newSession(browser, "laura", { viewport: { width: 320, height: 568 }, reducedMotion: "reduce" });
    const check = async (buttons: string[]) => {
      await noHorizontalOverflow(page);
      const box = (await notice(page).boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(320);
      expect(box.y + box.height).toBeLessThanOrEqual(568);
      for (const id of buttons) expect((await page.getByTestId(id).boundingBox())!.height, id).toBeGreaterThanOrEqual(44);
      const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
      expect(results.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);
    };
    await expect(notice(page)).toBeVisible();
    await page.waitForTimeout(400);
    await check(["announcement-accept"]);
    await toQuestion(page);
    await check(["announcement-reread", "announcement-confirm"]);
    await page.getByTestId("announcement-confirm").click();
    await expect(title(page)).toHaveText("Gracias");
    await check(["announcement-close", "announcement-link"]);
    await expect(page.getByTestId("opening-effect")).toHaveCount(0);
    await ctx.close();
  });
});
