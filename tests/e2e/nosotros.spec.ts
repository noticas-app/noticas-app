import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { newSession, noHorizontalOverflow, openCorners, resetData, signIn } from "./helpers";

// «Nosotros»: la ficha de cada quien. Que nadie escriba la ajena se prueba
// contra PostgreSQL (`npm run test:db`); aquí, lo que se ve y se toca.

test.use({ serviceWorkers: "block" });

test.beforeEach(async ({ page }) => {
  await resetData(page);
});

const sheet = (page: Page, id: string) => page.getByTestId(`card-${id}`);

/** Antes de hidratar el toque se pierde: se insiste hasta que abra. */
async function openSheet(page: Page, id: string) {
  await expect(async () => {
    const button = page.getByTestId(`edit-${id}`);
    if (await button.isVisible()) await button.click({ timeout: 1000 });
    await expect(sheet(page, id).locator("form")).toBeVisible({ timeout: 3000 });
  }).toPass({ timeout: 15_000 });
}

async function save(page: Page, id: string) {
  await sheet(page, id).getByTestId("card-save").click();
  await expect(sheet(page, id).locator("form")).toHaveCount(0);
}

async function expectNoSeriousViolations(page: Page) {
  await page.evaluate(async () => {
    const finite = document.getAnimations().filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime ?? 0));
    await Promise.allSettled(finite.map((a) => a.finished));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  const serious = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(serious.map((v) => `${page.url()}: ${v.id} (${v.nodes.length})`)).toEqual([]);
}

test("primero se ve la ficha de la otra persona, sin nada que tocar", async ({ page }) => {
  await signIn(page, "ivan");
  await page.goto("/nosotros");
  const theirs = page.getByTestId("partner-card");
  await expect(theirs).toContainText("Ajiaco");
  await expect(theirs).toContainText("18 de abril de 1996");
  await expect(sheet(page, "lo-tuyo").getByRole("heading")).toHaveText("Cosas de Laura");
  await expect(theirs.getByRole("button")).toHaveCount(0);
  await expect(page.getByTestId("my-card")).toHaveCount(0);
  // Lo que ella no llenó no aparece.
  await expect(sheet(page, "regalos")).toHaveCount(0);
});

test("cada quien llena la suya de a poco y la otra persona la lee", async ({ browser, page }) => {
  await signIn(page, "ivan");
  await page.goto("/nosotros?ver=mia");
  await expect(sheet(page, "antojos")).toContainText("Bandeja paisa");

  await openSheet(page, "antojos");
  await expect(page.getByTestId("field-food")).toBeFocused();
  await expect(page.getByTestId("field-food")).toHaveValue("Bandeja paisa");
  await page.getByTestId("field-fruit").fill("Lulo");
  await save(page, "antojos");
  await expect(page.getByTestId("edit-antojos")).toBeFocused();
  await openSheet(page, "sobre-mi");
  await page.getByTestId("field-birthday").fill("1994-07-02");
  await page.getByTestId("field-nickname").fill("Iva");
  await save(page, "sobre-mi");
  await openSheet(page, "lo-tuyo");
  await page.getByTestId("extra-label").fill("Mi equipo");
  await page.getByTestId("extra-value").fill("El Once");
  await save(page, "lo-tuyo");

  await page.reload();
  await expect(sheet(page, "antojos")).toContainText("Bandeja paisa");
  await expect(sheet(page, "antojos")).toContainText("Lulo");
  await expect(sheet(page, "sobre-mi")).toContainText("2 de julio de 1994");
  await expect(sheet(page, "lo-tuyo")).toContainText("El Once");

  const laura = await newSession(browser, "laura");
  await laura.page.goto("/nosotros");
  const theirs = laura.page.getByTestId("partner-card");
  for (const text of ["Lulo", "Iva", "2 de julio de 1994", "El Once"]) await expect(theirs).toContainText(text);

  // Vaciar quita, sin tocar lo demás.
  await openSheet(page, "antojos");
  await page.getByTestId("field-food").fill("");
  await save(page, "antojos");
  await expect(sheet(page, "antojos")).not.toContainText("Bandeja paisa");
  await expect(sheet(page, "antojos")).toContainText("Lulo");
  await openSheet(page, "lo-tuyo");
  await sheet(page, "lo-tuyo").getByRole("button", { name: /Quitar/ }).click();
  await save(page, "lo-tuyo");
  await expect(sheet(page, "lo-tuyo")).not.toContainText("El Once");
  await laura.ctx.close();
});

