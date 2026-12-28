import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { newSession, noHorizontalOverflow, openClosedNote, resetData, signIn } from "./helpers";

/** Notes that are only an image, and drawing with a finger inside the composer. */
test.beforeEach(async ({ page }) => { await resetData(page); });

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const photo = { name: "foto.png", mimeType: "image/png", buffer: PNG };

const pad = (page: Page) => page.getByTestId("drawing-pad");
const canvas = (page: Page) => page.getByLabel("Espacio para dibujar");

async function openPad(page: Page) {
  // Before hydration the tap is lost.
  await expect(async () => {
    if (!(await pad(page).isVisible())) await page.getByRole("button", { name: "Dibujo", exact: true }).click({ timeout: 1000 });
    await expect(pad(page)).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 15_000 });
}

async function scribble(page: Page, from = [0.2, 0.2], to = [0.75, 0.6]) {
  const b = (await canvas(page).boundingBox())!;
  await page.mouse.move(b.x + b.width * from[0], b.y + b.height * from[1]);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width * to[0], b.y + b.height * to[1], { steps: 8 });
  await page.mouse.up();
}

/** Pixels of the sheet that are not paper (every ink has a low green channel). */
const inked = (page: Page) => canvas(page).evaluate((el) => {
  const c = el as HTMLCanvasElement;
  const data = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
  let n = 0;
  for (let i = 1; i < data.length; i += 4) if (data[i] < 200) n += 1;
  return n;
});

