import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { newSession, noHorizontalOverflow, openCorners, resetData, signIn } from "./helpers";

// «Compromisos»: proponer, pedir cambios, firmar y que lo firmado ya no se toque.
// Que nadie pueda saltárselo se prueba contra PostgreSQL (`npm run test:db`);
// aquí se prueba lo que se ve y se toca.

// Una prueba retiene peticiones, y en WebKit `page.route` no ve las de una
// página controlada por el service worker.
test.use({ serviceWorkers: "block" });

test.beforeEach(async ({ page }) => {
  await resetData(page);
});

const pending = (page: Page) => page.getByTestId("pending-commitment");
const sealed = (page: Page) => page.getByTestId("sealed-commitment");
const card = (page: Page, title: string) => pending(page).filter({ hasText: title });

/** Antes de hidratar el toque se pierde: se insiste hasta que abra. */
async function openWith(page: Page, button: ReturnType<Page["getByTestId"]>, shows: ReturnType<Page["getByTestId"]>) {
  await expect(async () => {
    if (await button.isVisible()) await button.click({ timeout: 1000 });
    await expect(shows).toBeVisible({ timeout: 3000 });
  }).toPass({ timeout: 15_000 });
}

async function propose(page: Page, title: string, detail = "") {
  await page.goto("/compromisos");
  await openWith(page, page.getByTestId("commitment-new"), page.getByTestId("commitment-form"));
  await page.getByTestId("commitment-title").fill(title);
  if (detail) await page.getByTestId("commitment-detail").fill(detail);
  await page.getByTestId("commitment-save").click();
  await expect(card(page, title)).toBeVisible();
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

test("proponer, avisar en Inicio, firmar con confirmación y quedar sellado para las dos personas", async ({ browser, page }) => {
  await signIn(page, "ivan");
  await propose(page, "Cocinar juntos los viernes", "Así sea algo sencillo.");
  await expect(card(page, "Cocinar juntos").getByTestId("commitment-status")).toContainText("Falta la firma de Laura");
  await expect(card(page, "Cocinar juntos").getByTestId("commitment-sign")).toHaveCount(0);

  const laura = await newSession(browser, "laura");
  // El de ejemplo de Laura es suyo: este es el único que espera su firma.
  await expect(laura.page.getByTestId("pending-sign")).toContainText("1 compromiso espera tu firma");
  await laura.page.getByTestId("pending-sign").click();
  await laura.page.waitForURL("**/compromisos");
  const mine = card(laura.page, "Cocinar juntos");
  await expect(mine.getByTestId("commitment-edit")).toHaveCount(0);
  await openWith(laura.page, mine.getByTestId("commitment-sign"), mine.getByTestId("sign-confirm"));
  await expect(mine.getByTestId("sign-confirm")).toContainText("nunca se podrá editar ni borrar");
  await expect(mine.getByTestId("sign-confirm")).toBeFocused();
  // Volver atrás no firma nada.
  await mine.getByRole("button", { name: "Todavía no" }).click();
  await expect(mine.getByTestId("sign-confirm")).toHaveCount(0);
  await mine.getByTestId("commitment-sign").click();
  await mine.getByTestId("sign-confirm-yes").click();

  const done = sealed(laura.page).filter({ hasText: "Cocinar juntos" });
  await expect(done.getByTestId("commitment-since")).toContainText(/Rige desde el \d{1,2} de \p{L}+ de \d{4}/u);
  await expect(done.getByTestId("commitment-names")).toHaveText("Firmado por Iván y Laura");
  await expect(done.getByRole("button")).toHaveCount(0);
  await expect(card(laura.page, "Cocinar juntos")).toHaveCount(0);

  await page.goto("/compromisos");
  await expect(sealed(page).filter({ hasText: "Cocinar juntos" })).toBeVisible();
  await expect(sealed(page).getByRole("button")).toHaveCount(0);
  await laura.page.goto("/inicio");
  await expect(laura.page.getByTestId("pending-sign")).toHaveCount(0);
  await laura.ctx.close();
});

test("pedir un cambio: quien propuso lo ve, lo atiende y entonces se firma", async ({ browser, page }) => {
  await signIn(page, "ivan");
  await propose(page, "Llamarnos al llegar");
  const laura = await newSession(browser, "laura");
  await laura.page.goto("/compromisos");
  const theirs = card(laura.page, "Llamarnos al llegar");
  await openWith(laura.page, theirs.getByTestId("commitment-ask"), theirs.getByTestId("change-form"));
  await theirs.getByTestId("change-message").fill("Que sea escribir, no siempre puedo llamar.");
  await theirs.getByTestId("change-send").click();
  await expect(theirs.getByTestId("commitment-status")).toContainText("Pediste un cambio");

  await page.goto("/inicio");
  await expect(page.getByTestId("pending-review")).toContainText("Te pidieron un cambio");
  await page.goto("/compromisos");
  const mine = card(page, "Llamarnos al llegar");
  await expect(mine.getByTestId("commitment-request")).toContainText("no siempre puedo llamar");
  await openWith(page, mine.getByTestId("commitment-edit"), mine.getByTestId("commitment-edit-form"));
  await page.getByTestId("commitment-title").fill("Escribirnos al llegar");
  await page.getByTestId("commitment-save").click();
  await expect(card(page, "Escribirnos al llegar").getByTestId("commitment-request")).toHaveCount(0);

  await laura.page.goto("/compromisos");
  const next = card(laura.page, "Escribirnos al llegar");
  await openWith(laura.page, next.getByTestId("commitment-sign"), next.getByTestId("sign-confirm"));
  await next.getByTestId("sign-confirm-yes").click();
  await expect(sealed(laura.page).filter({ hasText: "Escribirnos al llegar" })).toBeVisible();
  await laura.ctx.close();
});

test("si el texto cambió entre leer y firmar, la firma falla y se muestra el nuevo", async ({ browser, page }) => {
  await signIn(page, "ivan");
  await propose(page, "Ver el amanecer una vez al mes");
  const laura = await newSession(browser, "laura", { serviceWorkers: "block" });
  // Sin sincronización: su pantalla se queda con lo que leyó.
  await laura.page.route("**/api/preview/version", (route) => route.abort());
  await laura.page.goto("/compromisos");
  const theirs = card(laura.page, "Ver el amanecer");
  await openWith(laura.page, theirs.getByTestId("commitment-sign"), theirs.getByTestId("sign-confirm"));

  const mine = card(page, "Ver el amanecer");
  await openWith(page, mine.getByTestId("commitment-edit"), mine.getByTestId("commitment-edit-form"));
  await page.getByTestId("commitment-title").fill("Ver el amanecer cada semana");
  await page.getByTestId("commitment-save").click();
  await expect(card(page, "cada semana")).toBeVisible();

  await theirs.getByTestId("sign-confirm-yes").click();
  const changed = card(laura.page, "Ver el amanecer cada semana");
  await expect(changed.getByTestId("commitment-changed")).toBeVisible();
  await expect(changed.getByTestId("commitment-error")).toContainText("El texto cambió");
  await expect(changed.getByTestId("commitment-sign")).toHaveCount(0);
  await expect(sealed(laura.page).filter({ hasText: "amanecer" })).toHaveCount(0);

  // Después de leerlo, sí.
  await changed.getByTestId("commitment-reread").click();
  await changed.getByTestId("commitment-sign").click();
  await expect(changed.getByTestId("sign-confirm")).toContainText("cada semana");
  await changed.getByTestId("sign-confirm-yes").click();
  await expect(sealed(laura.page).filter({ hasText: "cada semana" })).toBeVisible();
  await laura.ctx.close();
});

test("si el texto cambia con la confirmación abierta, se cierra y avisa antes de dejar firmar", async ({ browser, page }) => {
  await signIn(page, "ivan");
  await propose(page, "Apagar el celular en la cena");
  const laura = await newSession(browser, "laura");
  await laura.page.goto("/compromisos");
  const theirs = card(laura.page, "Apagar el celular");
  await openWith(laura.page, theirs.getByTestId("commitment-sign"), theirs.getByTestId("sign-confirm"));

  const mine = card(page, "Apagar el celular");
  await openWith(page, mine.getByTestId("commitment-edit"), mine.getByTestId("commitment-edit-form"));
  await page.getByTestId("commitment-detail").fill("También en el almuerzo.");
  await page.getByTestId("commitment-save").click();

  await expect(theirs.getByTestId("commitment-changed")).toBeVisible({ timeout: 10_000 });
  await expect(theirs.getByTestId("sign-confirm")).toHaveCount(0);
  await expect(theirs.getByTestId("commitment-text")).toHaveText("También en el almuerzo.");
  await laura.ctx.close();
});

test("quien propuso lo puede retirar, con confirmación", async ({ page }) => {
  await signIn(page, "ivan");
  await propose(page, "Algo que me arrepentí de proponer");
  const mine = card(page, "me arrepentí");
  await openWith(page, mine.getByTestId("commitment-withdraw"), mine.getByTestId("commitment-withdraw-confirm"));
  await mine.getByTestId("commitment-withdraw-confirm").click();
  await expect(mine).toHaveCount(0);
});

test("si no se pudo guardar, lo escrito sigue ahí", async ({ page }) => {
  await signIn(page, "ivan");
  await page.goto("/compromisos");
  await openWith(page, page.getByTestId("commitment-new"), page.getByTestId("commitment-form"));
  await page.getByTestId("commitment-save").click();
  await expect(page.getByTestId("commitment-error")).toContainText("título");
  await page.getByTestId("commitment-title").fill("No perder esto");
  await page.getByTestId("commitment-detail").fill("Ni esto.");
  await page.route("**/compromisos", (route) => (route.request().headers()["next-action"] ? route.fulfill({ status: 500, body: "" }) : route.continue()));
  // El aviso empujó el botón detrás de la barra inferior: se sube, como haría la persona.
  await page.getByTestId("commitment-save").evaluate((el) => el.scrollIntoView({ block: "center" }));
  await page.getByTestId("commitment-save").click();
  await expect(page.getByTestId("commitment-error")).toContainText("No pudimos guardar");
  await expect(page.getByTestId("commitment-title")).toHaveValue("No perder esto");
  await expect(page.getByTestId("commitment-detail")).toHaveValue("Ni esto.");
});

test("un pedido que llega con la edición abierta no se borra: se avisa y lo escrito sigue", async ({ browser, page }) => {
  await signIn(page, "ivan");
  await propose(page, "Cenar sin televisor");
  // Sin sincronización: el formulario de Iván no se entera solo.
  await page.route("**/api/preview/version", (route) => route.abort());
  await page.goto("/compromisos");
  const mine = card(page, "Cenar sin televisor");
  await openWith(page, mine.getByTestId("commitment-edit"), mine.getByTestId("commitment-edit-form"));
  await page.getByTestId("commitment-title").fill("Cenar sin pantallas");

  const laura = await newSession(browser, "laura");
  await laura.page.goto("/compromisos");
  const theirs = card(laura.page, "Cenar sin televisor");
  await openWith(laura.page, theirs.getByTestId("commitment-ask"), theirs.getByTestId("change-form"));
  await theirs.getByTestId("change-message").fill("Que también sin celular.");
  await theirs.getByTestId("change-send").click();
  await expect(theirs.getByTestId("commitment-request")).toBeVisible();

  await page.getByTestId("commitment-save").click();
  await expect(page.getByTestId("commitment-error")).toContainText("Te pidieron un cambio");
  await expect(mine.getByTestId("commitment-request")).toContainText("Que también sin celular.");
  await expect(mine.getByTestId("commitment-stale")).toBeVisible();
  await expect(page.getByTestId("commitment-title")).toHaveValue("Cenar sin pantallas");

  await mine.getByTestId("commitment-stale-seen").click();
  await expect(page.getByTestId("commitment-title")).toHaveValue("Cenar sin pantallas");
  await page.getByTestId("commitment-save").click();
  const saved = card(page, "Cenar sin pantallas");
  await expect(saved.getByTestId("commitment-edit-form")).toHaveCount(0);
  await expect(saved.getByTestId("commitment-request")).toHaveCount(0);
  await laura.ctx.close();
});

const drafts = (page: Page) => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("noticas:compromisos")).length);