test("los apartados nuevos se llenan y la otra persona los lee", async ({ browser, page }) => {
  await signIn(page, "ivan");
  await page.goto("/nosotros?ver=mia");
  await expect(page.getByTestId("my-card").getByRole("heading", { level: 2 })).toHaveText([
    "Sobre mí", "Antojos", "Gustos", "Para regalos", "Mi corazón", "Miedos y límites", "Cuando discutimos",
    "Para cuidarnos", "Mi historia", "Día a día", "Sueños", "De ti", "Lo tuyo",
  ]);

  await openSheet(page, "miedos");
  await page.getByTestId("field-fears").fill("A las alturas");
  await page.getByTestId("field-never_do").fill("x".repeat(400));
  await expect(page.getByTestId("field-never_do")).toHaveValue("x".repeat(300));
  await save(page, "miedos");
  await openSheet(page, "de-ti");
  await page.getByLabel("Lo que más me gusta de ti").fill("Tu risa");
  await save(page, "de-ti");
  await page.reload();
  await expect(sheet(page, "miedos")).toContainText("A las alturas");

  const laura = await newSession(browser, "laura");
  await laura.page.goto("/nosotros");
  await expect(sheet(laura.page, "miedos")).toContainText("A qué le tengo miedo");
  await expect(sheet(laura.page, "miedos")).toContainText("A las alturas");
  await expect(sheet(laura.page, "de-ti")).toContainText("Tu risa");
  // Los que siguen vacíos no aparecen.
  await expect(sheet(laura.page, "discutimos")).toHaveCount(0);
  await laura.ctx.close();
});

test("lo escrito no se pierde al cambiar de pantalla; cancelar y guardar lo olvidan", async ({ page }) => {
  await signIn(page, "ivan");
  await page.goto("/nosotros?ver=mia");
  await openSheet(page, "gustos");
  await page.getByTestId("field-movie").fill("Amélie");
  await page.goto("/inicio");
  await page.goto("/nosotros?ver=mia");
  await expect(page.getByTestId("field-movie")).toHaveValue("Amélie");
  await sheet(page, "gustos").getByRole("button", { name: "Cancelar" }).click();
  await page.reload();
  await expect(sheet(page, "gustos").locator("form")).toHaveCount(0);
  await expect(sheet(page, "gustos")).not.toContainText("Amélie");

  await openSheet(page, "gustos");
  await page.getByTestId("field-movie").fill("Coco");
  await save(page, "gustos");
  await page.reload();
  await expect(sheet(page, "gustos")).toContainText("Coco");
  await expect(sheet(page, "gustos").locator("form")).toHaveCount(0);
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("noticas:nosotros")))).toEqual([]);
});

test("un cambio guardado por detrás de un formulario abierto no se revierte", async ({ browser, page }) => {
  await signIn(page, "ivan");
  // Sin sincronización: esta pantalla no se entera de lo que pasa en la otra.
  await page.route("**/api/preview/version", (route) => route.abort());
  await page.goto("/nosotros?ver=mia");
  await openSheet(page, "antojos");
  await page.getByTestId("field-fruit").fill("Lulo");
  await openSheet(page, "lo-tuyo");
  await page.getByTestId("extra-label").fill("Desde aquí");
  await page.getByTestId("extra-value").fill("uno");

  const phone = await newSession(browser, "ivan");
  await phone.page.goto("/nosotros?ver=mia");
  await openSheet(phone.page, "antojos");
  await phone.page.getByTestId("field-food").fill("Sancocho");
  await save(phone.page, "antojos");
  await openSheet(phone.page, "lo-tuyo");
  await phone.page.getByTestId("extra-label").fill("Desde el otro");
  await phone.page.getByTestId("extra-value").fill("dos");
  await save(phone.page, "lo-tuyo");

  await save(page, "antojos");
  await expect(sheet(page, "antojos")).toContainText("Sancocho");
  await expect(sheet(page, "antojos")).toContainText("Lulo");
  await save(page, "lo-tuyo");
  await expect(sheet(page, "lo-tuyo")).toContainText("Desde aquí");
  await expect(sheet(page, "lo-tuyo")).toContainText("Desde el otro");

  // Igual con un borrador que se recupera después.
  await openSheet(page, "antojos");
  await page.getByTestId("field-juice").fill("Mora");
  await openSheet(page, "lo-tuyo");
  await sheet(page, "lo-tuyo").getByTestId("extra-add").click();
  await sheet(page, "lo-tuyo").getByTestId("extra-label").last().fill("Del borrador");
  await sheet(page, "lo-tuyo").getByTestId("extra-value").last().fill("tres");

  await phone.page.reload();
  await openSheet(phone.page, "antojos");
  await phone.page.getByTestId("field-food").fill("Arepa");
  await phone.page.getByTestId("field-fruit").fill("");
  await save(phone.page, "antojos");
  await openSheet(phone.page, "lo-tuyo");
  await sheet(phone.page, "lo-tuyo").getByTestId("extra-add").click();
  await sheet(phone.page, "lo-tuyo").getByTestId("extra-label").last().fill("Después");
  await sheet(phone.page, "lo-tuyo").getByTestId("extra-value").last().fill("cuatro");
  await save(phone.page, "lo-tuyo");

  await page.reload();
  await expect(page.getByTestId("field-juice")).toHaveValue("Mora");
  // Lo que no se tocó muestra lo guardado ahora.
  await expect(page.getByTestId("field-food")).toHaveValue("Arepa");
  await expect(page.getByTestId("field-fruit")).toHaveValue("");
  await expect(sheet(page, "lo-tuyo").getByTestId("extra-label")).toHaveCount(4);
  await save(page, "antojos");
  await save(page, "lo-tuyo");
  await expect(sheet(page, "antojos")).toContainText("Arepa");
  await expect(sheet(page, "antojos")).toContainText("Mora");
  await expect(sheet(page, "antojos")).not.toContainText("Lulo");
  for (const text of ["Desde aquí", "Desde el otro", "Del borrador", "Después"]) await expect(sheet(page, "lo-tuyo")).toContainText(text);
  await phone.ctx.close();
});

