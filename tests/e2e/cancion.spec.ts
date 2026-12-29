import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type Request } from "@playwright/test";
import { newSession, noHorizontalOverflow, openSealedLetter, resetData, signIn } from "./helpers";

// La canción de una notica: tarjeta en la lectura (sin hablar con YouTube ni
// Spotify hasta que se toca «Reproducir») y una marca en las tarjetas de las
// listas. En vista previa no hay metadatos de oEmbed (no se sale a la red), así
// que aquí se prueba la tarjeta sin portada; la lógica de oEmbed y de las
// direcciones se prueba en `npm run test:unit`.

const SPOTIFY_NOTE = "Hoy estuve pensando en lo bonito"; // la cartica de ejemplo trae un enlace de Spotify
const SPOTIFY_URL = "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC";
const PLAIN_NOTE = "Vi este café"; // sin canción
const PROVIDER_HOST = /(^|\.)(youtube\.com|youtube-nocookie\.com|youtu\.be|ytimg\.com|googlevideo\.com|spotify\.com|scdn\.co|spotifycdn\.com)$/;

test.beforeEach(async ({ page }) => {
  await resetData(page);
  // Los reproductores no salen a internet: se responde con una página vacía.
  await page.route(PROVIDER_HOST_ROUTE, (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>reproductor</title><p>reproductor</p>" }));
});

function PROVIDER_HOST_ROUTE(url: URL) {
  return PROVIDER_HOST.test(url.hostname);
}

/** Todas las solicitudes del navegador a dominios de los proveedores (aunque se atiendan en falso). */
function trackProviderRequests(page: Page) {
  const seen: string[] = [];
  page.on("request", (r: Request) => {
    if (PROVIDER_HOST.test(new URL(r.url()).hostname)) seen.push(r.url());
  });
  return seen;
}

async function settle(page: Page) {
  await page.evaluate(async () => {
    const finite = document.getAnimations().filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime ?? 0));
    await Promise.allSettled(finite.map((a) => a.finished));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });
}

async function expectNoSeriousViolations(page: Page) {
  await settle(page);
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  const serious = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(serious.map((v) => `${page.url()}: ${v.id} (${v.nodes.length})`)).toEqual([]);
}

async function openNote(page: Page, list: "recibidas" | "enviadas", text: string) {
  await page.goto(`/noticas?ver=${list}`);
  await page.getByTestId("note-card").filter({ hasText: text }).click();
  await page.waitForURL(/\/notica\//);
}

test("la tarjeta no toca a YouTube ni a Spotify hasta que se reproduce, y se cierra", async ({ page }) => {
  await signIn(page, "laura");
  await openSealedLetter(page);
  const requests = trackProviderRequests(page);
  await openNote(page, "recibidas", SPOTIFY_NOTE);

  const card = page.getByTestId("song-preview");
  await expect(card).toBeVisible();
  await expect(card).toHaveAttribute("data-state", "card");
  await expect(card.getByTestId("song-play")).toBeVisible();
  await expect(card.getByTestId("song-play")).toHaveAccessibleName("Reproducir en Spotify");
  await expect(card.getByTestId("song-caption")).toContainText("Spotify");
  await expect(card.getByTestId("song-open")).toHaveAttribute("href", SPOTIFY_URL);
  await expect(card.getByTestId("song-open")).toHaveAccessibleName("Abrir en Spotify");
  // Sin metadatos (vista previa): tarjeta genérica, sin imágenes de terceros.
  await expect(card.locator("img")).toHaveCount(0);
  await expect(page.locator("iframe")).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Escuchar en/ })).toHaveCount(0);
  await page.waitForLoadState("networkidle");
  expect(requests, "ninguna solicitud a los proveedores antes de tocar").toEqual([]);
  await noHorizontalOverflow(page);
  await expectNoSeriousViolations(page);

  const before = await card.boundingBox();
  await card.getByTestId("song-play").click();

  const frame = page.getByTestId("song-frame");
  await expect(frame).toHaveCount(1);
  await expect(card).toHaveAttribute("data-state", "playing");
  await expect(frame).toHaveAttribute("src", "https://open.spotify.com/embed/track/4uLU6hMCjMI75M1A2tKUQC");
  await expect(frame).toHaveAttribute("title", "Reproductor de Spotify");
  await expect(frame).toHaveAttribute("referrerpolicy", "strict-origin-when-cross-origin");
  await expect(frame).toHaveAttribute("sandbox", "allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox");
  await expect(frame).toHaveAttribute("allow", "encrypted-media; fullscreen; picture-in-picture; clipboard-write");
  await expect(frame).toBeFocused();
  await expect(card.getByTestId("song-play")).toHaveCount(0);
  expect(requests.some((u) => u.startsWith("https://open.spotify.com/embed/track/"))).toBe(true);
  expect(requests.every((u) => new URL(u).hostname === "open.spotify.com"), "solo el reproductor elegido").toBe(true);

  // Misma huella: la tarjeta no cambia de tamaño al reproducir.
  await settle(page);
  const after = await card.boundingBox();
  expect(Math.abs(after!.height - before!.height), "la altura no salta").toBeLessThanOrEqual(1);
  expect(Math.abs(after!.width - before!.width)).toBeLessThanOrEqual(1);
  await noHorizontalOverflow(page);
  await expectNoSeriousViolations(page);

  // Cerrar vuelve a la tarjeta, sin reproductor, con el foco en el botón de reproducir.
  await card.getByTestId("song-close").click();
  await expect(page.locator("iframe")).toHaveCount(0);
  await expect(card).toHaveAttribute("data-state", "card");
  await expect(card.getByTestId("song-play")).toBeFocused();
  await settle(page);
  expect(Math.abs((await card.boundingBox())!.height - before!.height)).toBeLessThanOrEqual(1);
});

