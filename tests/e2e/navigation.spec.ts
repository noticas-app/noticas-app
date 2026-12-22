import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { noHorizontalOverflow, openCorners as openSheet, resetData, signIn } from "./helpers";

// Cómo se llega a cada rincón: en el móvil, la hoja de «Rincones» de la barra
// inferior; en el escritorio, la columna lateral. Corre en los dos proyectos.

const CORNERS = [
  { label: "Nuestra playlist", href: "/playlist", heading: "Nuestra playlist" },
  { label: "Vales de cariño", href: "/vales", heading: "Vales de cariño" },
  { label: "Cajita de planes", href: "/recuerdos#planes", heading: "Cajita de planes" },
  { label: "Recuerdos", href: "/recuerdos", heading: "Recuerdos" },
  { label: "Guardadas", href: "/guardadas", heading: "Cositas que quiero guardar" },
] as const;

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

/** Pantalla baja: la cajita queda muy por debajo del pliegue y llegar a ella exige desplazarse. */
const shortScreen = (page: Page) => page.setViewportSize({ width: page.viewportSize()!.width, height: 480 });

/** La cajita quedó arriba del todo: hubo salto, no basta con que asome. */
async function expectScrolledToPlans(page: Page) {
  await expect.poll(() => page.evaluate(() => Math.abs(Math.round(document.getElementById("planes")?.getBoundingClientRect().top ?? 9999)))).toBeLessThanOrEqual(1);
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(300);
}

/**
 * Red lenta: la precarga de Recuerdos pasa (trae el esqueleto) y el contenido
 * queda retenido hasta llamar a `release`. `ready` espera a esa precarga.
 */
async function slowMemories(page: Page) {
  let release!: () => void;
  const held = new Promise<void>((resolve) => { release = resolve; });
  let prefetched = 0;
  await page.route((url) => url.pathname === "/recuerdos", async (route) => {
    const headers = route.request().headers();
    if (headers["next-router-prefetch"]) {
      await route.fulfill({ response: await route.fetch() });
      prefetched++;
      return;
    }
    if (headers["rsc"]) await held;
    await route.continue();
  });
  const ready = async () => {
    await expect.poll(() => prefetched).toBeGreaterThan(0);
    // La precarga llega en varias peticiones: se espera a que dejen de llegar.
    let seen = 0;
    await expect.poll(() => { const quiet = seen === prefetched; seen = prefetched; return quiet; }, { intervals: [500] }).toBe(true);
  };
  return { ready, release };
}

