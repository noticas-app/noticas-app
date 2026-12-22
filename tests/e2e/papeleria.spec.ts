import { expect, test, type Page } from "@playwright/test";
import { newSession, noHorizontalOverflow, openClosedNote, resetData, signIn } from "./helpers";

/**
 * Fase 2: papelería, firma, vales y sensaciones. La autorización de firma y
 * vales también se prueba contra PostgreSQL (npm run test:db).
 */
test.beforeEach(async ({ page }) => { await resetData(page); });

async function drawSignature(page: Page) {
  const pad = page.getByTestId("signature-pad");
  await pad.scrollIntoViewIfNeeded();
  const b = (await pad.boundingBox())!;
  await page.mouse.move(b.x + b.width * 0.15, b.y + b.height * 0.6);
  await page.mouse.down();
  for (let i = 1; i <= 14; i++) {
    await page.mouse.move(b.x + b.width * (0.15 + i * 0.05), b.y + b.height * (0.5 + Math.sin(i) * 0.25), { steps: 2 });
  }
  await page.mouse.up();
}

test("21. mural y lista: se cambia la vista y se recuerda", async ({ page }) => {
  await signIn(page, "laura");
  await page.goto("/noticas");
  const wall = page.getByTestId("note-wall");
  await expect(wall).toHaveAttribute("data-view", "mural");
  await page.getByTestId("view-lista").click();
  await expect(wall).toHaveAttribute("data-view", "lista");
  await page.reload();
  await expect(page.getByTestId("note-wall")).toHaveAttribute("data-view", "lista");
  await expect(page.getByTestId("note-card").first()).toBeVisible();
  await page.getByTestId("view-mural").click();
  await expect(page.getByTestId("note-wall")).toHaveAttribute("data-view", "mural");
});