test("lo que se estaba escribiendo sobrevive a cambiar de pantalla; cancelar, enviar y salir lo olvidan", async ({ browser, page }) => {
  await signIn(page, "ivan");
  await page.goto("/compromisos");
  await openWith(page, page.getByTestId("commitment-new"), page.getByTestId("commitment-form"));
  await page.getByTestId("commitment-title").fill("A medias");
  await page.getByTestId("commitment-detail").fill("Y el detalle.");
  await page.goto("/inicio");
  await page.goto("/compromisos");
  await expect(page.getByTestId("commitment-title")).toHaveValue("A medias");
  await expect(page.getByTestId("commitment-detail")).toHaveValue("Y el detalle.");
  await expect(page.getByTestId("commitment-title")).not.toBeFocused();
  await page.getByTestId("commitment-form").getByRole("button", { name: "Cancelar" }).click();
  await page.reload();
  await expect(page.getByTestId("commitment-new")).toBeVisible();
  await expect(page.getByTestId("commitment-form")).toHaveCount(0);

  await propose(page, "Una caminata los sábados");
  expect(await drafts(page)).toBe(0);
  const mine = card(page, "Una caminata");
  await openWith(page, mine.getByTestId("commitment-edit"), mine.getByTestId("commitment-edit-form"));
  await page.getByTestId("commitment-title").fill("Una caminata los domingos");
  await page.reload();
  await expect(page.getByTestId("commitment-title")).toHaveValue("Una caminata los domingos");
  await page.getByTestId("commitment-save").click();
  // En toda la página: otro compromiso de la semilla también dice «domingos».
  await expect(page.getByTestId("commitment-edit-form")).toHaveCount(0);
  expect(await drafts(page)).toBe(0);

  const laura = await newSession(browser, "laura");
  await laura.page.goto("/compromisos");
  const theirs = card(laura.page, "domingos");
  await openWith(laura.page, theirs.getByTestId("commitment-ask"), theirs.getByTestId("change-form"));
  await theirs.getByTestId("change-message").fill("Mejor en la tarde");
  await laura.page.reload();
  await expect(theirs.getByTestId("change-message")).toHaveValue("Mejor en la tarde");
  await theirs.getByTestId("change-send").click();
  await expect(theirs.getByTestId("commitment-request")).toHaveText("Mejor en la tarde");
  expect(await drafts(laura.page)).toBe(0);

  // Cambiar el pedido parte del que ya está; firmar avisa que sigue abierto.
  await theirs.getByTestId("commitment-ask").click();
  await expect(theirs.getByTestId("change-message")).toHaveValue("Mejor en la tarde");
  await theirs.getByTestId("change-form").getByRole("button", { name: "Cancelar" }).click();
  await theirs.getByTestId("commitment-sign").click();
  await expect(theirs.getByTestId("sign-open-request")).toContainText("tu pedido se descarta");
  await laura.ctx.close();

  // Cerrar sesión borra lo que quedó sin guardar.
  await page.goto("/compromisos");
  await openWith(page, page.getByTestId("commitment-new"), page.getByTestId("commitment-form"));
  await page.getByTestId("commitment-title").fill("No debe quedar en el teléfono");
  expect(await drafts(page)).toBe(1);
  await page.goto("/perfil");
  await expect(async () => {
    await page.getByTestId("sign-out").click({ timeout: 1000 });
    await page.waitForURL((url) => url.pathname === "/", { timeout: 3000 });
  }).toPass({ timeout: 15_000 });
  expect(await drafts(page)).toBe(0);
});

