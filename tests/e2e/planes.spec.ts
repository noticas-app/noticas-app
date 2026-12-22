import { expect, test, type Page } from "@playwright/test";
import { noHorizontalOverflow, resetData, signIn } from "./helpers";

// «Cajita de planes» en su propia vista: cada rincón muestra solo lo suyo.

test.beforeEach(async ({ page }) => {
  await resetData(page);
});

const plan = (page: Page, text: string) => page.getByRole("main").getByRole("listitem").filter({ hasText: text });

/** La respuesta de la server action que guarda el cambio. */
const saved = (page: Page) => page.waitForResponse((r) => r.request().method() === "POST" && Boolean(r.request().headers()["next-action"]));

async function addPlan(page: Page, text: string) {
  await page.getByTestId("plan-input").fill(text);
  await page.getByRole("button", { name: "Guardar", exact: true }).click();
}

test("la cajita y Recuerdos muestran cada uno solo lo suyo", async ({ page }) => {
  await signIn(page, "ivan");
  const main = page.getByRole("main");
  const otherCorners = main.getByRole("link", { name: /Nuestra playlist|Vales de cariño/ });

  await page.goto("/planes");
  await expect(page).toHaveTitle(/Cajita de planes/);
  await expect(page.getByRole("heading", { name: "Cajita de planes", level: 1 })).toBeVisible();
  await expect(plan(page, "Ver una película en casa")).toBeVisible();
  await expect(page.getByTestId("new-memory")).toHaveCount(0);
  await expect(page.getByTestId("memory-card")).toHaveCount(0);
  await expect(otherCorners).toHaveCount(0);
  await noHorizontalOverflow(page);

  await page.goto("/recuerdos");
  await expect(page.getByTestId("memory-card")).toHaveCount(1);
  await expect(page.getByRole("heading", { name: "Cajita de planes" })).toHaveCount(0);
  await expect(page.getByTestId("plan-input")).toHaveCount(0);
  await expect(main.getByText("Ver una película en casa")).toHaveCount(0);
  await expect(otherCorners).toHaveCount(0);
});

test("anotar, marcar y quitar un plan se guarda", async ({ page }) => {
  await signIn(page, "ivan");
  await page.goto("/planes");
  await addPlan(page, "Aprender a hacer pan");
  // Quitar solo aparece cuando el plan ya volvió guardado desde el servidor.
  const remove = page.getByRole("button", { name: "Quitar «Aprender a hacer pan»" });
  await expect(remove).toBeVisible();

  const done = saved(page);
  await page.getByRole("checkbox", { name: "Marcar «Aprender a hacer pan» como hecho" }).click();
  await done;
  await page.reload();
  await expect(page.getByRole("checkbox", { name: "Marcar «Aprender a hacer pan» como pendiente" })).toHaveAttribute("aria-checked", "true");

  await expect(async () => {
    // Antes de hidratar el toque se pierde: se insiste hasta que se quite.
    if (await remove.isVisible()) await remove.click({ timeout: 1000 });
    await expect(remove).toHaveCount(0, { timeout: 3000 });
  }).toPass({ timeout: 15_000 });
  await page.reload();
  await expect(plan(page, "Ver una película en casa")).toBeVisible();
  await expect(plan(page, "Aprender a hacer pan")).toHaveCount(0);
});
