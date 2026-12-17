import { expect, test } from "@playwright/test";
import { newSession, openClosedNote, resetData, signIn, tomorrowBogota, writeNote } from "./helpers";

test.beforeEach(async ({ page }) => {
  await resetData(page);
});

async function lastSentId(page: import("@playwright/test").Page) {
  await page.goto("/noticas?ver=enviadas");
  await page.getByTestId("note-card").first().click();
  await page.waitForURL(/\/notica\//);
  return page.url().split("/notica/")[1];
}

test("1. acceso autorizado de Iván", async ({ page }) => {
  await signIn(page, "ivan");
  await expect(page.getByTestId("greeting")).toContainText("Iván");
});

test("2. acceso autorizado de Laura", async ({ page }) => {
  await signIn(page, "laura");
  await expect(page.getByTestId("greeting")).toContainText("Laura");
  await expect(page.getByTestId("subline")).toContainText("Iván pensó en ti");
});

test("3. visitantes sin sesión fuera; una cuenta sin espacio no ve datos", async ({ page }) => {
  await page.goto("/inicio");
  await expect(page).toHaveURL(/\/entrar$/);
  await page.goto("/noticas");
  await expect(page).toHaveURL(/\/entrar$/);
  await signIn(page, "extrano");
  await expect(page.getByTestId("onboarding")).toBeVisible();
  await page.goto("/inicio");
  await expect(page).toHaveURL(/\/empezar$/);
  expect((await page.request.get("/api/export")).status()).toBe(401);
});

test("4 y 5. crear una nota y recibirla en tiempo real en otra sesión", async ({ browser }) => {
  const ivan = await newSession(browser, "ivan");
  const laura = await newSession(browser, "laura");
  await laura.page.goto("/inicio");
  const before = await laura.page.getByTestId("note-card").count();

  await writeNote(ivan.page, "Te dejé una canción en la mesa.");
  await expect(ivan.page.getByText("Un poquito de ti acaba de llegar a su rinconcito")).toBeVisible();

  // Sin recargar: la otra sesión se actualiza sola. Llega cerrada, sin su texto.
  await expect(laura.page.getByText("Te dejaron una notica", { exact: true })).toBeVisible({ timeout: 8000 });
  await expect(laura.page.getByTestId("note-card")).toHaveCount(before + 1);
  await expect(laura.page.getByText("Te dejé una canción en la mesa.")).toHaveCount(0);
  await ivan.ctx.close();
  await laura.ctx.close();
});

test("6 y 7. editar una nota propia; rechazar la edición de una ajena", async ({ browser }) => {
  const ivan = await newSession(browser, "ivan");
  await writeNote(ivan.page, "Primera versión");
  const id = await lastSentId(ivan.page);
  // Ya entregada: se edita en la propia notica (texto y canción).
  await ivan.page.getByTestId("edit-note").click();
  await ivan.page.getByTestId("edit-content").fill("Versión corregida");
  await ivan.page.getByTestId("save-edit").click();
  await expect(ivan.page.getByTestId("inline-editor")).toHaveCount(0);
  await ivan.page.goto(`/notica/${id}`);
  await expect(ivan.page.getByTestId("note-sheet")).toContainText("Versión corregida");

  const laura = await newSession(browser, "laura");
  await laura.page.goto(`/notica/${id}`);
  await openClosedNote(laura.page);
  await expect(laura.page.getByTestId("note-sheet")).toContainText("Versión corregida");
  await expect(laura.page.getByTestId("edit-note")).toHaveCount(0);
  const res = await laura.page.goto(`/escribir?editar=${id}`);
  expect(res?.status()).toBe(404);
  await ivan.ctx.close();
  await laura.ctx.close();
});

test("8. reacciones: quien recibe reacciona y quien escribió lo ve, sin contadores", async ({ browser }) => {
  const ivan = await newSession(browser, "ivan");
  await writeNote(ivan.page, "¿Almorzamos mañana?");
  const id = await lastSentId(ivan.page);
  const laura = await newSession(browser, "laura");
  await laura.page.goto(`/notica/${id}`);
  await openClosedNote(laura.page);
  await laura.page.getByTestId("react-abrazo").click();
  await expect(laura.page.getByTestId("react-abrazo")).toHaveAttribute("aria-pressed", "true");
  await ivan.page.goto(`/notica/${id}`);
  await expect(ivan.page.getByTestId("received-reaction")).toContainText("Laura te mandó un abrazo");
  await expect(ivan.page.getByText(/\d+ reacci/)).toHaveCount(0);
  await ivan.ctx.close();
  await laura.ctx.close();
});

test("9. favoritos privados", async ({ browser }) => {
  const ivan = await newSession(browser, "ivan");
  await writeNote(ivan.page, "Para guardar cerquita");
  const id = await lastSentId(ivan.page);
  const laura = await newSession(browser, "laura");
  await laura.page.goto(`/notica/${id}`);
  await openClosedNote(laura.page);
  await laura.page.getByTestId("favorite").click();
  await laura.page.goto("/guardadas");
  await expect(laura.page.getByText("Para guardar cerquita")).toBeVisible();
  await ivan.page.goto("/guardadas");
  await expect(ivan.page.getByText("Para guardar cerquita")).toHaveCount(0);
  await ivan.ctx.close();
  await laura.ctx.close();
});

test("10 y 11. notas programadas: sobre cerrado y sin acceso anticipado", async ({ browser }) => {
  const ivan = await newSession(browser, "ivan");
  await writeNote(ivan.page, "Secreto para mañana", { schedule: { date: tomorrowBogota(), time: "07:00" } });
  await expect(ivan.page.getByText(/Quedó lista\. Le llegará/)).toBeVisible();
  const id = await lastSentId(ivan.page);

  const laura = await newSession(browser, "laura");
  await laura.page.goto("/inicio");
  await expect(laura.page.getByTestId("sealed-note").first()).toBeVisible();
  await expect(laura.page.getByText("Secreto para mañana")).toHaveCount(0);
  const res = await laura.page.goto(`/notica/${id}`);
  expect(res?.status()).toBe(404);
  await expect(laura.page.getByText("Secreto para mañana")).toHaveCount(0);
  const html = await (await laura.page.request.get("/inicio")).text();
  expect(html).not.toContain("Secreto para mañana");
  await ivan.ctx.close();
  await laura.ctx.close();
});

test("12. adjuntar una foto y verla del otro lado", async ({ browser }) => {
  const ivan = await newSession(browser, "ivan");
  await ivan.page.goto("/escribir");
  await ivan.page.getByTestId("note-content").fill("Mira esto");
  // PNG 1×1 válido.
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  await ivan.page.getByTestId("photo-input").setInputFiles({ name: "foto.png", mimeType: "image/png", buffer: png });
  await expect(ivan.page.getByAltText("Foto elegida")).toBeVisible();
  await ivan.page.getByTestId("send-note").click();
  await ivan.page.waitForURL("**/inicio");
  const id = await lastSentId(ivan.page);

  const laura = await newSession(browser, "laura");
  await laura.page.goto(`/notica/${id}`);
  await openClosedNote(laura.page);
  await expect(laura.page.getByAltText("Foto adjunta")).toBeVisible();
  await ivan.ctx.close();
  await laura.ctx.close();
});

test("15. cerrar sesión", async ({ page }) => {
  await signIn(page, "laura");
  await page.goto("/perfil");
  await page.getByTestId("sign-out").click();
  await page.waitForURL((u) => u.pathname === "/");
  await page.goto("/inicio");
  await expect(page).toHaveURL(/\/entrar$/);
});