/** The card shows the picture itself, loaded. */
async function expectPicture(card: Locator) {
  const image = card.getByTestId("image-face").locator("img");
  await image.scrollIntoViewIfNeeded();
  await expect(image).toHaveAttribute("loading", "lazy");
  await expect.poll(() => image.evaluate((i) => (i as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
}

/** Sends the note on screen and returns the path of the newest one written. */
async function send(page: Page) {
  await page.getByTestId("send-note").click();
  await page.waitForURL("**/inicio");
  await page.goto("/noticas?ver=enviadas");
  return (await page.getByTestId("note-card").first().getAttribute("href"))!;
}

async function accessible(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
}

test("una notica de solo imagen se envía, llega y la imagen es la protagonista", async ({ page, browser }) => {
  await signIn(page, "ivan");
  await page.goto("/escribir");
  await page.getByTestId("photo-input").setInputFiles(photo);
  await expect(page.getByAltText("Foto elegida")).toBeVisible();
  const href = await send(page);
  const card = page.getByTestId("note-card").first();
  await expectPicture(card);
  await expect(card).not.toContainText("sin palabras");
  await expect(card.locator("footer")).toContainText("Para Laura");
  await expect(card).toHaveAccessibleName(/solo una imagen/);
  await noHorizontalOverflow(page);
  await accessible(page);

  const { ctx, page: laura } = await newSession(browser, "laura");
  await laura.goto(href);
  // Closed like any other: the image is not there before opening it, in no list either.
  await expect(laura.getByTestId("closed-note")).toBeVisible();
  await expect(laura.getByAltText("Foto adjunta")).toHaveCount(0);
  for (const list of ["/inicio", "/noticas"]) {
    await laura.goto(list);
    await expect(laura.locator(`a[href="${href}"]`).first()).toBeVisible();
    await expect(laura.getByTestId("image-face")).toHaveCount(0);
  }
  await laura.goto(href);
  await openClosedNote(laura);
  const image = laura.getByTestId("image-only").getByAltText("Foto adjunta");
  await expect(image).toBeVisible();
  expect((await image.boundingBox())!.width).toBeGreaterThan(260);
  await expect(laura.getByTestId("note-sheet").locator("p.ink-text")).toHaveCount(0);
  await noHorizontalOverflow(laura);
  await accessible(laura);

  await laura.getByRole("link", { name: "Responder con otra notica" }).click();
  await expect(laura.getByText("Respondiendo a").getByRole("img", { name: "una imagen" })).toBeVisible();
  await laura.getByTestId("note-content").fill("Qué linda");
  await laura.getByTestId("send-note").click();
  await laura.waitForURL("**/inicio");
  await laura.goto("/noticas?ver=enviadas");
  await laura.getByTestId("note-card").filter({ hasText: "Qué linda" }).click();
  await expect(laura.getByRole("link", { name: "En respuesta a una imagen" }).getByRole("img")).toBeVisible();
  await laura.goto(href.replace("/notica/", "/recuerdos?desde="));
  await expect(laura.getByText("Desde la notica").getByRole("img", { name: "una imagen" })).toBeVisible();
  // Opened now, so her cards show the picture.
  await laura.goto("/noticas");
  await expectPicture(laura.locator(`a[href="${href}"]`));
  await ctx.close();
});

test("un dibujo hecho en la app se envía solo, con colores, grosores y deshacer", async ({ page, browser }) => {
  await signIn(page, "ivan");
  await page.goto("/escribir");
  await openPad(page);
  const use = page.getByRole("button", { name: "Usar este dibujo" });
  await expect(use).toBeDisabled();
  await accessible(page);
  await scribble(page);
  await page.getByRole("button", { name: "Rosa" }).click();
  await page.getByRole("button", { name: "Grueso" }).click();
  await scribble(page, [0.2, 0.75], [0.8, 0.8]);
  await expect(canvas(page)).toHaveAttribute("data-strokes", "2");
  const both = await inked(page);
  await page.getByRole("button", { name: "Deshacer" }).click();
  await expect(canvas(page)).toHaveAttribute("data-strokes", "1");
  expect(await inked(page)).toBeLessThan(both);
  await use.click();
  await expect(pad(page)).toHaveCount(0);

  await page.getByRole("button", { name: "Ver cómo se verá" }).click();
  await expect(page.getByTestId("image-only").getByAltText("Dibujo adjunto")).toBeVisible();
  const href = await send(page);

  const { ctx, page: laura } = await newSession(browser, "laura");
  await laura.goto(href);
  await openClosedNote(laura);
  const image = laura.getByTestId("image-only").getByAltText("Dibujo adjunto");
  await expect(image).toBeVisible();
  // The same size whatever the screen it was drawn on.
  await expect.poll(() => image.evaluate((i) => [(i as HTMLImageElement).naturalWidth, (i as HTMLImageElement).naturalHeight])).toEqual([1000, 1250]);
  await ctx.close();
});

test("sin texto ni imagen no se envía, ni quitando la imagen o borrando el texto después", async ({ page }) => {
  const error = page.getByTestId("editor-error");
  await signIn(page, "ivan");
  await page.goto("/escribir");
  await page.getByTestId("send-note").click();
  await expect(error).toHaveText("Escribe algo o agrega una imagen antes de dejarla.");
  await page.getByTestId("photo-input").setInputFiles(photo);
  await page.getByRole("button", { name: "Quitar foto" }).click();
  await page.getByTestId("send-note").click();
  await expect(error).toHaveText("Escribe algo o agrega una imagen antes de dejarla.");

  // With words only, the delivered note cannot be left empty.
  await page.getByTestId("note-content").fill("Solo palabras");
  const plain = await send(page);
  await page.goto(plain);
  await page.getByTestId("edit-note").click();
  await page.getByTestId("edit-content").fill("");
  await page.getByTestId("save-edit").click();
  await expect(page.getByTestId("edit-error")).toHaveText("Escribe algo antes de guardar.");

  // With an image, the words can go and the image stays.
  await page.goto("/escribir");
  await page.getByTestId("note-content").fill("Con foto");
  await page.getByTestId("photo-input").setInputFiles(photo);
  const withImage = await send(page);
  await page.goto(withImage);
  await page.getByTestId("edit-note").click();
  await page.getByTestId("edit-content").fill("");
  await page.getByTestId("save-edit").click();
  await expect(page.getByTestId("image-only").getByAltText("Foto adjunta")).toBeVisible();
});

test("una notica enviada con texto y dibujo no vuelve como borrador", async ({ page }) => {
  await signIn(page, "ivan");
  await page.goto("/escribir");
  await page.getByTestId("note-content").fill("Con dibujito");
  await openPad(page);
  await scribble(page);
  await page.getByRole("button", { name: "Usar este dibujo" }).click();
  // Longer than the autosave delay, so both are kept on the device before sending.
  await page.waitForTimeout(700);
  await page.getByTestId("send-note").click();
  await page.waitForURL("**/inicio");
  await page.goto("/escribir");
  await openPad(page);
  await expect(canvas(page)).toHaveAttribute("data-strokes", "0");
  await page.getByRole("button", { name: "Cerrar", exact: true }).click();
  await expect(page.getByTestId("note-content")).toHaveValue("");
  await expect(page.getByTestId("draft-restored")).toHaveCount(0);
});

test("un borrador de solo dibujo se guarda, se reconoce en la lista y se envía después", async ({ page }) => {
  await signIn(page, "ivan");
  await page.goto("/escribir");
  await openPad(page);
  await scribble(page);
  await page.getByRole("button", { name: "Usar este dibujo" }).click();
  await page.getByRole("button", { name: "Guardar borrador" }).click();
  await expect(page.getByAltText("Dibujo guardado")).toBeVisible();

  await page.goto("/noticas?ver=borradores");
  const card = page.getByTestId("draft-card").first();
  await expectPicture(card);
  await expect(card).not.toContainText("sin palabras");
  await expect(card).toHaveAccessibleName(/Borrador con una imagen/);
  await accessible(page);
  await card.click();
  await expect(page.getByAltText("Dibujo guardado")).toBeVisible();
  const href = await send(page);
  await page.goto(href);
  await expect(page.getByTestId("image-only").getByAltText("Dibujo adjunto")).toBeVisible();
});

test("con el dedo se dibuja sin que la página se mueva", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Real touch events are sent through the Chrome DevTools Protocol.");
  await signIn(page, "ivan");
  await page.goto("/escribir");
  await openPad(page);
  const scrolled = await page.evaluate(() => window.scrollY);
  const touch = await page.context().newCDPSession(page);
  const b = (await canvas(page).boundingBox())!;
  const at = (y: number) => [{ x: b.x + b.width / 2, y: b.y + b.height * y }];
  await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(0.8) });
  for (let y = 7; y >= 2; y -= 1) await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(y / 10) });
  await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(canvas(page)).toHaveAttribute("data-strokes", "1");
  expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);
});