test("mientras se guarda no se puede seguir escribiendo", async ({ page }) => {
  await signIn(page, "ivan");
  await page.goto("/compromisos");
  await openWith(page, page.getByTestId("commitment-new"), page.getByTestId("commitment-form"));
  await page.getByTestId("commitment-title").fill("Con calma");
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/compromisos", async (route) => {
    if (route.request().headers()["next-action"]) await held;
    await route.continue();
  });
  await page.getByTestId("commitment-save").click();
  await expect(page.getByTestId("commitment-title")).toBeDisabled();
  await expect(page.getByTestId("commitment-detail")).toBeDisabled();
  release();
  await expect(card(page, "Con calma")).toBeVisible();
});

test("en pausa se leen y no hay nada que tocar", async ({ browser, page }) => {
  await signIn(page, "ivan");
  const laura = await newSession(browser, "laura");
  await laura.page.goto("/perfil");
  await laura.page.getByTestId("pause-space").click();
  await laura.page.getByTestId("confirm-space").click();
  await expect(laura.page.getByTestId("resume-space")).toBeVisible();

  await page.goto("/compromisos");
  await expect(page.getByTestId("commitments-paused")).toBeVisible();
  await expect(sealed(page)).toHaveCount(1);
  await expect(pending(page)).toHaveCount(1);
  await expect(pending(page).getByRole("button")).toHaveCount(0);
  await expect(page.getByTestId("commitment-new")).toHaveCount(0);
  await page.goto("/inicio");
  await expect(page.getByTestId("pending-sign")).toHaveCount(0);
  await expect(page.getByTestId("pending-badge")).toHaveCount(0);
  await laura.ctx.close();
});