/** Toca el enlace a la cajita con el contenido retenido y comprueba el salto cuando llega. */
async function reachPlansLate(page: Page, link: Locator, slow: Awaited<ReturnType<typeof slowMemories>>) {
  await link.scrollIntoViewIfNeeded();
  await slow.ready();
  await link.click();
  await expect(page).toHaveURL(/\/recuerdos#planes$/);
  // Primero solo el esqueleto: el ancla todavía no existe.
  await expect(page.getByTestId("loading")).toBeVisible();
  await expect(page.locator("#planes")).toHaveCount(0);
  slow.release();
  await expectScrolledToPlans(page);
}

// Varias pruebas retienen peticiones, y en WebKit `page.route` no ve las de una
// página controlada por el service worker (que además las deja pasar tal cual).
test.use({ serviceWorkers: "block" });

test.beforeEach(async ({ page }) => {
  await resetData(page);
});

test("desde el rinconcito de Inicio se llega a la cajita aunque el contenido tarde", async ({ page }) => {
  await shortScreen(page);
  const slow = await slowMemories(page);
  await signIn(page, "ivan");
  await reachPlansLate(page, page.getByRole("navigation", { name: "Rinconcitos" }).getByRole("link", { name: "Cajita de planes" }), slow);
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
    await expect(dialog.getByRole("link")).toHaveText(CORNERS.map((c) => c.label));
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

  for (const c of CORNERS) {
    test(`desde la hoja se llega a ${c.label} y la hoja se cierra`, async ({ page }) => {
      if (c.href.includes("#")) await shortScreen(page);
      await signIn(page, "ivan");
      await openSheet(page);
      await choice(page, c.label).click();
      await expect(page).toHaveURL(new RegExp(`${c.href}$`));
      await expect(sheet(page)).toHaveCount(0);
      await expect(page.getByRole("heading", { name: c.heading, exact: true })).toBeVisible();
      if (c.href.includes("#")) await expectScrolledToPlans(page);
      await expect(trigger(page)).toHaveAttribute("aria-expanded", "false");
      await expect(trigger(page)).toBeFocused();
    });
  }

  test("desde la hoja se llega a la cajita aunque el contenido tarde", async ({ page }) => {
    await shortScreen(page);
    const slow = await slowMemories(page);
    await signIn(page, "ivan");
    await openSheet(page);
    await reachPlansLate(page, choice(page, "Cajita de planes"), slow);
    await expect(sheet(page)).toHaveCount(0);
  });

  test("volver atrás la cierra aunque solo cambie el ancla o la consulta", async ({ page }) => {
    await signIn(page, "ivan");
    // Marca de «misma página»: si atrás recargara, la hoja se iría por eso y no probaría nada.
    const mark = () => page.evaluate(() => { document.body.dataset.same = "si"; });
    const stillMarked = () => expect(page.locator("body")).toHaveAttribute("data-same", "si");

    await page.goto("/recuerdos");
    await openSheet(page);
    await choice(page, "Cajita de planes").click();
    await expect(page).toHaveURL(/\/recuerdos#planes$/);
    await mark();
    await openSheet(page);
    await page.goBack();
    await expect(page).toHaveURL(/\/recuerdos$/);
    await expect(sheet(page)).toHaveCount(0);
    await stillMarked();

    await page.goto("/noticas");
    await openSheet(page); // ya hidratada: la pestaña navega sin recargar
    await page.keyboard.press("Escape");
    await mark();
    await page.getByRole("navigation", { name: "Secciones de noticas" }).getByRole("link", { name: "Enviadas" }).click();
    await expect(page).toHaveURL(/\/noticas\?ver=enviadas$/);
    await openSheet(page);
    await page.goBack();
    await expect(page).toHaveURL(/\/noticas$/);
    await expect(sheet(page)).toHaveCount(0);
    await stillMarked();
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

  test("también se cierra al elegir la página actual o un ancla de ella", async ({ page }) => {
    await shortScreen(page);
    await signIn(page, "ivan");
    await page.goto("/playlist");
    await openSheet(page);
    await choice(page, "Nuestra playlist").click();
    await expect(sheet(page)).toHaveCount(0);
    await expect(page).toHaveURL(/\/playlist$/);

    await page.goto("/recuerdos");
    await openSheet(page);
    await choice(page, "Cajita de planes").click();
    await expect(sheet(page)).toHaveCount(0);
    await expect(page).toHaveURL(/\/recuerdos#planes$/);
    await expectScrolledToPlans(page);

    await openSheet(page);
    await choice(page, "Recuerdos").click();
    await expect(sheet(page)).toHaveCount(0);
    await expect(page).toHaveURL(/\/recuerdos$/);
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
    await expect(sheet(page).getByRole("link")).toHaveText(CORNERS.map((c) => c.label).filter((l) => l !== "Vales de cariño"));
  });

  test("Rincones queda marcado en sus páginas, y en la hoja solo la actual", async ({ page }) => {
    await signIn(page, "ivan");
    const bar = page.getByTestId("bottom-nav");
    for (const [path, label] of [["/playlist", "Nuestra playlist"], ["/vales", "Vales de cariño"], ["/recuerdos", "Recuerdos"], ["/guardadas", "Guardadas"]] as const) {
      await page.goto(path);
      await expect(trigger(page)).toHaveAttribute("aria-current", "true");
      await expect(bar.locator("[aria-current]")).toHaveCount(1);
      await openSheet(page);
      await expect(sheet(page).locator("[aria-current]")).toHaveText([label]);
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
    await expect(side(page).getByRole("link")).toHaveText(["Inicio", "Noticas", ...CORNERS.map((c) => c.label), "Perfil"]);
    for (const c of CORNERS) {
      await side(page).getByRole("link", { name: c.label }).click();
      await expect(page).toHaveURL(new RegExp(`${c.href}$`));
      await expect(page.getByRole("heading", { name: c.heading, exact: true })).toBeVisible();
      // La cajita es un ancla dentro de Recuerdos: la marcada es Recuerdos.
      await expect(side(page).locator("[aria-current='page']")).toHaveText([c.href.includes("#") ? "Recuerdos" : c.label]);
    }
    await expect(sheet(page)).toHaveCount(0);
    await noHorizontalOverflow(page);
  });

  test("desde la columna se llega a la cajita, también cuando el contenido tarda", async ({ page }) => {
    await shortScreen(page);
    const slow = await slowMemories(page);
    await signIn(page, "ivan");
    await reachPlansLate(page, side(page).getByRole("link", { name: "Cajita de planes" }), slow);
  });

  test("con los vales apagados en Perfil, la columna no los ofrece", async ({ page }) => {
    await signIn(page, "ivan");
    await turnVouchersOff(page);
    await expect(side(page).getByRole("link", { name: "Vales de cariño" })).toHaveCount(0);
    await expect(side(page).getByRole("link", { name: "Nuestra playlist" })).toBeVisible();
  });
});