test("YouTube: video y lista abren su reproductor sin cookies; lo no incrustable deja el enlace de siempre", async ({ browser }) => {
  const ivan = await newSession(browser, "ivan");
  await ivan.page.route(PROVIDER_HOST_ROUTE, (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<p>reproductor</p>" }));
  const requests = trackProviderRequests(ivan.page);

  async function setSong(url: string) {
    await openNote(ivan.page, "enviadas", SPOTIFY_NOTE);
    await ivan.page.getByTestId("edit-note").click();
    await expect(ivan.page.getByTestId("edit-music")).toBeVisible();
    await ivan.page.getByTestId("edit-music").fill(url);
    await ivan.page.getByTestId("save-edit").click();
    await expect(ivan.page.getByTestId("inline-editor")).toHaveCount(0);
  }

  // El campo avisa que reconoció el enlace.
  await openNote(ivan.page, "enviadas", SPOTIFY_NOTE);
  await ivan.page.getByTestId("edit-note").click();
  await ivan.page.getByTestId("edit-music").fill("https://youtu.be/dQw4w9WgXcQ?t=5");
  await expect(ivan.page.getByTestId("link-hint")).toHaveText("Es una canción: al abrir la notica se verá con su reproductor.");
  await ivan.page.getByTestId("edit-music").fill("https://music.apple.com/co/album/algo/123");
  await expect(ivan.page.getByTestId("link-hint")).toHaveText("Es un enlace: se abrirá con un toque.");
  await ivan.page.getByTestId("cancel-edit").click();

  await setSong("https://youtu.be/dQw4w9WgXcQ?t=5");
  let card = ivan.page.getByTestId("song-preview");
  await expect(card).toHaveAttribute("data-provider", "youtube");
  await expect(card.getByTestId("song-caption")).toContainText("YouTube");
  await expect(card.getByTestId("song-open")).toHaveAttribute("href", "https://youtu.be/dQw4w9WgXcQ?t=5");
  await expect(ivan.page.locator("iframe")).toHaveCount(0);
  expect(requests, "nada antes de tocar").toEqual([]);
  await expectNoSeriousViolations(ivan.page);
  await card.getByTestId("song-play").click();
  await expect(ivan.page.getByTestId("song-frame")).toHaveAttribute("src", "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1");
  await expect.poll(() => requests.filter((u) => u.startsWith("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"))).toHaveLength(1);
  expect(requests.every((u) => new URL(u).hostname === "www.youtube-nocookie.com"), "solo el reproductor sin cookies").toBe(true);
  await expect(ivan.page.getByTestId("song-frame")).toHaveAttribute("allow", "autoplay; encrypted-media; fullscreen; picture-in-picture; clipboard-write");
  await expect(ivan.page.getByTestId("song-frame")).toBeFocused();
  await expectNoSeriousViolations(ivan.page);
  await card.getByTestId("song-close").click();
  await expect(card.getByTestId("song-play")).toBeFocused();

  // Lo que pegan los iPhone: m.youtube.com se acepta y el reproductor sale del host canónico.
  await setSong("https://m.youtube.com/watch?v=dQw4w9WgXcQ&feature=youtu.be");
  card = ivan.page.getByTestId("song-preview");
  await expect(card.getByTestId("song-open")).toHaveAttribute("href", "https://m.youtube.com/watch?v=dQw4w9WgXcQ&feature=youtu.be");
  await card.getByTestId("song-play").click();
  await expect(ivan.page.getByTestId("song-frame")).toHaveAttribute("src", "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1");
  await card.getByTestId("song-close").click();

  await setSong("https://www.youtube.com/playlist?list=PLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI");
  card = ivan.page.getByTestId("song-preview");
  await card.getByTestId("song-play").click();
  await expect(ivan.page.getByTestId("song-frame")).toHaveAttribute("src", "https://www.youtube-nocookie.com/embed/videoseries?list=PLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI&autoplay=1");

  // Enlaces válidos que no se pueden incrustar: tarjeta de enlace con el host real, sin reproductor.
  for (const [url, host] of [
    ["https://spotify.link/abc123", "spotify.link"],
    ["https://music.apple.com/co/album/algo/123", "music.apple.com"],
  ] as const) {
    await setSong(url);
    await expect(ivan.page.getByTestId("song-preview")).toHaveCount(0);
    await expect(ivan.page.getByTestId("link-host")).toHaveText(host);
    await expect(ivan.page.getByTestId("link-open")).toHaveAttribute("href", url);
  }
  await ivan.ctx.close();
});

test("a 375 px la tarjeta cabe, sin desbordar", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await signIn(page, "laura");
  await openSealedLetter(page);
  await openNote(page, "recibidas", SPOTIFY_NOTE);
  const card = page.getByTestId("song-preview");
  await expect(card).toBeVisible();
  await noHorizontalOverflow(page);
  const box = (await card.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(375);
  await card.getByTestId("song-play").click();
  await expect(page.getByTestId("song-close")).toBeVisible();
  await expect(page.getByTestId("song-open")).toBeVisible();
  await noHorizontalOverflow(page);
  const close = (await page.getByTestId("song-close").boundingBox())!;
  const open = (await page.getByTestId("song-open").boundingBox())!;
  expect(close.x + close.width, "el botón de cerrar y el enlace no se pisan").toBeLessThanOrEqual(open.x);
  expect(box.x + box.width).toBeLessThanOrEqual(375);
});

test("las listas marcan las noticas con canción (nota musical), recibidas y enviadas, sin salirse del pie a 375 px", async ({ browser }) => {
  const laura = await newSession(browser, "laura", { viewport: { width: 375, height: 812 } });
  const ivan = await newSession(browser, "ivan", { viewport: { width: 375, height: 812 } });
  await openSealedLetter(laura.page);

  for (const [who, list, withSong, without] of [
    [laura, "recibidas", SPOTIFY_NOTE, PLAIN_NOTE] as const,
    [ivan, "enviadas", SPOTIFY_NOTE, PLAIN_NOTE] as const,
  ]) {
    await who.page.goto(`/noticas?ver=${list}`);
    const song = who.page.getByTestId("note-card").filter({ hasText: withSong });
    const plain = who.page.getByTestId("note-card").filter({ hasText: without });
    await expect(song.getByTestId("link-mark")).toHaveCount(1);
    await expect(song).toHaveAttribute("aria-label", /, con una canción/);
    await expect(song.getByTestId("link-mark")).toHaveAttribute("data-kind", "song");
    await expect(song.getByTestId("link-mark")).toHaveAttribute("aria-label", "Tiene una canción");
    await expect(song.getByTestId("link-mark")).toHaveAttribute("title", "Tiene una canción");
    await expect(plain.getByTestId("link-mark")).toHaveCount(0);
    await expect(plain).not.toHaveAttribute("aria-label", /canción/);

    // Color plano (sin opacidad) y que quepa en el pie.
    const style = await song.getByTestId("link-mark").evaluate((el) => {
      let opacity = 1;
      for (let n: Element | null = el; n && n !== document.body; n = n.parentElement) opacity *= Number(getComputedStyle(n).opacity);
      return { color: getComputedStyle(el).color, opacity };
    });
    // El color es exactamente el token `ink-meta` (el de los metadatos, ≥ 5:1 sobre cualquier papel).
    const token = await who.page.evaluate(() => {
      const probe = document.createElement("span");
      probe.style.color = "var(--color-ink-meta)";
      document.body.append(probe);
      const color = getComputedStyle(probe).color;
      probe.remove();
      return color;
    });
    expect(style).toEqual({ color: token, opacity: 1 });
    // El pie puede partirse en dos líneas en una columna angosta (ya pasaba con la fecha y el visto),
    // pero la marca nunca se sale de él ni de la hoja.
    const fits = await song.evaluate((card) => {
      const mark = card.querySelector("[data-testid=link-mark]")!.getBoundingClientRect();
      const footer = card.querySelector("footer")!.getBoundingClientRect();
      const paper = card.querySelector("article")!.getBoundingClientRect();
      return { insideFooter: mark.left >= footer.left - 1 && mark.right <= footer.right + 1, insidePaper: mark.left >= paper.left && mark.right <= paper.right };
    });
    expect(fits, `${list}: la marca cabe en el pie`).toEqual({ insideFooter: true, insidePaper: true });
    await noHorizontalOverflow(who.page);
    await expectNoSeriousViolations(who.page);
  }

  // También en «Lo más reciente» de Inicio.
  await laura.page.goto("/inicio");
  await expect(laura.page.getByTestId("note-card").filter({ hasText: SPOTIFY_NOTE }).getByTestId("link-mark")).toHaveCount(1);
  await noHorizontalOverflow(laura.page);
  await laura.ctx.close();
  await ivan.ctx.close();
});

test("teclado: Enter y Espacio reproducen, Escape cierra y el foco vuelve al botón", async ({ page }) => {
  await signIn(page, "laura");
  await openSealedLetter(page);
  await openNote(page, "recibidas", SPOTIFY_NOTE);
  const card = page.getByTestId("song-preview");
  const play = card.getByTestId("song-play");

  await play.focus();
  await page.keyboard.press("Enter");
  await expect(card).toHaveAttribute("data-state", "playing");
  await expect(page.getByTestId("song-frame")).toBeFocused();

  // Con el foco en nuestra página (el botón de cerrar), Escape cierra y devuelve el foco.
  await card.getByTestId("song-close").focus();
  await page.keyboard.press("Escape");
  await expect(page.locator("iframe")).toHaveCount(0);
  await expect(play).toBeFocused();

  await page.keyboard.press("Space");
  await expect(card).toHaveAttribute("data-state", "playing");
  await expect(page.getByTestId("song-frame")).toBeFocused();

  // El botón de cerrar también responde a Enter, y el foco vuelve al de reproducir.
  await card.getByTestId("song-close").focus();
  await page.keyboard.press("Enter");
  await expect(card).toHaveAttribute("data-state", "card");
  await expect(play).toBeFocused();
});

test("si los metadatos llegan después del toque, el reproductor no se reinicia", async ({ page }) => {
  await signIn(page, "laura");
  await openSealedLetter(page);
  // Vista previa: oEmbed de ejemplo que tarda 2,5 s (ver `noticas_preview_song_delay` en la página de la notica).
  await page.context().addCookies([{ name: "noticas_preview_song_delay", value: "2500", url: new URL(page.url()).origin }]);
  const requests = trackProviderRequests(page);
  await openNote(page, "recibidas", SPOTIFY_NOTE);
  const card = page.getByTestId("song-preview");
  await expect(card.getByTestId("song-play")).toHaveAccessibleName("Reproducir en Spotify");
  await card.getByTestId("song-play").click();
  const frame = page.getByTestId("song-frame");
  await expect(frame).toBeFocused();
  await frame.evaluate((el) => { el.setAttribute("data-same-node", "yes"); });

  // Los metadatos llegan con el reproductor abierto: nada se recrea, el foco no se pierde.
  await page.waitForTimeout(3500);
  await expect(page.getByTestId("song-frame")).toHaveAttribute("data-same-node", "yes");
  await expect(page.locator("iframe")).toHaveCount(1);
  await expect(page.getByTestId("song-frame")).toBeFocused();
  expect(requests.filter((u) => u.startsWith("https://open.spotify.com/embed/")), "una sola carga del reproductor").toHaveLength(1);

  // Y al cerrarlo la tarjeta ya los trae.
  await card.getByTestId("song-close").click();
  await expect(card).toContainText("Canción de ejemplo");
  await expect(card.getByTestId("song-play")).toHaveAccessibleName("Reproducir «Canción de ejemplo»");
});

test("en una carga completa, el botón responde sin esperar a los metadatos", async ({ page }) => {
  await signIn(page, "laura");
  await openSealedLetter(page);
  await page.context().addCookies([{ name: "noticas_preview_song_delay", value: "4000", url: new URL(page.url()).origin }]);
  await openNote(page, "recibidas", SPOTIFY_NOTE);
  // Recarga: la respuesta sigue abierta hasta que llegan los metadatos (4 s), pero la tarjeta ya es interactiva.
  await page.reload({ waitUntil: "commit" });
  const started = Date.now();
  await page.getByTestId("song-play").click();
  await expect(page.getByTestId("song-frame")).toBeVisible({ timeout: 2500 });
  expect(Date.now() - started, "no esperó a oEmbed").toBeLessThan(3500);
});

test("guardar o reaccionar con el reproductor abierto no lo recarga", async ({ page }) => {
  await signIn(page, "laura");
  await openSealedLetter(page);
  const requests = trackProviderRequests(page);
  await openNote(page, "recibidas", SPOTIFY_NOTE);
  await page.getByTestId("song-play").click();
  const frame = page.getByTestId("song-frame");
  await expect(frame).toBeVisible();
  await frame.evaluate((el) => { el.setAttribute("data-same-node", "yes"); });
  const before = requests.length;

  await page.getByTestId("favorite").click();
  await expect(page.getByText("Guardada.")).toBeVisible();
  await page.getByTestId("react-me_encanta").click();
  await expect(page.getByTestId("react-me_encanta")).toHaveAttribute("aria-pressed", "true");
  // Deja pasar el refresco del servidor que sigue a cada acción.
  await page.waitForTimeout(1500);

  await expect(page.getByTestId("song-frame")).toHaveAttribute("data-same-node", "yes");
  await expect(page.locator("iframe")).toHaveCount(1);
  expect(requests.length, "ninguna solicitud nueva a los proveedores").toBe(before);
});

test("un sobre «Ábrelo cuando…» sin abrir no delata la canción; abierto, la muestra", async ({ browser }) => {
  const ivan = await newSession(browser, "ivan");
  await ivan.page.goto("/noticas?ver=enviadas");
  await ivan.page.getByTestId("note-card").filter({ hasText: "Respira. Todo va a salir bien" }).click();
  await ivan.page.getByTestId("edit-note").click();
  await ivan.page.getByTestId("edit-music").fill(SPOTIFY_URL);
  await ivan.page.getByTestId("save-edit").click();
  await expect(ivan.page.getByTestId("inline-editor")).toHaveCount(0);
  // Quien la escribió sí ve su canción en su lista.
  await ivan.page.goto("/noticas?ver=enviadas");
  await expect(ivan.page.getByTestId("note-card").filter({ hasText: "Respira. Todo va a salir bien" }).getByTestId("link-mark")).toHaveCount(1);
  await ivan.ctx.close();

  const laura = await newSession(browser, "laura");
  await laura.page.goto("/noticas?ver=recibidas");
  const sealed = laura.page.getByTestId("note-card").filter({ hasText: "Cuando tengas un día difícil" });
  await expect(sealed).toHaveAttribute("aria-label", /sin abrir/);
  await expect(sealed).not.toHaveAttribute("aria-label", /canción/);
  await expect(sealed.getByTestId("link-mark")).toHaveCount(0);

  await sealed.click();
  await laura.page.getByTestId("open-envelope").click();
  await expect(laura.page.getByTestId("song-preview")).toBeVisible();
  await laura.ctx.close();
});