test("sin la otra persona no se puede proponer", async ({ page }) => {
  await signIn(page, "extrano");
  await expect(async () => {
    await page.getByTestId("create-space").click({ timeout: 1000 });
    await expect(page.getByTestId("invite-code")).toBeVisible({ timeout: 3000 });
  }).toPass({ timeout: 15_000 });
  await page.goto("/compromisos");
  await expect(page.getByTestId("commitments-alone")).toBeVisible();
  await expect(page.getByTestId("commitment-new")).toHaveCount(0);
  await expect(page.getByTestId("empty-state")).toBeVisible();
});

test("accesible y sin desbordes, con textos largos y la confirmación abierta", async ({ browser, page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await signIn(page, "ivan");
  await openCorners(page);
  await page.getByTestId("corners-sheet").getByRole("link", { name: "Compromisos" }).click();
  await page.waitForURL("**/compromisos");
  await expect(page.getByRole("heading", { name: "Compromisos", level: 1 })).toBeVisible();
  await expectNoSeriousViolations(page);
  await propose(page, "x".repeat(80), `${"y".repeat(400)}\n${"palabra ".repeat(40)}`);
  await noHorizontalOverflow(page);

  const laura = await newSession(browser, "laura", { viewport: { width: 375, height: 667 } });
  await laura.page.goto("/compromisos");
  const theirs = card(laura.page, "x".repeat(80));
  await openWith(laura.page, theirs.getByTestId("commitment-sign"), theirs.getByTestId("sign-confirm"));
  await expectNoSeriousViolations(laura.page);
  await noHorizontalOverflow(laura.page);
  for (const id of ["sign-confirm-yes"]) {
    expect((await theirs.getByTestId(id).boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  await laura.ctx.close();
});
