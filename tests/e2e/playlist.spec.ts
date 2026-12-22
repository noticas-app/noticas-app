import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { newSession, noHorizontalOverflow, openCorners, openSealedLetter, resetData, signIn } from "./helpers";

// «Nuestra playlist»: lo que dedican las dos personas y las canciones de las
// noticas que ya pueden ver. En vista previa no se sale a la red (sin portadas
// ni títulos de oEmbed) y los reproductores se atienden en falso. Las reglas de
// quién ve qué se imponen en la base (`npm run test:db`) y en la lógica
// compartida (`npm run test:unit`); aquí se prueba lo que se ve y se toca.

const PROVIDER_HOST = /(^|\.)(youtube\.com|youtube-nocookie\.com|youtu\.be|ytimg\.com|googlevideo\.com|spotify\.com|scdn\.co|spotifycdn\.com)$/;
const SPOTIFY_URL = "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC"; // la canción de la cartica de ejemplo
const NEW_SPOTIFY = "https://open.spotify.com/track/7GhIk7Il098yCjg4BQjzvb";
const TIKTOK_URL = "https://www.tiktok.com/@scout2015/video/6718335390845095173";

test.beforeEach(async ({ page }) => {
  await resetData(page);
  await page.route((url) => PROVIDER_HOST.test(url.hostname), (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>reproductor</title><p>reproductor</p>" }));
});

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

/** Laura pausa el espacio desde su perfil (como en pausa.spec.ts). */
async function pauseSpace(page: Page) {
  await page.goto("/perfil");
  await page.getByTestId("pause-space").click();
  await expect(page.getByTestId("pause-confirm")).toContainText("Solo tú puedes quitar tu pausa");
  await page.getByTestId("confirm-space").click();
  await expect(page.getByTestId("resume-space")).toBeVisible();
}

/**
 * Una playlist larga (solo vista previa): 150 dedicatorias de la última hora y de las dos personas, un
 * enlace de canal de YouTube (que no se puede incrustar) y una notica de hace 60 días de Iván con su
 * canción, ya abierta por Laura. Con esto Iván y Laura ya tienen 30 dedicatorias en la última hora: no
 * pueden dedicar más hasta dentro de un rato (sirve para probar ese error).
 */
async function resetLong(page: Page, count = 150) {
  const r = await page.request.post(`/api/preview/reset?seed=demo&playlist=${count}`);
  expect(r.ok()).toBeTruthy();
}

async function openForm(page: Page) {
  // Antes de hidratar el toque se pierde: se insiste hasta que abra.
  await expect(async () => {
    const open = page.getByTestId("dedicate-open");
    if (await open.isVisible()) await open.click({ timeout: 1000 });
    await expect(page.getByTestId("dedicate-form")).toBeVisible({ timeout: 3000 });
  }).toPass({ timeout: 15_000 });
}

test("se llega desde Rincones y desde Inicio, y la pestaña de Rincones queda marcada", async ({ page }) => {
  await signIn(page, "ivan");
  await openCorners(page);
  await page.getByTestId("corners-sheet").getByRole("link", { name: "Nuestra playlist" }).click();
  await page.waitForURL("**/playlist");
  await expect(page.getByRole("heading", { name: "Nuestra playlist" })).toBeVisible();
  await expect(page.getByTestId("corners-open")).toHaveAttribute("aria-current", "true");
  await page.goto("/inicio");
  await page.getByRole("link", { name: /Nuestra playlist/ }).click();
  await page.waitForURL("**/playlist");
});

test("la lista junta lo dedicado y la canción de una notica enviada, de la más nueva a la más vieja", async ({ page }) => {
  await signIn(page, "ivan");
  await page.goto("/playlist");
  const entries = page.getByTestId("playlist-entry");
  // Dos dedicatorias de ejemplo y la canción de la cartica que Iván envió.
  await expect(entries).toHaveCount(3);
  await expect(entries.nth(0)).toHaveAttribute("data-source", "dedication"); // la de Iván, hace 8 h
  await expect(entries.nth(0)).toHaveAttribute("data-provider", "spotify");
  await expect(entries.nth(0).getByTestId("playlist-who")).toContainText("Dedicada por ti");
  await expect(entries.nth(1)).toHaveAttribute("data-source", "note"); // hace 20 h
  await expect(entries.nth(1).getByTestId("playlist-who")).toContainText("En tu notica");
  await expect(entries.nth(2)).toHaveAttribute("data-provider", "youtube"); // la de Laura, hace 36 h
  await expect(entries.nth(2).getByTestId("playlist-who")).toContainText("Dedicada por Laura");
  await expect(entries.nth(2).getByTestId("playlist-message")).toHaveText("Para cuando te toque manejar con trancón.");
  // Cada tarjeta se puede escuchar o abrir fuera.
  await expect(entries.nth(1).getByTestId("song-open")).toHaveAttribute("href", SPOTIFY_URL);
  await expect(entries.nth(2).getByTestId("song-play")).toHaveAccessibleName("Reproducir en YouTube");
  // La de la notica lleva a la notica y no se quita desde aquí.
  await expect(entries.nth(1).getByTestId("playlist-note-link")).toBeVisible();
  await expect(entries.nth(1).getByTestId("dedication-remove")).toHaveCount(0);
});

test("la canción de una notica recibida no aparece hasta que se abre", async ({ page }) => {
  await signIn(page, "laura");
  await page.goto("/playlist");
  // Solo las dos dedicatorias: la cartica sellada de Iván todavía no se abrió.
  await expect(page.getByTestId("playlist-entry")).toHaveCount(2);
  await expect(page.locator('[data-source="note"]')).toHaveCount(0);
  await expect(page.locator(`a[href="${SPOTIFY_URL}"]`)).toHaveCount(0);

  await openSealedLetter(page);
  await page.goto("/playlist");
  await expect(page.getByTestId("playlist-entry")).toHaveCount(3);
  const fromNote = page.locator('[data-source="note"]');
  await expect(fromNote).toHaveCount(1);
  await expect(fromNote.getByTestId("playlist-who")).toContainText("En una notica de Iván");
  await expect(fromNote.getByTestId("song-open")).toHaveAttribute("href", SPOTIFY_URL);
  await fromNote.getByTestId("playlist-note-link").click();
  await page.waitForURL(/\/notica\//);
});

test("dedicar una canción: aparece de primera, la otra persona la ve y solo quien la dedicó la puede quitar", async ({ browser }) => {
  const laura = await newSession(browser, "laura");
  const ivan = await newSession(browser, "ivan");
  await laura.page.goto("/playlist");
  await openForm(laura.page);
  // Se pega lo que manda el botón de compartir: se queda con el enlace.
  await laura.page.getByTestId("dedicate-link").fill(`Escucha esto ${NEW_SPOTIFY}?si=abc123 te la dedico`);
  await expect(laura.page.getByTestId("dedicate-link")).toHaveValue(`${NEW_SPOTIFY}?si=abc123`);
  await expect(laura.page.getByTestId("dedicate-hint")).toContainText("Spotify");
  await laura.page.getByTestId("dedicate-message").fill("Para el sábado");
  await laura.page.getByTestId("dedicate-send").click();

  await expect(laura.page.getByTestId("dedicate-form")).toHaveCount(0);
  const mine = laura.page.getByTestId("playlist-entry").first();
  await expect(mine.getByTestId("playlist-message")).toHaveText("Para el sábado");
  await expect(mine.getByTestId("playlist-who")).toContainText("Dedicada por ti");
  await expect(mine.getByTestId("song-open")).toHaveAttribute("href", NEW_SPOTIFY);
  await expect(laura.page.getByTestId("playlist-entry")).toHaveCount(3);

  // Iván la ve de inmediato, como dedicada por Laura, y no puede quitarla.
  await ivan.page.goto("/playlist");
  const theirs = ivan.page.getByTestId("playlist-entry").filter({ hasText: "Para el sábado" });
  await expect(theirs).toHaveCount(1);
  await expect(theirs.getByTestId("playlist-who")).toContainText("Dedicada por Laura");
  await expect(theirs.getByTestId("dedication-remove")).toHaveCount(0);

  // Laura la quita con confirmación.
  await mine.getByTestId("dedication-remove").click();
  await expect(laura.page.getByTestId("playlist-entry")).toHaveCount(3);
  await mine.getByTestId("dedication-remove-confirm").click();
  await expect(laura.page.getByTestId("playlist-entry")).toHaveCount(2);
  await expect(laura.page.getByText("Para el sábado")).toHaveCount(0);
  await ivan.page.reload();
  await expect(ivan.page.getByTestId("playlist-entry")).toHaveCount(3); // sin la dedicatoria quitada
  await expect(ivan.page.getByText("Para el sábado")).toHaveCount(0);
  await laura.ctx.close();
  await ivan.ctx.close();
});

test("no se pueden dedicar un TikTok, otro enlace ni nada: se explica por qué y no se guarda", async ({ page }) => {
  await signIn(page, "ivan");
  await page.goto("/playlist");
  await openForm(page);
  await page.getByTestId("dedicate-send").click();
  await expect(page.getByTestId("dedicate-error")).toContainText("Pega el enlace de una canción de YouTube o Spotify.");

  await page.getByTestId("dedicate-link").fill(TIKTOK_URL);
  await expect(page.getByTestId("link-problem")).toContainText("YouTube o Spotify");
  await page.getByTestId("dedicate-send").click();
  await expect(page.getByTestId("dedicate-error")).toContainText("YouTube o Spotify");
  await page.getByTestId("dedicate-link").fill("https://ejemplo.test/cancion");
  await expect(page.getByTestId("link-problem")).toContainText("YouTube o Spotify");
  await page.getByTestId("dedicate-link").fill("esto no es un enlace");
  await expect(page.getByTestId("link-problem")).toBeVisible();
  await expect(page.getByTestId("playlist-entry")).toHaveCount(3);

  // El mensaje no pasa de 140 y se cuenta.
  await page.getByTestId("dedicate-message").fill("a".repeat(200));
  await expect(page.getByTestId("dedicate-message")).toHaveValue("a".repeat(140));
  await expect(page.getByText("140/140")).toBeVisible();
  // Cancelar cierra sin guardar.
  await page.getByRole("button", { name: "Cancelar" }).click();
  await expect(page.getByTestId("dedicate-form")).toHaveCount(0);
  await expect(page.getByTestId("dedicate-open")).toBeFocused();
  await expect(page.getByTestId("playlist-entry")).toHaveCount(3);
});

test("un doble toque en Dedicar guarda una sola canción", async ({ page }) => {
  await signIn(page, "ivan");
  await page.goto("/playlist");
  await openForm(page);
  await page.getByTestId("dedicate-link").fill("https://www.youtube.com/watch?v=aqz-KE-bpKQ");
  await page.getByTestId("dedicate-send").dblclick();
  await expect(page.getByTestId("dedicate-form")).toHaveCount(0);
  await expect(page.getByTestId("playlist-entry")).toHaveCount(4);
  await page.reload();
  await expect(page.getByTestId("playlist-entry")).toHaveCount(4);
  await expect(page.getByTestId("playlist-entry").filter({ hasText: "Dedicada por ti" })).toHaveCount(2);
});

test("sin canciones se invita a dedicar la primera", async ({ page }) => {
  await resetData(page, "empty");
  await signIn(page, "ivan");
  await page.goto("/playlist");
  await expect(page.getByTestId("empty-state")).toContainText("Todavía no hay canciones");
  await expect(page.getByTestId("playlist")).toHaveCount(0);
  await expect(page.getByTestId("dedicate-open")).toBeVisible();
  await noHorizontalOverflow(page);
  await expectNoSeriousViolations(page);
  await openForm(page);
  await page.getByTestId("dedicate-link").fill("https://youtu.be/dQw4w9WgXcQ");
  await page.getByTestId("dedicate-send").click();
  await expect(page.getByTestId("playlist-entry")).toHaveCount(1);
  await expect(page.getByTestId("empty-state")).toHaveCount(0);
});

test("en el celular no se desborda, el formulario es accesible y las tarjetas se reproducen de una en una", async ({ browser }) => {
  const ivan = await newSession(browser, "ivan", { viewport: { width: 375, height: 812 } });
  const { page } = ivan;
  await page.goto("/playlist");
  await expect(page.getByTestId("playlist-entry")).toHaveCount(3);
  await noHorizontalOverflow(page);
  await expectNoSeriousViolations(page);
  await openForm(page);
  await noHorizontalOverflow(page);
  await expectNoSeriousViolations(page);
  // Los objetivos táctiles miden al menos 44 px.
  for (const id of ["dedicate-send", "dedicate-link"]) {
    const box = await page.getByTestId(id).boundingBox();
    expect(box!.height, id).toBeGreaterThanOrEqual(44);
  }
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("dedicate-form")).toHaveCount(0);
  await expect(page.getByTestId("dedicate-open")).toBeFocused();

  // Solo suena una tarjeta a la vez.
  const entries = page.getByTestId("playlist-entry");
  await entries.nth(0).getByTestId("song-play").click();
  await expect(page.locator('[data-testid="song-preview"][data-state="playing"]')).toHaveCount(1);
  await entries.nth(1).getByTestId("song-play").click();
  await expect(page.locator('[data-testid="song-preview"][data-state="playing"]')).toHaveCount(1);
  await expect(entries.nth(1).getByTestId("song-preview")).toHaveAttribute("data-state", "playing");
  await expect(entries.nth(0).getByTestId("song-preview")).toHaveAttribute("data-state", "card");
  await ivan.ctx.close();
});

test("sin espacio la playlist manda a empezar, como el resto de la app", async ({ page }) => {
  await signIn(page, "extrano");
  await page.goto("/playlist");
  await page.waitForURL("**/empezar");
});

test("en un espacio en pausa se escucha todo, pero no se dedica ni se quita", async ({ browser }) => {
  const laura = await newSession(browser, "laura");
  const ivan = await newSession(browser, "ivan");
  await pauseSpace(laura.page);
  for (const { page } of [laura, ivan]) {
    await page.goto("/playlist");
    await expect(page.getByTestId("playlist-paused")).toContainText("en pausa");
    await expect(page.getByTestId("dedicate-open")).toHaveCount(0);
    await expect(page.getByTestId("dedication-remove")).toHaveCount(0);
    // Todo se sigue leyendo y escuchando.
    await expect(page.getByTestId("playlist-entry").first()).toBeVisible();
    await noHorizontalOverflow(page);
    await expectNoSeriousViolations(page);
    await page.getByTestId("song-play").first().click();
    await expect(page.getByTestId("song-frame")).toBeVisible();
  }
  await expect(laura.page.getByTestId("playlist-entry").filter({ hasText: "Dedicada por ti" })).toHaveCount(1);
  // Al quitar la pausa vuelve todo.
  await laura.page.goto("/perfil");
  await laura.page.getByTestId("resume-space").click();
  await expect(laura.page.getByTestId("pause-space")).toBeVisible();
  await laura.page.goto("/playlist");
  await expect(laura.page.getByTestId("playlist-paused")).toHaveCount(0);
  await expect(laura.page.getByTestId("dedicate-open")).toBeVisible();
  await expect(laura.page.getByTestId("dedication-remove")).toHaveCount(1);
  await laura.ctx.close();
  await ivan.ctx.close();
});

test("si el servidor falla o rechaza, el formulario lo dice, conserva lo escrito y se puede reintentar", async ({ page }) => {
  await signIn(page, "ivan");
  await page.goto("/playlist");
  await openForm(page);
  await page.getByTestId("dedicate-link").fill("https://youtu.be/aqz-KE-bpKQ");
  await page.getByTestId("dedicate-message").fill("Para el viernes");

  // El servidor responde 500 a la acción: se avisa y el botón vuelve a estar disponible.
  await page.route("**/playlist", (route) => (route.request().headers()["next-action"] ? route.fulfill({ status: 500, contentType: "text/plain", body: "boom" }) : route.continue()));
  await page.getByTestId("dedicate-send").click();
  await expect(page.getByTestId("dedicate-error")).toContainText("No pudimos guardar la canción. Inténtalo nuevamente.");
  await expect(page.getByTestId("dedicate-send")).toBeEnabled();
  await expect(page.getByTestId("dedicate-link")).toHaveValue("https://youtu.be/aqz-KE-bpKQ");
  await expect(page.getByTestId("dedicate-message")).toHaveValue("Para el viernes");
  await expect(page.getByTestId("playlist-entry")).toHaveCount(3);

  // Sin el fallo, el mismo envío guarda.
  await page.unroute("**/playlist");
  await page.getByTestId("dedicate-send").click();
  await expect(page.getByTestId("dedicate-form")).toHaveCount(0);
  await expect(page.getByTestId("playlist-entry")).toHaveCount(4);
  await expect(page.getByTestId("playlist-entry").first().getByTestId("playlist-message")).toHaveText("Para el viernes");
});

test("un rechazo del servidor (demasiadas canciones seguidas) se muestra en el formulario", async ({ page }) => {
  await resetLong(page);
  await signIn(page, "ivan");
  await page.goto("/playlist");
  await openForm(page);
  await page.getByTestId("dedicate-link").fill("https://youtu.be/aqz-KE-bpKQ");
  await page.getByTestId("dedicate-send").click();
  await expect(page.getByTestId("dedicate-error")).toContainText("Demasiadas canciones seguidas");
  await expect(page.getByTestId("dedicate-form")).toBeVisible();
  await expect(page.getByTestId("dedicate-send")).toBeEnabled();
  await expect(page.getByTestId("dedicate-link")).toHaveValue("https://youtu.be/aqz-KE-bpKQ");
});

test("el mensaje cuenta emojis como uno: 140 caben y no se pasa de ahí", async ({ page }) => {
  await signIn(page, "ivan");
  await page.goto("/playlist");
  await openForm(page);
  await page.getByTestId("dedicate-link").fill("https://youtu.be/aqz-KE-bpKQ");
  await page.getByTestId("dedicate-message").fill("😀".repeat(150));
  await expect(page.getByText("140/140")).toBeVisible();
  expect(Array.from(await page.getByTestId("dedicate-message").inputValue())).toHaveLength(140);
  await page.getByTestId("dedicate-send").click();
  await expect(page.getByTestId("dedicate-form")).toHaveCount(0);
  await expect(page.getByTestId("playlist-entry").first().getByTestId("playlist-message")).toHaveText("😀".repeat(140));
});

test("con más de 100 canciones se muestran 100, se dice y «Ver más» llega a la notica vieja ya abierta", async ({ browser }) => {
  const laura = await newSession(browser, "laura");
  const { page } = laura;
  await resetLong(page);
  await page.goto("/playlist");
  const entries = page.getByTestId("playlist-entry");
  // El enlace de canal es lo más nuevo y no se puede incrustar: no se come el cupo.
  await expect(entries).toHaveCount(100);
  await expect(page.getByText("Un canal no es una canción")).toHaveCount(0);
  await expect(page.getByTestId("playlist-count")).toHaveText("Mostrando las 100 canciones más nuevas.");
  await expect(page.locator('[data-source="note"]')).toHaveCount(0);
  await noHorizontalOverflow(page);
  await expectNoSeriousViolations(page);

  await page.getByTestId("playlist-more").click();
  await page.waitForURL("**/playlist?mostrar=200");
  // 150 + las 2 de ejemplo + la notica vieja que Laura ya abrió (la de ejemplo sin abrir sigue sin salir).
  await expect(entries).toHaveCount(153);
  await expect(page.getByTestId("playlist-more")).toHaveCount(0);
  await expect(page.getByTestId("playlist-count")).toHaveCount(0);
  const old = page.locator('[data-source="note"]');
  await expect(old).toHaveCount(1);
  await expect(old.getByTestId("playlist-who")).toContainText("En una notica de Iván");
  await expect(old.getByTestId("song-open")).toHaveAttribute("href", "https://open.spotify.com/track/7GhIk7Il098yCjg4BQjzvb");
  await expect(entries.last()).toHaveAttribute("data-source", "note");

  // Un valor raro vale una página; uno enorme, el máximo (aquí ya cabe todo).
  await page.goto("/playlist?mostrar=abc");
  await expect(entries).toHaveCount(100);
  await page.goto("/playlist?mostrar=99999");
  await expect(entries).toHaveCount(153);
  await laura.ctx.close();
});

test("oEmbed lento no frena la página: se escucha enseguida y solo las más nuevas reciben título", async ({ page }) => {
  await resetLong(page);
  await signIn(page, "laura");
  await page.context().addCookies([{ name: "noticas_preview_song_delay", value: "4000", url: new URL(page.url()).origin }]);
  // La respuesta sigue abierta hasta que llegan los metadatos (4 s), pero la tarjeta ya es interactiva.
  await page.goto("/playlist", { waitUntil: "commit" });
  const started = Date.now();
  await page.getByTestId("song-play").first().click({ timeout: 4000 });
  await expect(page.getByTestId("song-frame")).toBeVisible({ timeout: 2500 });
  expect(Date.now() - started, "no esperó a oEmbed").toBeLessThan(3500);
  // Cuando llegan, solo las 24 más nuevas los traen (la lista llega a 100).
  await expect(page.getByTestId("playlist-entry").nth(23).getByTestId("song-preview")).toContainText("Canción de ejemplo", { timeout: 10_000 });
  await expect(page.getByTestId("playlist-entry").nth(24)).not.toContainText("Canción de ejemplo");
});

test("sin metadatos de oEmbed (falló o no hay red) las tarjetas se ven y suenan igual", async ({ page }) => {
  await signIn(page, "ivan");
  await page.goto("/playlist");
  // En vista previa no se consulta oEmbed: es el mismo caso que una consulta que falló (null).
  await expect(page.getByTestId("playlist-entry")).toHaveCount(3);
  await expect(page.getByTestId("playlist-entry").first()).not.toContainText("Canción de ejemplo");
  await expect(page.getByTestId("song-play").first()).toBeVisible();
  await page.getByTestId("song-play").first().click();
  await expect(page.getByTestId("song-frame")).toBeVisible();
});
