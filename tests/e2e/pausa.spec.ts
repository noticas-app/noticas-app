import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { newSession, noHorizontalOverflow, resetData, signIn, tomorrowBogota, writeNote } from "./helpers";

// Aquí se prueba lo que ve cada persona. Las reglas (quién puede, plazos, purga)
// se imponen en la base y se prueban en `npm run test:db`.

test.beforeEach(async ({ page }) => {
  await resetData(page);
});

async function expectNoSeriousViolations(page: Page) {
  await page.waitForTimeout(400);
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  const serious = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(serious.map((v) => `${page.url()}: ${v.id} (${v.nodes.length})`)).toEqual([]);
}

async function pause(page: Page) {
  await page.goto("/perfil");
  await page.getByTestId("pause-space").click();
  await expect(page.getByTestId("pause-confirm")).toContainText("Solo tú puedes quitar tu pausa");
  await page.getByTestId("confirm-space").click();
  await expect(page.getByTestId("resume-space")).toBeVisible();
}

async function pair(browser: Browser) {
  const laura = await newSession(browser, "laura");
  const ivan = await newSession(browser, "ivan");
  return { laura: laura.page, ivan: ivan.page };
}

test("la pausa detiene todo, la ve la otra persona y solo la quita quien la puso", async ({ browser }) => {
  const { laura, ivan } = await pair(browser);
  await writeNote(laura, "Esto era para mañana.", { schedule: { date: tomorrowBogota(), time: "09:00" } });
  await pause(laura);
  await expect(laura.getByTestId("paused-notice")).toContainText("Pusiste este espacio en pausa");
  await noHorizontalOverflow(laura);
  await expectNoSeriousViolations(laura);

  // Lo programado vuelve a borradores y no queda esperando.
  await laura.goto("/noticas?ver=borradores");
  await expect(laura.getByText("Esto era para mañana.")).toBeVisible();

  await ivan.goto("/inicio");
  await expect(ivan.getByTestId("paused-notice")).toContainText("Laura puso este espacio en pausa");
  await expect(ivan.getByTestId("banner-resume")).toHaveCount(0);
  await ivan.goto("/escribir");
  await ivan.getByTestId("note-content").fill("No debería salir.");
  await ivan.getByTestId("send-note").click();
  await expect(ivan.getByTestId("editor-error")).toContainText("pausa");
  await expect(ivan.getByTestId("note-content")).toHaveValue("No debería salir.");

  // Iván pone la suya: al quitar Laura la de ella, sigue en pausa.
  await pause(ivan);
  await laura.goto("/perfil");
  await laura.getByTestId("resume-space").click();
  await expect(laura.getByTestId("pause-space")).toBeVisible();
  await expect(laura.getByTestId("paused-notice")).toContainText("Iván puso este espacio en pausa");
  await ivan.goto("/inicio");
  await ivan.getByTestId("banner-resume").click();
  await expect(ivan.getByTestId("space-banner")).toHaveCount(0);
  await laura.goto("/inicio");
  await expect(laura.getByTestId("space-banner")).toHaveCount(0);
});

test("ocultar un espacio en pausa solo cambia la lista propia", async ({ browser }) => {
  const laura = (await newSession(browser, "laura")).page;
  // Un segundo espacio para tener a dónde volver.
  await laura.goto("/empezar");
  await laura.getByTestId("create-space").click();
  await laura.getByTestId("go-to-space").click();
  await laura.waitForURL("**/inicio");
  await laura.getByTestId("space-current").click();
  await laura.getByTestId("space-option").filter({ hasText: "Con Iván" }).click();
  await expect(laura.getByTestId("space-current")).toContainText("Con Iván");

  await pause(laura);
  await laura.getByTestId("hide-space").click();
  await expect(laura.getByTestId("hidden-spaces")).toContainText("Con Iván");
  await laura.goto("/inicio");
  await expect(laura.getByTestId("space-current")).not.toContainText("Con Iván");
  await laura.getByTestId("space-current").click();
  await expect(laura.getByTestId("space-option")).toHaveCount(1);

  const ivan = (await newSession(browser, "ivan")).page;
  await expect(ivan.getByTestId("space-current")).toContainText("Con Laura");
  await expect(ivan.getByTestId("paused-notice")).toContainText("Laura puso este espacio en pausa");

  await laura.goto("/perfil");
  await laura.getByTestId("unhide-space").click();
  await expect(laura.getByTestId("hidden-spaces")).toHaveCount(0);
  await ivan.reload();
  await expect(ivan.getByTestId("paused-notice")).toBeVisible();
});