test("22. pestañas de noticas sin recortes a 375 px", async ({ browser }) => {
  const { ctx, page } = await newSession(browser, "laura", { viewport: { width: 375, height: 760 } });
  await page.goto("/noticas");
  await noHorizontalOverflow(page);
  const tabs = page.getByRole("navigation", { name: "Secciones de noticas" }).getByRole("link");
  // Mientras carga se ve el esqueleto sin pestañas: se espera a que estén antes de contarlas.
  await expect(tabs.first()).toBeVisible();
  const n = await tabs.count();
  expect(n).toBeGreaterThanOrEqual(4);
  // Cada pestaña puede llegar a verse completa (desplazando la fila).
  for (let i = 0; i < n; i++) {
    const t = tabs.nth(i);
    await t.scrollIntoViewIfNeeded();
    const box = (await t.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(-1);
    expect(box.x + box.width).toBeLessThanOrEqual(376);
    expect(box.height).toBeGreaterThanOrEqual(40);
  }
  await ctx.close();
});

test("23. tinta, estampilla y firma dibujada viajan con la notica", async ({ browser }) => {
  const ivan = await newSession(browser, "ivan");
  await ivan.page.goto("/perfil");
  await ivan.page.getByRole("button", { name: /Dibujar otra firma|Dibujar/ }).first().click().catch(() => {});
  await drawSignature(ivan.page);
  await ivan.page.getByRole("button", { name: "Guardar firma" }).click();
  await expect(ivan.page.getByTestId("signature-current")).toBeVisible();

  await ivan.page.goto("/escribir");
  await ivan.page.getByTestId("note-content").fill("Te dejé el paraguas en la entrada");
  await ivan.page.getByTestId("details-toggle").click();
  await ivan.page.getByTestId("ink-azul").click();
  await ivan.page.getByTestId("stamp-luna").click();
  await expect(ivan.page.getByTestId("signed-toggle")).toBeChecked();
  await ivan.page.getByTestId("send-note").click();
  await ivan.page.waitForURL("**/inicio");

  const laura = await newSession(browser, "laura");
  await laura.page.goto("/noticas");
  // La recién llegada está primero en la lista, cerrada y sin su texto.
  await laura.page.getByTestId("note-card").first().click();
  await openClosedNote(laura.page);
  const sheet = laura.page.getByTestId("note-sheet");
  await expect(sheet).toContainText("paraguas");
  await expect(laura.page.locator(".ink-azul").filter({ hasText: "paraguas" }).first()).toBeVisible();
  await expect(sheet.getByRole("img", { name: /Firma de Iván/ })).toBeVisible();
  await ivan.ctx.close();
  await laura.ctx.close();
});

test("24. vales: se regalan, se usan una sola vez y quien regala lo ve", async ({ browser }) => {
  const ivan = await newSession(browser, "ivan");
  await ivan.page.goto("/vales");
  await ivan.page.getByRole("button", { name: "Te cocino algo rico" }).click();
  await expect(ivan.page.getByTestId("voucher-title")).toHaveValue("Te cocino algo rico");
  await ivan.page.getByTestId("give-voucher").click();
  await expect(ivan.page.getByText(/ya tiene su vale/)).toBeVisible();

  const laura = await newSession(browser, "laura");
  await laura.page.goto("/vales");
  const v = laura.page.getByTestId("voucher").filter({ hasText: "Te cocino algo rico" });
  await expect(v).toBeVisible();
  await v.getByTestId("use-voucher").click();
  await v.getByTestId("confirm-use").click();
  await expect(v).toHaveAttribute("data-used", "true");
  await expect(v.getByTestId("use-voucher")).toHaveCount(0);
  await laura.page.reload();
  await expect(laura.page.getByTestId("voucher").filter({ hasText: "Te cocino algo rico" })).toHaveAttribute("data-used", "true");

  await ivan.page.reload();
  await expect(ivan.page.getByTestId("voucher").filter({ hasText: "Te cocino algo rico" })).toContainText(/lo usó/);
  await ivan.ctx.close();
  await laura.ctx.close();
});

test("25. sensaciones: menos movimiento, sin decoración y sin vales", async ({ page }) => {
  await signIn(page, "laura");
  await page.goto("/perfil");
  const toggle = async (id: string) => {
    const input = page.getByTestId(id);
    await input.locator("xpath=..").click();
  };
  await toggle("pref-calma");
  await expect(page.locator("html")).toHaveAttribute("data-motion", "calma");
  await toggle("pref-decor");
  await expect(page.locator("html")).toHaveAttribute("data-decor", "off");
  await toggle("pref-vales");
  await page.waitForTimeout(400);
  await page.goto("/inicio");
  await expect(page.locator("html")).toHaveAttribute("data-motion", "calma");
  await expect(page.locator("html")).toHaveAttribute("data-decor", "off");
  await expect(page.getByRole("link", { name: /Vales de cariño/ })).toHaveCount(0);
  const tapeVisible = await page.locator(".tape").first().isVisible().catch(() => false);
  expect(tapeVisible).toBe(false);
});

test("26. con el teclado abierto la barra inferior se esconde y no tapa nada", async ({ page }) => {
  await signIn(page, "laura");
  await page.goto("/recuerdos");
  await expect(page.getByTestId("bottom-nav")).toBeVisible();
  // Recuerdos llega en streaming: el campo existe oculto antes de mostrarse.
  await expect(page.getByTestId("plan-input")).toBeVisible();
  await page.getByTestId("plan-input").focus();
  await expect(page.getByTestId("plan-input")).toBeFocused();
  await page.setViewportSize({ width: 390, height: 460 });
  await expect(page.locator("html")).toHaveAttribute("data-keyboard", "open");
  await expect(page.getByTestId("bottom-nav")).toBeHidden();
  await page.getByTestId("plan-input").blur();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId("bottom-nav")).toBeVisible();

  await page.goto("/escribir");
  await expect(page.locator("html")).toHaveAttribute("data-keyboard", "closed");
  await page.getByTestId("note-content").focus();
  // Simula el teclado: el viewport visual se encoge.
  await page.setViewportSize({ width: 390, height: 460 });
  await expect(page.locator("html")).toHaveAttribute("data-keyboard", "open");
  await expect(page.getByTestId("bottom-nav")).toBeHidden();
  const send = (await page.getByTestId("send-note").boundingBox())!;
  expect(send.y + send.height).toBeLessThanOrEqual(460);
});

test("27. recuerdos como álbum de fotos instantáneas", async ({ page }) => {
  await signIn(page, "laura");
  await page.goto("/recuerdos");
  await expect(page.getByTestId("album")).toBeVisible();
  await expect(page.getByTestId("memory-card").first()).toHaveClass(/polaroid/);
  await noHorizontalOverflow(page);
});
