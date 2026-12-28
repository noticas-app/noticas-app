import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { noHorizontalOverflow, openCorners, resetData, signIn } from "./helpers";

test.beforeEach(async ({ page }) => {
  await resetData(page);
});

test("13. pérdida de conexión: aviso y el mensaje no se pierde", async ({ page, context }) => {
  await signIn(page, "laura");
  await page.goto("/escribir");
  await page.getByTestId("note-content").fill("Escrito sin señal");
  await context.setOffline(true);
  await expect(page.getByTestId("offline-banner")).toContainText("Por ahora estamos sin conexión. Puedes seguir escribiendo");
  await page.getByTestId("send-note").click();
  await expect(page.getByText(/Tu notica queda guardada aquí/)).toBeVisible();
  await expect(page.getByTestId("note-content")).toHaveValue("Escrito sin señal");
  await context.setOffline(false);
  await expect(page.getByTestId("offline-banner")).toHaveCount(0);
});

test("14. recuperación de borradores locales", async ({ page }) => {
  await signIn(page, "laura");
  await page.goto("/escribir");
  await page.getByTestId("note-content").fill("Algo que no quiero perder");
  await page.waitForTimeout(700);
  await page.reload();
  await expect(page.getByTestId("draft-restored")).toBeVisible();
  await expect(page.getByTestId("note-content")).toHaveValue("Algo que no quiero perder");
});

test("16. accesibilidad básica (axe, WCAG 2.2 AA)", async ({ page }) => {
  await signIn(page, "laura");
  for (const path of ["/inicio", "/noticas", "/noticas?ver=sobres", "/escribir", "/recuerdos", "/planes", "/vales", "/perfil", "/guardadas"]) {
    await page.goto(path);
    await page.waitForTimeout(400);
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    const serious = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(serious.map((v) => `${path}: ${v.id} (${v.nodes.length})`)).toEqual([]);
  }
  // Teclado: el primer Tab muestra un foco visible.
  await page.goto("/inicio");
  await page.keyboard.press("Tab");
  const outline = await page.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle);
  expect(outline).not.toBe("none");
});

test("16b. la bienvenida y el login son accesibles", async ({ page }) => {
  for (const path of ["/", "/entrar"]) {
    await page.goto(path);
    await page.waitForTimeout(1500);
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag22aa"]).analyze();
    expect(results.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);
  }
});

test("17. navegación móvil inferior y sin desbordes", async ({ page }) => {
  await signIn(page, "laura");
  const nav = page.getByRole("navigation", { name: "Principal" }).last();
  await expect(nav).toBeVisible();
  for (const [label, path] of [["Noticas", "/noticas"], ["Recuerdos", "/recuerdos"], ["Perfil", "/perfil"], ["Inicio", "/inicio"]] as const) {
    // «Recuerdos» ya no es una pestaña: está en la hoja de Rincones.
    if (path === "/recuerdos") {
      await openCorners(page);
      await page.getByTestId("corners-sheet").getByRole("link", { name: label }).click();
    } else {
      await nav.getByRole("link", { name: label }).click();
    }
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await noHorizontalOverflow(page);
  }
  await page.getByTestId("fab-write").click();
  await expect(page).toHaveURL(/\/escribir$/);
  const box = await page.getByTestId("send-note").boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(44);
});

test("18. estados vacíos", async ({ page }) => {
  await resetData(page, "empty");
  await signIn(page, "ivan");
  await expect(page.getByTestId("empty-home")).toContainText("Todavía no hay noticas. Las cosas bonitas empiezan por algo pequeño.");
  await page.goto("/guardadas");
  await expect(page.getByTestId("empty-state")).toBeVisible();
  await page.goto("/noticas?ver=borradores");
  await expect(page.getByTestId("empty-state")).toBeVisible();
  await page.goto("/recuerdos");
  await expect(page.getByTestId("empty-state")).toBeVisible();
});

test("19. manejo de errores", async ({ page }) => {
  await signIn(page, "laura");
  await page.goto("/escribir");
  await page.getByTestId("send-note").click();
  await expect(page.getByTestId("editor-error")).toHaveText("Escribe algo o agrega una imagen antes de dejarla.");

  await page.getByTestId("note-content").fill("Un sobre");
  await page.getByRole("button", { name: "Abre cuando…" }).click();
  await page.getByTestId("send-note").click();
  await expect(page.getByTestId("editor-error")).toContainText("Ponle un título al sobre");

  await page.getByRole("button", { name: "Enlace", exact: true }).click();
  await page.getByTestId("note-music").fill("http://ejemplo.com/cancion");
  await page.getByTestId("envelope-title").fill("Cuando quieras");
  await page.getByTestId("send-note").click();
  await expect(page.getByTestId("editor-error")).toContainText("Debe empezar por https://");
  await expect(page.getByTestId("note-content")).toHaveValue("Un sobre");

  const res = await page.goto("/notica/00000000-0000-4000-8000-000000000000");
  expect(res?.status()).toBe(404);
  await expect(page.getByTestId("not-found")).toBeVisible();
});

test("20. preferencia de movimiento reducido", async ({ browser }) => {
  const ctx = await browser.newContext({ reducedMotion: "reduce", viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  await page.goto("/");
  // Sin despliegue: el papel está en su sitio de inmediato (igual a los 100 ms que a los 2 s).
  const read = () => page.locator(".paper").first().evaluate((el) => {
    const r = el.getBoundingClientRect();
    return `${Math.round(r.top)}:${Math.round(r.height)}:${getComputedStyle(el.parentElement!).opacity}`;
  });
  await page.waitForTimeout(100);
  const early = await read();
  await page.waitForTimeout(1900);
  expect(early).toBe(await read());
  // Con movimiento reducido no se mueve nada: solo cambios de color u opacidad, cortos.
  const t = await page.getByTestId("enter").evaluate((el) => ({ p: getComputedStyle(el).transitionProperty, d: getComputedStyle(el).transitionDuration }));
  expect(t.p).not.toMatch(/transform|translate|scale|rotate|all/);
  expect(parseFloat(t.d)).toBeLessThanOrEqual(0.15);
  await ctx.close();
});
