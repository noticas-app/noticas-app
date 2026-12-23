import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { noHorizontalOverflow, openCorners as openSheet, resetData, signIn } from "./helpers";

// Cómo se llega a cada rincón: en el móvil, la hoja de «Rincones» de la barra
// inferior; en el escritorio, la columna lateral. Corre en los dos proyectos.

const CORNERS = [
  { label: "Compromisos", href: "/compromisos", heading: "Compromisos" },
  { label: "Nosotros", href: "/nosotros", heading: "Nosotros" },
  { label: "Nuestra playlist", href: "/playlist", heading: "Nuestra playlist" },
  { label: "Vales de cariño", href: "/vales", heading: "Vales de cariño" },
  { label: "Cajita de planes", href: "/planes", heading: "Cajita de planes" },
  { label: "Recuerdos", href: "/recuerdos", heading: "Recuerdos" },
  { label: "Guardadas", href: "/guardadas", heading: "Cositas que quiero guardar" },
] as const;

// Con algo pendiente, «Compromisos» lleva además su número: se compara el comienzo.
const named = (label: string) => new RegExp(`^${label}`);
const trigger = (page: Page) => page.getByTestId("corners-open");
const sheet = (page: Page) => page.getByTestId("corners-sheet");
const choice = (page: Page, label: string) => sheet(page).getByRole("link", { name: label });

/** El interruptor de «Vales de cariño» en Perfil, esperando a que quede guardado. */
async function turnVouchersOff(page: Page) {
  // Antes de hidratar, el toque solo marca la casilla y no guarda nada: la
  // señal de que sirvió es la server action; sin ella se recarga y se repite.
  await expect(async () => {
    await page.goto("/perfil");
    const input = page.getByTestId("pref-vales");
    if (!(await input.isChecked())) return;
    await Promise.all([
      page.waitForResponse((r) => r.request().method() === "POST" && Boolean(r.request().headers()["next-action"]), { timeout: 3000 }),
      input.locator("xpath=..").click(),
    ]);
  }).toPass({ timeout: 20_000 });
}

// Una prueba retiene peticiones, y en WebKit `page.route` no ve las de una
// página controlada por el service worker (que además las deja pasar tal cual).
test.use({ serviceWorkers: "block" });

test.beforeEach(async ({ page }) => {
  await resetData(page);
});

test("desde el rinconcito de Inicio se llega a la cajita", async ({ page }) => {
  await signIn(page, "ivan");
  await page.getByRole("navigation", { name: "Rinconcitos" }).getByRole("link", { name: "Cajita de planes" }).click();
  await expect(page).toHaveURL(/\/planes$/);
  await expect(page.getByRole("heading", { name: "Cajita de planes", level: 1 })).toBeVisible();
});