test("un dibujo sin terminar no se pierde por un toque, al girar el teléfono ni al salir", async ({ page }) => {
  await signIn(page, "ivan");
  await page.goto("/escribir");
  await openPad(page);
  await scribble(page);
  await expect(canvas(page)).toHaveAttribute("data-strokes", "1");

  // Closing, Escape and clearing ask first.
  const confirm = page.getByTestId("drawing-confirm");
  await page.getByRole("button", { name: "Cerrar", exact: true }).click();
  await expect(confirm).toContainText("¿Descartar lo que dibujaste?");
  await page.getByRole("button", { name: "Seguir dibujando" }).click();
  await page.keyboard.press("Escape");
  await expect(confirm).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(confirm).toHaveCount(0);
  await page.getByRole("button", { name: "Borrar", exact: true }).click();
  await expect(confirm).toContainText("¿Borrar todo el dibujo?");
  await page.getByRole("button", { name: "Seguir dibujando" }).click();
  await expect(canvas(page)).toHaveAttribute("data-strokes", "1");

  // Rotated: the same strokes, and everything still on screen.
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(canvas(page)).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("button", { name: "Usar este dibujo" })).toBeInViewport({ ratio: 1 });
  await expect.poll(() => inked(page)).toBeGreaterThan(0);
  await page.setViewportSize({ width: 375, height: 620 });
  await expect(canvas(page)).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("button", { name: "Usar este dibujo" })).toBeInViewport({ ratio: 1 });
  await expect.poll(() => inked(page)).toBeGreaterThan(0);

  // Leaving without finishing: it comes back.
  await page.reload();
  await expect(page.getByTestId("draft-restored")).toContainText("Recuperamos tu dibujo.");
  await expect(page.getByAltText("Tu dibujo")).toBeVisible();
  await page.getByRole("button", { name: "Seguir dibujando" }).click();
  await expect(canvas(page)).toHaveAttribute("data-strokes", "1");
  // Discarding the new strokes leaves the drawing as it was.
  await scribble(page);
  await page.getByRole("button", { name: "Cerrar", exact: true }).click();
  await page.getByRole("button", { name: "Sí, descartar" }).click();
  await page.getByRole("button", { name: "Seguir dibujando" }).click();
  await expect(canvas(page)).toHaveAttribute("data-strokes", "1");
  await page.getByRole("button", { name: "Cerrar", exact: true }).click();

  // Removing it asks too.
  await page.getByRole("button", { name: "Quitar dibujo" }).click();
  await page.getByRole("button", { name: "No", exact: true }).click();
  await expect(page.getByAltText("Tu dibujo")).toBeVisible();
  await page.getByRole("button", { name: "Quitar dibujo" }).click();
  await page.getByTestId("confirm-remove-drawing").click();
  await expect(page.getByAltText("Tu dibujo")).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId("note-content")).toBeVisible();
  await expect(page.getByAltText("Tu dibujo")).toHaveCount(0);
});

