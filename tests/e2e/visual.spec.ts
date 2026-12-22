import { expect, test } from "@playwright/test";
import { noHorizontalOverflow, openClosedNote, resetData, signIn } from "./helpers";

// Capturas de validación visual en los viewports del brief. Se guardan en
// docs/screenshots para revisarlas a ojo; no son comparaciones de píxeles.
const VIEWPORTS = [
  [375, 812], [390, 844], [430, 932], [768, 1024], [1440, 900],
] as const;
const PAGES = [
  ["bienvenida", "/", false],
  ["entrar", "/entrar", false],
  ["inicio", "/inicio", true],
  ["noticas", "/noticas", true],
  ["escribir", "/escribir", true],
  ["recuerdos", "/recuerdos", true],
  ["planes", "/planes", true],
  ["perfil", "/perfil", true],
] as const;

test.describe.configure({ mode: "serial" });

for (const [w, h] of VIEWPORTS) {
  test(`capturas ${w}×${h}`, async ({ page }, info) => {
    test.skip(info.project.name !== "chromium-mobile" && w < 1000, "un solo proyecto por tamaño");
    test.skip(info.project.name === "chromium-mobile" && w >= 1000, "escritorio en su proyecto");
    await resetData(page);
    await page.setViewportSize({ width: w, height: h });
    for (const [name, path, auth] of PAGES) {
      if (auth && !page.url().includes("/inicio") && !(await page.context().cookies()).some((c) => c.name === "noticas_preview_user")) {
        await signIn(page, "laura");
      }
      await page.goto(path);
      await page.waitForTimeout(name === "bienvenida" ? 1800 : 700);
      await noHorizontalOverflow(page);
      await page.screenshot({ path: `docs/screenshots/${name}-${w}x${h}.jpg`, type: "jpeg", quality: 82, fullPage: true });
    }
    // Lectura de una notica.
    await page.goto("/inicio");
    await page.getByTestId("note-card").first().click();
    await page.waitForURL(/\/notica\//);
    await page.waitForTimeout(900);
    // Si está sin abrir, se abre y se espera a que terminen el desdoblado y el efecto.
    if (await page.getByTestId("closed-note").isVisible()) {
      await openClosedNote(page);
      await page.waitForTimeout(2500);
    }
    await expect(page.getByTestId("note-sheet")).toBeVisible();
    await page.screenshot({ path: `docs/screenshots/lectura-${w}x${h}.jpg`, type: "jpeg", quality: 82, fullPage: true });
  });
}