test.describe("móvil: hoja de Rincones", () => {
  test.skip(({ viewport }) => viewport!.width >= 1024, "en el escritorio no hay barra inferior");

  test("la barra ofrece Rincones, que abre la hoja sin cambiar de pantalla", async ({ page }) => {
    await signIn(page, "ivan");
    const bar = page.getByTestId("bottom-nav");
    await expect(bar.getByRole("link")).toHaveText(["Inicio", "Noticas", "", "Perfil"]);
    await expect(bar.getByRole("button", { name: "Rincones" })).toBeVisible();
    await expect(trigger(page)).toHaveAttribute("aria-haspopup", "dialog");
    await expect(trigger(page)).toHaveAttribute("aria-expanded", "false");

    await openSheet(page);
    await expect(page).toHaveURL(/\/inicio$/);
    await expect(trigger(page)).toHaveAttribute("aria-expanded", "true");
    const dialog = page.getByRole("dialog", { name: "Rincones" });
    await expect(dialog).toHaveAttribute("aria-modal", "true");
    await expect(page.getByTestId("corners-close")).toBeFocused();
    await expect(dialog.getByRole("link")).toHaveText(CORNERS.map((c) => named(c.label)));
    for (const c of CORNERS) {
      await expect(choice(page, c.label)).toHaveAttribute("href", c.href);
      expect((await choice(page, c.label).boundingBox())!.height, c.label).toBeGreaterThanOrEqual(44);
    }
    // Anclada abajo, dentro de la pantalla.
    await expect.poll(async () => {
      const box = (await sheet(page).boundingBox())!;
      return Math.round(box.y + box.height);
    }).toBe(page.viewportSize()!.height);
    await noHorizontalOverflow(page);
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    expect(results.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);
  });

  // iPhone SE (375×667) y el teléfono más pequeño que aún se ve (320×568).
  for (const size of [{ width: 375, height: 667 }, { width: 320, height: 568 }]) {
    test(`en ${size.width}×${size.height} las siete entradas caben sin desplazar la hoja`, async ({ page }) => {
      await page.setViewportSize(size);
      await signIn(page, "ivan");
      await openSheet(page);
      await expect(sheet(page).getByRole("link")).toHaveCount(CORNERS.length);
      for (const c of CORNERS) await expect(choice(page, c.label)).toBeInViewport({ ratio: 1 });
      expect(await sheet(page).evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(0);
      await noHorizontalOverflow(page);
    });
  }

  for (const c of CORNERS) {
    test(`desde la hoja se llega a ${c.label} y la hoja se cierra`, async ({ page }) => {
      await signIn(page, "ivan");
      await openSheet(page);
      await choice(page, c.label).click();
      await expect(page).toHaveURL(new RegExp(`${c.href}$`));
      await expect(sheet(page)).toHaveCount(0);
      await expect(page.getByRole("heading", { name: c.heading, exact: true })).toBeVisible();
      await expect(trigger(page)).toHaveAttribute("aria-expanded", "false");
      await expect(trigger(page)).toBeFocused();
    });
  }

  test("volver atrás la cierra aunque solo cambie la consulta", async ({ page }) => {
    await signIn(page, "ivan");
    await page.goto("/noticas");
    await openSheet(page); // ya hidratada: la pestaña navega sin recargar
    await page.keyboard.press("Escape");
    // Marca de «misma página»: si atrás recargara, la hoja se iría por eso y no probaría nada.
    await page.evaluate(() => { document.body.dataset.same = "si"; });
    await page.getByRole("navigation", { name: "Secciones de noticas" }).getByRole("link", { name: "Enviadas" }).click();
    await expect(page).toHaveURL(/\/noticas\?ver=enviadas$/);
    await openSheet(page);
    await page.goBack();
    await expect(page).toHaveURL(/\/noticas$/);
    await expect(sheet(page)).toHaveCount(0);
    await expect(page.locator("body")).toHaveAttribute("data-same", "si");
  });

  test("se cierra si la pantalla pasa al ancho de escritorio", async ({ page }) => {
    await signIn(page, "ivan");
    await openSheet(page);
    const { width, height } = page.viewportSize()!;
    await page.setViewportSize({ width: 1024, height });
    await expect(sheet(page)).toHaveCount(0);
    await page.setViewportSize({ width, height });
    await expect(trigger(page)).toHaveAttribute("aria-expanded", "false");
  });

  test("se cierra con el botón, con Escape, tocando fuera y al volver atrás", async ({ page }) => {
    await signIn(page, "ivan");

    await openSheet(page);
    await page.getByTestId("corners-close").click();
    await expect(sheet(page)).toHaveCount(0);
    await expect(trigger(page)).toBeFocused();

    await openSheet(page);
    await page.keyboard.press("Escape");
    await expect(sheet(page)).toHaveCount(0);
    await expect(trigger(page)).toBeFocused();

    await openSheet(page);
    // Tocar la hoja (no un destino) no la cierra; tocar el fondo, sí.
    await sheet(page).getByRole("heading", { name: "Rincones" }).click();
    await expect(sheet(page)).toBeVisible();
    await page.mouse.click(195, 30);
    await expect(sheet(page)).toHaveCount(0);
    await expect(trigger(page)).toBeFocused();
    await expect(trigger(page)).toHaveAttribute("aria-expanded", "false");
    await expect(page).toHaveURL(/\/inicio$/);

    await page.getByTestId("bottom-nav").getByRole("link", { name: "Perfil" }).click();
    await page.waitForURL("**/perfil");
    await openSheet(page);
    await page.goBack();
    await expect(page).toHaveURL(/\/inicio$/);
    await expect(sheet(page)).toHaveCount(0);
  });

  test("también se cierra al elegir la página actual", async ({ page }) => {
    await signIn(page, "ivan");
    for (const [path, label] of [["/playlist", "Nuestra playlist"], ["/planes", "Cajita de planes"]] as const) {
      await page.goto(path);
      await openSheet(page);
      await choice(page, label).click();
      await expect(sheet(page)).toHaveCount(0);
      await expect(page).toHaveURL(new RegExp(`${path}$`));
    }
  });

  test("mientras la página llega, lo tocado se atenúa y la hoja espera", async ({ page }) => {
    await signIn(page, "ivan");
    let release!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    await page.route((url) => url.pathname === "/playlist", async (route) => {
      await held;
      await route.continue();
    });
    await page.goto("/perfil");
    await openSheet(page);
    await choice(page, "Nuestra playlist").click();
    await expect(choice(page, "Nuestra playlist").locator("[data-link-pending]")).toHaveCount(1);
    await expect(choice(page, "Nuestra playlist")).toHaveCSS("filter", "opacity(0.6)");
    release();
    await expect(page).toHaveURL(/\/playlist$/);
    await expect(sheet(page)).toHaveCount(0);
  });

  test("con los vales apagados en Perfil, la hoja no los ofrece", async ({ page }) => {
    await signIn(page, "ivan");
    await turnVouchersOff(page);
    // Sin recargar: la preferencia llega al menú con la misma respuesta.
    await openSheet(page);
    await expect(sheet(page).getByRole("link")).toHaveText(CORNERS.map((c) => c.label).filter((l) => l !== "Vales de cariño").map(named));
  });

  test("Rincones queda marcado en sus páginas, y en la hoja solo la actual", async ({ page }) => {
    await signIn(page, "ivan");
    const bar = page.getByTestId("bottom-nav");
    for (const [path, label] of [["/compromisos", "Compromisos"], ["/nosotros", "Nosotros"], ["/playlist", "Nuestra playlist"], ["/vales", "Vales de cariño"], ["/planes", "Cajita de planes"], ["/recuerdos", "Recuerdos"], ["/guardadas", "Guardadas"]] as const) {
      await page.goto(path);
      await expect(trigger(page)).toHaveAttribute("aria-current", "true");
      await expect(bar.locator("[aria-current]")).toHaveCount(1);
      await openSheet(page);
      await expect(sheet(page).locator("[aria-current]")).toHaveText([named(label)]);
    }
    for (const [path, label] of [["/inicio", "Inicio"], ["/noticas", "Noticas"], ["/perfil", "Perfil"]] as const) {
      await page.goto(path);
      await expect(bar.locator("[aria-current]")).toHaveText([label]);
      await expect(trigger(page)).not.toHaveAttribute("aria-current");
    }
  });

  test("con menos movimiento la hoja no se desplaza", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await signIn(page, "ivan");
    await openSheet(page);
    expect(parseFloat(await sheet(page).evaluate((el) => getComputedStyle(el).animationDuration))).toBeLessThanOrEqual(0.001);
  });
});