test("si no se pudo guardar, el formulario sigue abierto con lo escrito", async ({ page }) => {
  await signIn(page, "ivan");
  await page.goto("/nosotros?ver=mia");
  await openSheet(page, "corazon");
  await page.getByTestId("field-comfort_me").fill("Con calma y un té.");
  await page.route("**/nosotros?ver=mia", (route) => (route.request().headers()["next-action"] ? route.fulfill({ status: 500, body: "" }) : route.continue()));
  await sheet(page, "corazon").getByTestId("card-save").click();
  await expect(sheet(page, "corazon").getByTestId("card-error")).toContainText("Lo que escribiste sigue aquí");
  await expect(page.getByTestId("field-comfort_me")).toHaveValue("Con calma y un té.");
});

test("un dato tuyo a medias se avisa sin perderlo", async ({ page }) => {
  await signIn(page, "ivan");
  await page.goto("/nosotros?ver=mia");
  await openSheet(page, "lo-tuyo");
  await page.getByTestId("extra-label").fill("Sin respuesta");
  await sheet(page, "lo-tuyo").getByTestId("card-save").click();
  await expect(sheet(page, "lo-tuyo").getByTestId("card-error")).toContainText("Completa el nombre y la respuesta");
  await expect(page.getByTestId("extra-label")).toHaveValue("Sin respuesta");
});

test("en pausa se lee y no se cambia", async ({ browser, page }) => {
  await signIn(page, "ivan");
  const laura = await newSession(browser, "laura");
  await laura.page.goto("/perfil");
  await laura.page.getByTestId("pause-space").click();
  await laura.page.getByTestId("confirm-space").click();
  await expect(laura.page.getByTestId("resume-space")).toBeVisible();

  await page.goto("/nosotros?ver=mia");
  await expect(page.getByTestId("cards-paused")).toBeVisible();
  await expect(sheet(page, "antojos")).toContainText("Bandeja paisa");
  await expect(page.getByTestId("my-card").getByRole("button")).toHaveCount(0);
  await laura.ctx.close();
});

test("ficha vacía: se dice y se ofrece llenar la propia", async ({ page }) => {
  await resetData(page, "empty");
  await signIn(page, "ivan");
  await page.goto("/nosotros");
  await expect(page.getByTestId("empty-state")).toContainText("Laura todavía no ha escrito nada");
  await page.getByRole("link", { name: "Llena la tuya mientras tanto" }).click();
  await expect(page.getByTestId("my-card")).toBeVisible();
});

test("accesible y sin desbordes en un teléfono pequeño", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await signIn(page, "ivan");
  await openCorners(page);
  await page.getByTestId("corners-sheet").getByRole("link", { name: "Nosotros" }).click();
  await page.waitForURL("**/nosotros");
  await expect(page.getByRole("heading", { name: "Nosotros", level: 1 })).toBeVisible();
  await expectNoSeriousViolations(page);
  await noHorizontalOverflow(page);
  await page.getByRole("navigation", { name: "Fichas" }).getByRole("link", { name: "La mía" }).click();
  await expect(page.getByTestId("my-card")).toBeVisible();
  await openSheet(page, "antojos");
  await page.getByTestId("field-food").fill("x".repeat(100));
  await expect(page.getByTestId("field-food")).toHaveValue("x".repeat(80));
  await save(page, "antojos");
  await openSheet(page, "lo-tuyo");
  await expectNoSeriousViolations(page);
  await noHorizontalOverflow(page);
});
