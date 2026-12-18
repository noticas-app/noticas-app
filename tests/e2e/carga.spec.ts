import { expect, test, type Page } from "@playwright/test";
import { newSession, resetData, signIn, writeNote } from "./helpers";

test.beforeEach(async ({ page }) => {
  await resetData(page);
  await signIn(page, "ivan");
});

/** Retiene la respuesta de una pantalla (no su precarga) hasta que se suelte. */
async function holdNavigation(page: Page, url: string) {
  let release!: () => void;
  const held = new Promise<void>((res) => { release = res; });
  await page.route(url, async (route) => {
    const headers = route.request().headers();
    if (headers.rsc && !headers["next-router-prefetch"]) await held;
    await route.continue();
  });
  return release;
}

test("carga: al tocar Perfil aparecen las hojas en blanco mientras llega", async ({ page }) => {
  await page.waitForLoadState("networkidle");
  const release = await holdNavigation(page, "**/perfil*");
  await page.getByRole("link", { name: "Perfil" }).filter({ visible: true }).first().click();
  await expect(page.getByTestId("loading")).toBeVisible();
  release();
  await expect(page.getByRole("heading", { level: 1, name: "Iván" })).toBeVisible();
});

test("carga: la tarjeta tocada responde al instante y sigue convirtiéndose en la notica", async ({ page }) => {
  await page.goto("/noticas?ver=enviadas");
  await page.waitForLoadState("networkidle");
  // Anota qué partes anima la transición entre la lista y la notica.
  await page.evaluate(() => {
    const start = document.startViewTransition.bind(document);
    document.startViewTransition = ((arg: Parameters<typeof start>[0]) => {
      const transition = start(arg);
      void transition.ready.then(() => {
        (window as unknown as { morph: string[] }).morph = document.getAnimations()
          .map((a) => (a.effect as KeyframeEffect | null)?.pseudoElement ?? "");
      });
      return transition;
    }) as typeof document.startViewTransition;
  });
  const card = page.getByTestId("note-card").first();
  const id = (await card.getAttribute("href"))!.split("/notica/")[1];
  const release = await holdNavigation(page, "**/notica/*");
  await card.click();
  await expect(card).toHaveCSS("filter", "opacity(0.6)");
  release();
  await expect(page.getByTestId("note-sheet")).toBeVisible();
  // Las dos caras del mismo nombre: la tarjeta que se va y la notica que llega.
  await expect.poll(() => page.evaluate(() => (window as unknown as { morph?: string[] }).morph ?? []))
    .toEqual(expect.arrayContaining([`::view-transition-old(note-${id})`, `::view-transition-new(note-${id})`]));
});

test("carga: el botón de escribir responde al instante", async ({ page }) => {
  await page.waitForLoadState("networkidle");
  const release = await holdNavigation(page, "**/escribir*");
  const button = page.getByTestId("fab-write");
  await expect(button).toHaveCSS("filter", "none");
  await button.click();
  await expect(button).toHaveCSS("filter", "opacity(0.6)");
  release();
  await expect(page.getByTestId("note-content")).toBeVisible();
});

test("carga: en una tarjeta recién llegada no se repite la caída ni salta el giro", async ({ browser, page }) => {
  const laura = await newSession(browser, "laura");
  await writeNote(laura.page, "Recién llegada.");
  await laura.ctx.close();
  await page.goto("/noticas?ver=recibidas");
  await page.waitForLoadState("networkidle");
  const card = page.locator("a.fresh[data-testid='note-card']").first();
  const state = () => card.evaluate((a) => ({
    transform: getComputedStyle(a).transform,
    animations: a.getAnimations().map((x) => `${(x as CSSAnimation).animationName}:${x.playState}`),
  }));
  await expect.poll(async () => (await state()).animations).toEqual(["paper-drop:finished"]);
  const before = await state();
  const release = await holdNavigation(page, "**/notica/*");
  await card.click();
  await expect(card).toHaveCSS("filter", "opacity(0.6)");
  expect(await state()).toEqual(before);
  release();
  await expect(page).toHaveURL(/\/notica\//);
});

async function saveMemory(page: Page, title: string, file: { name: string; mimeType: string; buffer: Buffer }) {
  await page.goto("/recuerdos");
  await page.getByTestId("new-memory").click();
  await page.getByTestId("memory-title").fill(title);
  await page.getByLabel(/^Foto/).setInputFiles(file);
  await page.getByRole("button", { name: "Guardar recuerdo" }).click();
}

/** PNG liso y transparente del tamaño pedido, dibujado por el navegador. */
async function transparentPng(page: Page, width: number, height: number) {
  const base64 = await page.evaluate(([w, h]) => {
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    canvas.getContext("2d");
    return canvas.toDataURL("image/png").split(",")[1];
  }, [width, height]);
  return Buffer.from(base64, "base64");
}

test("recuerdos: lo transparente queda blanco, no negro", async ({ page }) => {
  await saveMemory(page, "Transparente", { name: "t.png", mimeType: "image/png", buffer: await transparentPng(page, 40, 40) });
  const photo = page.getByAltText("Foto: Transparente");
  await expect(photo).toHaveAttribute("src", /^data:image\/jpeg/);
  await photo.scrollIntoViewIfNeeded();
  await expect.poll(() => photo.evaluate((img: HTMLImageElement) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const context = canvas.getContext("2d")!;
    context.drawImage(img, 0, 0);
    return Array.from(context.getImageData(0, 0, 1, 1).data);
  })).toEqual([255, 255, 255, 255]);
});

test("recuerdos: un PNG animado llega sin tocar", async ({ page }) => {
  const still = await transparentPng(page, 8, 8);
  // Un acTL (un cuadro, sin fin) justo después del IHDR lo convierte en APNG.
  const actl = Buffer.alloc(20);
  actl.writeUInt32BE(8, 0);
  actl.write("acTL", 4);
  actl.writeUInt32BE(1, 8);
  const apng = Buffer.concat([still.subarray(0, 33), actl, still.subarray(33)]);
  await saveMemory(page, "Animada", { name: "a.png", mimeType: "image/png", buffer: apng });
  await expect(page.getByAltText("Foto: Animada")).toHaveAttribute("src", `data:image/png;base64,${apng.toString("base64")}`);
});

test("recuerdos: un GIF se sigue rechazando", async ({ page }) => {
  const gif = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");
  await saveMemory(page, "Con gif", { name: "g.gif", mimeType: "image/gif", buffer: gif });
  await expect(page.getByRole("alert").filter({ hasText: "Solo podemos guardar imágenes JPG, PNG o WebP." })).toBeVisible();
});

test("recuerdos: la foto se reduce antes de subirla", async ({ page }) => {
  await page.goto("/recuerdos");
  const png = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 3200;
    canvas.height = 2400;
    canvas.getContext("2d")!.fillRect(0, 0, 100, 100);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  await page.getByTestId("new-memory").click();
  await page.getByTestId("memory-title").fill("Foto grande");
  await page.getByLabel(/^Foto/).setInputFiles({ name: "grande.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
  await page.getByRole("button", { name: "Guardar recuerdo" }).click();

  const photo = page.getByAltText("Foto: Foto grande");
  await expect(photo).toHaveAttribute("src", /^data:image\/jpeg/);
  await photo.scrollIntoViewIfNeeded();
  await expect.poll(() => photo.evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight])).toEqual([1600, 1200]);
});