test.describe("escritorio: columna lateral", () => {
  test.skip(({ viewport }) => viewport!.width < 1024, "la columna solo existe desde 1024 px");

  const side = (page: Page) => page.getByRole("navigation", { name: "Principal" });

  test("lista cada rincón, se llega con un clic y solo uno queda marcado", async ({ page }) => {
    await signIn(page, "ivan");
    await expect(trigger(page)).toBeHidden();
    await expect(side(page).getByRole("link")).toHaveText(["Inicio", "Noticas", ...CORNERS.map((c) => named(c.label)), "Perfil"]);
    for (const c of CORNERS) {
      await side(page).getByRole("link", { name: c.label }).click();
      await expect(page).toHaveURL(new RegExp(`${c.href}$`));
      await expect(page.getByRole("heading", { name: c.heading, exact: true })).toBeVisible();
      await expect(side(page).locator("[aria-current='page']")).toHaveText([named(c.label)]);
    }
    await expect(sheet(page)).toHaveCount(0);
    await noHorizontalOverflow(page);
  });

  test("con los vales apagados en Perfil, la columna no los ofrece", async ({ page }) => {
    await signIn(page, "ivan");
    await turnVouchersOff(page);
    await expect(side(page).getByRole("link", { name: "Vales de cariño" })).toHaveCount(0);
    await expect(side(page).getByRole("link", { name: "Nuestra playlist" })).toBeVisible();
  });
});