test("«Empezar de cero» pregunta antes y solo descarta lo recuperado", async ({ page }) => {
  const banner = page.getByTestId("draft-restored");
  const content = page.getByTestId("note-content");
  const drawn = page.getByAltText("Tu dibujo");
  const startOver = page.getByRole("button", { name: "Empezar de cero" });
  const draw = async () => {
    await openPad(page);
    await scribble(page);
    await page.getByRole("button", { name: "Usar este dibujo" }).click();
  };
  /** Types until the device has kept it: before hydration nothing is. */
  const typeAndKeep = (words: string) => expect(async () => {
    await content.fill("");
    await content.fill(words);
    await expect.poll(() => page.evaluate((w) => Object.values(localStorage).some((v) => v.includes(w)), words), { timeout: 1500 }).toBe(true);
  }).toPass({ timeout: 15_000 });
  await signIn(page, "ivan");
  await page.goto("/escribir");
  await typeAndKeep("Lo de antes");
  await page.reload();
  await expect(banner).toContainText("Recuperamos lo que estabas escribiendo.");

  // A drawing made after recovering the text is not part of what is discarded.
  await draw();
  await startOver.click();
  await expect(content).toHaveValue("");
  await expect(drawn).toBeVisible();
  await expect(banner).toHaveCount(0);

  // Both recovered: it says so, and asks.
  await typeAndKeep("Texto y dibujo");
  await page.reload();
  await expect(banner).toContainText("Recuperamos lo que estabas escribiendo y tu dibujo.");
  await startOver.click();
  await expect(banner).toContainText("¿Descartar el texto y el dibujo recuperados?");
  await page.getByRole("button", { name: "No", exact: true }).click();
  await expect(drawn).toBeVisible();
  await expect(content).toHaveValue("Texto y dibujo");
  await startOver.click();
  await page.getByRole("button", { name: "Sí, descartar" }).click();
  await expect(drawn).toHaveCount(0);
  await expect(content).toHaveValue("");

  // Only the drawing recovered: words typed afterwards stay.
  await draw();
  await page.reload();
  await expect(banner).toContainText("Recuperamos tu dibujo.");
  await content.fill("Recién escrito");
  await startOver.click();
  await page.getByRole("button", { name: "Sí, descartar" }).click();
  await expect(drawn).toHaveCount(0);
  await expect(content).toHaveValue("Recién escrito");
});