test("un espacio de dos solo se borra si la otra persona aprueba, y hay plazo para cancelar", async ({ browser }) => {
  const { laura, ivan } = await pair(browser);
  await laura.goto("/perfil");
  await laura.getByTestId("delete-space").click();
  await expect(laura.getByTestId("delete-confirm")).toContainText("Tú no puedes borrarlo sin su respuesta");
  await laura.getByTestId("confirm-space").click();
  await expect(laura.getByTestId("deletion-requested")).toContainText("Falta que Iván lo apruebe");
  await expect(laura.getByTestId("approve-deletion")).toHaveCount(0);
  await expect(laura.getByTestId("deletion-scheduled")).toHaveCount(0);

  await ivan.goto("/perfil");
  await ivan.getByTestId("approve-deletion").click();
  await expect(ivan.getByTestId("approve-confirm")).toContainText("en 7 días");
  await expectNoSeriousViolations(ivan);
  await ivan.getByTestId("confirm-space").click();
  await expect(ivan.getByTestId("deletion-scheduled")).toBeVisible();

  await laura.goto("/inicio");
  await expect(laura.getByTestId("deletion-scheduled")).toContainText("se borrará el");
  await laura.getByTestId("banner-cancel-deletion").click();
  await expect(laura.getByTestId("space-banner")).toHaveCount(0);
  await ivan.reload();
  await expect(ivan.getByTestId("delete-space")).toBeVisible();
});

test("quien está solo en un espacio puede programar su borrado y cancelarlo", async ({ page }) => {
  await signIn(page, "extrano");
  await page.getByTestId("create-space").click();
  await page.getByTestId("go-to-space").click();
  await page.waitForURL("**/inicio");
  await page.goto("/perfil");
  await page.getByTestId("delete-space").click();
  await page.getByTestId("confirm-space").click();
  await expect(page.getByTestId("deletion-scheduled")).toBeVisible();
  await page.getByTestId("banner-cancel-deletion").click();
  await expect(page.getByTestId("deletion-scheduled")).toHaveCount(0);
});

async function scheduleAccountDeletion(page: Page) {
  await page.getByTestId("delete-account").click();
  const form = page.getByTestId("account-confirm");
  await expect(form).toContainText("las que te escribieron a ti");
  await expect(form.getByRole("button", { name: "Programar el borrado" })).toBeDisabled();
  await form.getByLabel(/borrar/).fill("borrar");
  await form.getByRole("button", { name: "Programar el borrado" }).click();
  await expect(page.getByTestId("account-pending")).toBeVisible();
}

test("borrar la cuenta se programa, pausa los espacios y se puede cancelar", async ({ browser }) => {
  const { laura, ivan } = await pair(browser);
  await laura.goto("/perfil");
  await scheduleAccountDeletion(laura);
  await noHorizontalOverflow(laura);

  await ivan.goto("/inicio");
  await expect(ivan.getByTestId("paused-notice")).toContainText("La cuenta de Laura se borrará el");

  // Puede salir, volver a entrar y arrepentirse.
  await laura.context().clearCookies();
  await signIn(laura, "laura");
  await laura.getByTestId("banner-cancel-account").click();
  await expect(laura.getByTestId("space-banner")).toHaveCount(0);
  await ivan.reload();
  await expect(ivan.getByTestId("space-banner")).toHaveCount(0);
});

test("una cuenta sin espacio puede borrarse desde la bienvenida", async ({ page }) => {
  await signIn(page, "extrano");
  await scheduleAccountDeletion(page);
  await page.reload();
  await expect(page.getByTestId("account-pending")).toContainText("se borrará el");
  await expectNoSeriousViolations(page);
  await page.getByTestId("cancel-account-deletion").click();
  await expect(page.getByTestId("delete-account")).toBeVisible();
});

test("las tareas programadas no responden sin el secreto", async ({ request }) => {
  for (const path of ["/api/cron/purge", "/api/cron/deliver"]) {
    for (const headers of [undefined, { authorization: "Bearer " }, { authorization: "Bearer undefined" }]) {
      expect((await request.get(path, { headers })).status(), path).toBe(401);
    }
  }
});