test("a un borrador se le puede quitar la imagen guardada; a una programada no", async ({ page }) => {
  await signIn(page, "ivan");
  await page.goto("/escribir");
  await openPad(page);
  await scribble(page);
  await page.getByRole("button", { name: "Usar este dibujo" }).click();
  await page.getByRole("button", { name: "Guardar borrador" }).click();
  await expect(page.getByAltText("Dibujo guardado")).toBeVisible();

  await page.getByRole("button", { name: "Quitar dibujo guardado" }).click();
  await page.getByRole("button", { name: "No", exact: true }).click();
  await expect(page.getByAltText("Dibujo guardado")).toBeVisible();
  await page.getByRole("button", { name: "Quitar dibujo guardado" }).click();
  await page.getByTestId("confirm-remove-saved").getByRole("button", { name: "Sí, quitar" }).click();
  await expect(page.getByAltText("Dibujo guardado")).toHaveCount(0);
  await page.goto("/noticas?ver=borradores");
  await expect(page.getByTestId("draft-card").first()).toContainText("Sin texto todavía");

  await page.goto("/escribir");
  await page.getByTestId("photo-input").setInputFiles(photo);
  await page.getByRole("button", { name: "Para mañana" }).click();
  await page.getByTestId("send-note").click();
  await page.waitForURL("**/inicio");
  await page.goto("/noticas?ver=enviadas");
  const href = (await page.getByTestId("note-card").first().getAttribute("href"))!;
  await page.goto(href.replace("/notica/", "/escribir?editar="));
  await expect(page.getByAltText("Foto guardada")).toBeVisible();
  await expect(page.getByRole("button", { name: /Quitar .* guardad/ })).toHaveCount(0);
});

test.describe("con la red fallando", () => {
  // On WebKit, page.route does not see the requests of a page that has a service worker.
  test.use({ serviceWorkers: "block" });
  const FAILED = "No pudimos guardar tu notica. Tu mensaje sigue aquí, inténtalo nuevamente.";

  /** The preview shows the screen is interactive; words typed before that are lost. */
  async function compose(page: Page, words: string) {
    await signIn(page, "ivan");
    await page.goto("/escribir");
    await page.getByTestId("photo-input").setInputFiles(photo);
    await expect(page.getByAltText("Foto elegida")).toBeVisible();
    await page.getByTestId("note-content").fill(words);
  }

  test("si la petición falla, se avisa, no se pierde nada y al reintentar queda una sola", async ({ page }) => {
    await compose(page, "Con mala señal");
    let down = true;
    await page.route("**/escribir", (route) => (down && route.request().method() === "POST" ? route.abort() : route.continue()));
    await page.getByTestId("send-note").click();
    await expect(page.getByTestId("editor-error")).toHaveText(FAILED);
    await expect(page.getByTestId("note-content")).toHaveValue("Con mala señal");
    await expect(page.getByAltText("Foto elegida")).toBeVisible();

    down = false;
    await page.getByTestId("send-note").click();
    await page.waitForURL("**/inicio");
    await page.goto("/noticas?ver=enviadas");
    await expect(page.getByTestId("note-card").filter({ hasText: "Con mala señal" })).toHaveCount(1);
  });

  test("si el guardado queda a medias, se sigue con ese borrador sin repetir la imagen", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "Outside Chromium the intercepted request is forwarded without its files.");
    await compose(page, "A medias");
    // The note gets saved, and the answer is turned into «it failed after that».
    let halfway = true;
    await page.route("**/escribir", async (route) => {
      if (!halfway || route.request().method() !== "POST") return route.continue();
      const response = await route.fetch();
      const body = (await response.text()).replace(
        /"ok":true,"id":"([^"]+)","scheduled":false,"imageIds":(\[[^\]]*\])/,
        `"ok":false,"error":"${FAILED}","draft":{"id":"$1","imageIds":$2}`,
      );
      await route.fulfill({ response, body });
    });
    await page.getByRole("button", { name: "Guardar borrador" }).click();
    await expect(page.getByTestId("editor-error")).toHaveText(FAILED);
    await expect(page.getByAltText("Foto guardada")).toBeVisible();
    await expect(page.getByAltText("Foto elegida")).toHaveCount(0);

    halfway = false;
    await page.getByTestId("send-note").click();
    await page.waitForURL("**/inicio");
    await page.goto("/noticas?ver=borradores");
    await expect(page.getByText("A medias")).toHaveCount(0);
    await page.goto("/noticas?ver=enviadas");
    const card = page.getByTestId("note-card").filter({ hasText: "A medias" });
    await expect(card).toHaveCount(1);
    await page.goto((await card.getAttribute("href"))!);
    await expect(page.getByAltText("Foto adjunta")).toHaveCount(1);
  });

  test("si se pierde la respuesta del envío, guardar borrador no cambia la notica entregada", async ({ page }) => {
    await compose(page, "Lo que sí se envió");
    const content = page.getByTestId("note-content");
    await page.getByRole("button", { name: "Guardar borrador" }).click();
    await expect(page.getByAltText("Foto guardada")).toBeVisible();
    await page.goto("/noticas?ver=borradores");
    await page.getByTestId("draft-card").filter({ hasText: "Lo que sí se envió" }).click();
    await expect(content).toHaveValue("Lo que sí se envió");

    // It reaches the server; the answer never gets back.
    let lost = true;
    await page.route("**/escribir?**", async (route) => {
      if (!lost || route.request().method() !== "POST") return route.continue();
      await route.fetch();
      await route.abort();
    });
    await expect(async () => {
      await page.getByTestId("send-note").click();
      await expect(page.getByTestId("editor-error")).toHaveText(FAILED, { timeout: 3000 });
    }).toPass({ timeout: 20_000 });
    lost = false;

    await content.fill("Otra cosa");
    await page.getByRole("button", { name: "Guardar borrador" }).click();
    await expect(page.getByTestId("editor-error")).toContainText("Esa notica ya se envió");
    await expect(content).toHaveValue("Otra cosa");
    await page.goto("/noticas?ver=enviadas");
    await expect(page.getByTestId("note-card").filter({ hasText: "Lo que sí se envió" })).toHaveCount(1);
    await expect(page.getByText("Otra cosa")).toHaveCount(0);
  });
});

test("una notica nueva no toca el borrador que ya estaba guardado", async ({ page }) => {
  await signIn(page, "ivan");
  await page.goto("/escribir");
  await page.getByTestId("photo-input").setInputFiles(photo);
  await expect(page.getByAltText("Foto elegida")).toBeVisible();
  await page.getByTestId("note-content").fill("Carta para después");
  await page.getByRole("button", { name: "Guardar borrador" }).click();
  await expect(page.getByAltText("Foto guardada")).toBeVisible();

  await page.goto("/escribir");
  await expect(async () => {
    await page.getByRole("button", { name: "Ver cómo se verá" }).click({ timeout: 1000 });
    await expect(page.getByRole("button", { name: "Seguir escribiendo" })).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15_000 });
  await page.getByRole("button", { name: "Seguir escribiendo" }).click();
  await page.getByTestId("note-content").fill("Buenos días");
  await page.getByTestId("send-note").click();
  await page.waitForURL("**/inicio");
  await page.goto("/noticas?ver=borradores");
  const card = page.getByTestId("draft-card").filter({ hasText: "Carta para después" });
  await card.click();
  await expect(page.getByTestId("note-content")).toHaveValue("Carta para después");
  await expect(page.getByAltText("Foto guardada")).toBeVisible();
});
