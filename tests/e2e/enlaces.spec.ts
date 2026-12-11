import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type Request } from "@playwright/test";
import { LINK_PROBLEMS } from "../../lib/link";
import { newSession, noHorizontalOverflow, resetData } from "./helpers";

// Cualquier enlace en una notica: TikTok con reproductor al tocar, y el resto
// (Instagram incluido) como tarjeta de enlace que no habla con nadie hasta que se
// toca «Abrir enlace». Aquí no hay red: lo que sale a TikTok o Instagram se
// atiende en falso y se cuenta. Las reglas de validación y de los enlaces cortos
// se prueban en `npm run test:unit`.

const BASE_NOTE = "Hoy estuve pensando en lo bonito"; // la cartica de ejemplo de Iván a Laura
const PLAIN_NOTE = "Vi este café"; // sin enlace
const TIKTOK_ID = "6718335390845095173";
const TIKTOK_URL = `https://www.tiktok.com/@scout2015/video/${TIKTOK_ID}?is_from_webapp=1`;
const INSTAGRAM_URL = "https://www.instagram.com/reel/Cxyz123abc/?igsh=abc";
const RANDOM_URL = "https://ejemplo.test/un-articulo-largo/con-muchas/partes?x=1";
const EXTERNAL_HOST = /(^|\.)(tiktok\.com|tiktokcdn\.com|tiktokv\.com|byteoversea\.com|instagram\.com|cdninstagram\.com|ejemplo\.test)$/;

function externalHost(url: URL) {
  return EXTERNAL_HOST.test(url.hostname);
}

test.beforeEach(async ({ page }) => {
  await resetData(page);
});

/** Atiende en falso lo que salga a esos sitios y lo anota (también las solicitudes de documentos del iframe). */
async function trackExternal(page: Page) {
  const seen: string[] = [];
  await page.route(externalHost, (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>externo</title><p>externo</p>" }));
  page.on("request", (r: Request) => {
    if (EXTERNAL_HOST.test(new URL(r.url()).hostname)) seen.push(r.url());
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

/** Iván cambia el enlace de la cartica de ejemplo con el editor de las ya entregadas. */
async function setLink(page: Page, url: string) {
  await page.goto("/noticas?ver=enviadas");
  await page.getByTestId("note-card").filter({ hasText: BASE_NOTE }).click();
  await page.waitForURL(/\/notica\//);
  await page.getByTestId("edit-note").click();
  await page.getByTestId("edit-music").fill(url);
  await page.getByTestId("save-edit").click();
  await expect(page.getByTestId("inline-editor")).toHaveCount(0);
}

test("el campo de enlace dice qué detectó (sin nombrar el sitio) y da el motivo de cada rechazo", async ({ browser }) => {
  const ivan = await newSession(browser, "ivan");
  const { page } = ivan;
  await page.goto("/escribir");
  await page.getByRole("button", { name: "Enlace", exact: true }).click();
  const input = page.getByTestId("note-music");
  const hint = page.getByTestId("link-hint");

  // El campo se llama «Enlace»: el aviso va fuera de la etiqueta y no se cuela en su nombre accesible.
  await expect(input).toHaveAccessibleName("Enlace");
  await input.fill(TIKTOK_URL);
  await expect(hint).toHaveText("Es un TikTok: al abrir la notica se verá con su reproductor.");
  await expect(input).toHaveAccessibleName("Enlace");
  expect(await hint.evaluate((el) => el.closest("label") === null), "el aviso no está dentro de la etiqueta").toBe(true);
  expect(await hint.evaluate((el) => !!el.closest("[aria-live=polite]")), "es una región polite").toBe(true);
  await input.fill("https://vm.tiktok.com/ZMabcdefg/");
  await expect(hint).toHaveText("Es un TikTok: se verá con su reproductor si TikTok lo permite.");
  await input.fill("https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC");
  await expect(hint).toHaveText("Es una canción: al abrir la notica se verá con su reproductor.");
  await input.fill("https://youtu.be/dQw4w9WgXcQ");
  await expect(hint).toHaveText("Es una canción: al abrir la notica se verá con su reproductor.");
  // Texto fijo por tipo: dos sitios distintos dicen exactamente lo mismo (no se re-anuncia el host en cada letra).
  await input.fill(INSTAGRAM_URL);
  await expect(hint).toHaveText("Es un enlace: se abrirá con un toque.");
  await input.fill("https://ejemplo.test/otra-cosa");
  await expect(hint).toHaveText("Es un enlace: se abrirá con un toque.");
  await expect(input).toHaveAccessibleName("Enlace");

  // Cada rechazo dice su motivo (el mismo que da el servidor), sin pista, y no deja enviar.
  await page.getByTestId("note-content").fill("Con un enlace malo");
  const long = `https://ejemplo.com/${"a".repeat(500)}`;
  for (const [bad, reason] of [
    ["http://ejemplo.com/a", LINK_PROBLEMS.http],
    ["javascript:alert(1)", LINK_PROBLEMS.noHttps],
    ["www.tiktok.com/@alguien/video/1", LINK_PROBLEMS.bareWww],
    ["mira esto", LINK_PROBLEMS.spaces],
    [long, LINK_PROBLEMS.tooLong],
    ["https://127.0.0.1/x", LINK_PROBLEMS.forbiddenAddress],
    ["https://localhost/x", LINK_PROBLEMS.forbiddenAddress],
    ["https://usuario@ejemplo.com/", LINK_PROBLEMS.forbiddenAddress],
    ["https://ejemplo.com:8443/", LINK_PROBLEMS.forbiddenAddress],
    ["https://ejemplo/x", LINK_PROBLEMS.badDomain],
  ] as const) {
    await input.fill(bad);
    await expect(input, bad).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByTestId("link-problem"), bad).toHaveText(reason);
    await expect(input, bad).toHaveAccessibleDescription(reason);
    await expect(hint, bad).toHaveCount(0);
    await page.getByTestId("send-note").click();
    await expect(page.getByTestId("editor-error"), bad).toHaveText(reason);
    await expect(page).toHaveURL(/\/escribir/);
  }
  await input.fill(INSTAGRAM_URL);
  await expect(input).toHaveAttribute("aria-invalid", "false");
  await expect(page.getByTestId("link-problem")).toHaveCount(0);
  await noHorizontalOverflow(page);
  await expectNoSeriousViolations(page);
  await ivan.ctx.close();
});

test("lo que comparten otras apps (texto con un enlace) se queda en el enlace, al pegar, escribir y salir del campo", async ({ browser }) => {
  const ivan = await newSession(browser, "ivan");
  const { page } = ivan;
  await page.goto("/escribir");
  await page.getByRole("button", { name: "Enlace", exact: true }).click();
  const input = page.getByTestId("note-music");

  // Cambio (lo que hace un relleno o el teclado al pegar).
  await input.fill("Mira esto https://vm.tiktok.com/ZMabcdefg/ ¡qué risa!");
  await expect(input).toHaveValue("https://vm.tiktok.com/ZMabcdefg/");
  await expect(page.getByTestId("link-hint")).toHaveText("Es un TikTok: se verá con su reproductor si TikTok lo permite.");
  await expect(page.getByTestId("link-problem")).toHaveCount(0);

  // Pegar de verdad (evento de portapapeles), con la puntuación del final.
  await input.fill("");
  await input.focus();
  await page.evaluate(() => {
    const el = document.activeElement as HTMLInputElement;
    const data = new DataTransfer();
    data.setData("text", "Te va a encantar (https://www.instagram.com/reel/Cxyz123abc/?igsh=abc), de verdad.");
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await expect(input).toHaveValue("https://www.instagram.com/reel/Cxyz123abc/?igsh=abc");

  // Y la edición de una notica entregada hace lo mismo.
  await page.goto("/noticas?ver=enviadas");
  await page.getByTestId("note-card").filter({ hasText: BASE_NOTE }).click();
  await page.getByTestId("edit-note").click();
  await page.getByTestId("edit-music").fill("Escucha: https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC.");
  await expect(page.getByTestId("edit-music")).toHaveValue("https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC");
  await ivan.ctx.close();
});

test("TikTok: tarjeta sin red hasta tocar, y el reproductor sale solo de www.tiktok.com", async ({ browser }) => {
  const ivan = await newSession(browser, "ivan");
  const { page } = ivan;
  const requests = await trackExternal(page);
  await setLink(page, TIKTOK_URL);

  const card = page.getByTestId("song-preview");
  await expect(card).toBeVisible();
  await expect(card).toHaveAttribute("data-provider", "tiktok");
  await expect(card).toHaveAttribute("data-state", "card");
  await expect(card).toContainText("@scout2015");
  await expect(card.getByTestId("song-play")).toHaveAccessibleName("Reproducir en TikTok");
  await expect(card.getByTestId("song-caption")).toContainText("TikTok");
  await expect(card.getByTestId("song-open")).toHaveAttribute("href", TIKTOK_URL);
  await expect(card.locator("img")).toHaveCount(0);
  await expect(page.locator("iframe")).toHaveCount(0);
  await expect(page.getByTestId("link-card")).toHaveCount(0);
  await page.waitForLoadState("networkidle");
  expect(requests, "ninguna solicitud a TikTok antes de tocar").toEqual([]);
  await noHorizontalOverflow(page);
  await expectNoSeriousViolations(page);

  const before = (await card.boundingBox())!;
  expect(before.height, "vertical, como TikTok").toBeGreaterThan(before.width);
  expect(before.height, "cabe en un teléfono").toBeLessThan(844 * 0.8);

  await card.getByTestId("song-play").click();
  const frame = page.getByTestId("song-frame");
  await expect(frame).toHaveCount(1);
  await expect(card).toHaveAttribute("data-state", "playing");
  await expect(frame).toHaveAttribute("src", `https://www.tiktok.com/player/v1/${TIKTOK_ID}?autoplay=1`);
  await expect(frame).toHaveAttribute("title", "Reproductor de TikTok");
  await expect(frame).toHaveAttribute("referrerpolicy", "strict-origin-when-cross-origin");
  await expect(frame).toHaveAttribute("sandbox", "allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox");
  await expect(frame).toHaveAttribute("allow", "autoplay; encrypted-media; fullscreen; picture-in-picture");
  await expect(frame).toBeFocused();
  await expect.poll(() => requests.filter((u) => u.startsWith(`https://www.tiktok.com/player/v1/${TIKTOK_ID}`))).toHaveLength(1);
  expect(requests.every((u) => new URL(u).hostname === "www.tiktok.com"), "solo el reproductor de TikTok").toBe(true);

  // Sin salto: la zona del reproductor mide lo mismo antes y después.
  await settle(page);
  const after = (await card.boundingBox())!;
  expect(Math.abs(after.height - before.height), "la altura no salta").toBeLessThanOrEqual(1);
  expect(Math.abs(after.width - before.width)).toBeLessThanOrEqual(1);
  await noHorizontalOverflow(page);
  await expectNoSeriousViolations(page);

  await card.getByTestId("song-close").click();
  await expect(page.locator("iframe")).toHaveCount(0);
  await expect(card.getByTestId("song-play")).toBeFocused();
  await ivan.ctx.close();
});

test("TikTok: teclado (Enter reproduce, Escape cierra) y 375 px sin desbordar", async ({ browser }) => {
  const ivan = await newSession(browser, "ivan", { viewport: { width: 375, height: 812 } });
  const { page } = ivan;
  await trackExternal(page);
  await setLink(page, TIKTOK_URL);
  const card = page.getByTestId("song-preview");
  const play = card.getByTestId("song-play");

  const box = (await card.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(375);
  await noHorizontalOverflow(page);

  await play.focus();
  await page.keyboard.press("Enter");
  await expect(card).toHaveAttribute("data-state", "playing");
  await expect(page.getByTestId("song-frame")).toBeFocused();
  await noHorizontalOverflow(page);

  await card.getByTestId("song-close").focus();
  await page.keyboard.press("Escape");
  await expect(page.locator("iframe")).toHaveCount(0);
  await expect(play).toBeFocused();
  await page.keyboard.press("Space");
  await expect(card).toHaveAttribute("data-state", "playing");
  await ivan.ctx.close();
});

test("Instagram: tarjeta de enlace con el host real, sin red hasta tocar y sin incrustar", async ({ browser }) => {
  const ivan = await newSession(browser, "ivan");
  const { page } = ivan;
  const requests = await trackExternal(page);
  await setLink(page, INSTAGRAM_URL);

  const card = page.getByTestId("link-card");
  await expect(card).toBeVisible();
  await expect(card.getByTestId("link-host")).toHaveText("www.instagram.com");
  await expect(card.getByTestId("link-detail")).toHaveText("Instagram · /reel/…");
  await expect(card.getByTestId("link-external-note"), "Instagram es un sitio conocido").toHaveCount(0);
  const open = card.getByTestId("link-open");
  await expect(open).toContainText("Abrir enlace");
  await expect(open).toHaveAccessibleName("Abrir enlace de www.instagram.com (se abre en una pestaña nueva)");
  await expect(page.getByRole("complementary"), "la tarjeta no agrega un punto de referencia").toHaveCount(0);
  await expect(open).toHaveAttribute("href", INSTAGRAM_URL);
  await expect(open).toHaveAttribute("target", "_blank");
  await expect(open).toHaveAttribute("rel", "noopener noreferrer nofollow");
  await expect(page.locator("iframe")).toHaveCount(0);
  await expect(page.getByTestId("song-preview")).toHaveCount(0);
  await expect(card.locator("img")).toHaveCount(0);
  await page.waitForLoadState("networkidle");
  expect(requests, "ninguna solicitud a Instagram antes de tocar").toEqual([]);
  await noHorizontalOverflow(page);
  await expectNoSeriousViolations(page);
  const size = (await open.boundingBox())!;
  expect(size.height, "objetivo táctil").toBeGreaterThanOrEqual(44);
  await ivan.ctx.close();
});

test("otro enlace: tarjeta genérica con el aviso de que sale de Noticas, y a 375 px cabe", async ({ browser }) => {
  const ivan = await newSession(browser, "ivan", { viewport: { width: 375, height: 812 } });
  const { page } = ivan;
  const requests = await trackExternal(page);
  await setLink(page, RANDOM_URL);

  const card = page.getByTestId("link-card");
  await expect(card.getByTestId("link-host")).toHaveText("ejemplo.test");
  await expect(card.getByTestId("link-detail")).toHaveText("/un-articulo-largo/…");
  await expect(card.getByTestId("link-external-note")).toHaveText("Enlace externo: se abre fuera de Noticas.");
  await expect(card.getByTestId("link-open")).toHaveAttribute("href", RANDOM_URL);
  await expect(card.getByTestId("link-open")).toHaveAttribute("rel", "noopener noreferrer nofollow");
  expect(requests).toEqual([]);
  const box = (await card.boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(375);
  await noHorizontalOverflow(page);
  await expectNoSeriousViolations(page);

  // Un dominio internacional parecido a otro se muestra como lo que es (xn--), nunca como el sitio que imita.
  await setLink(page, "https://аpple.com/id");
  await expect(card.getByTestId("link-host")).toHaveText(/^xn--/);
  await expect(card.getByTestId("link-external-note")).toBeVisible();
  await ivan.ctx.close();
});

test("las listas marcan con nota musical las canciones y con enlace lo demás, y la notica editada refresca su tarjeta", async ({ browser }) => {
  const ivan = await newSession(browser, "ivan", { viewport: { width: 375, height: 812 } });
  const { page } = ivan;
  await trackExternal(page);

  // De fábrica: una canción de Spotify (nota musical) y una notica sin enlace (sin marca).
  await page.goto("/noticas?ver=enviadas");
  let note = page.getByTestId("note-card").filter({ hasText: BASE_NOTE });
  await expect(note.getByTestId("link-mark")).toHaveAttribute("data-kind", "song");
  await expect(note).toHaveAttribute("aria-label", /, con una canción/);
  await expect(page.getByTestId("note-card").filter({ hasText: PLAIN_NOTE }).getByTestId("link-mark")).toHaveCount(0);
  await expect(page.getByTestId("note-card").filter({ hasText: PLAIN_NOTE })).not.toHaveAttribute("aria-label", /con un(a)? (canción|enlace)/);

  // Una notica editada con un enlace que no es música cambia la marca y la tarjeta de la lectura.
  await setLink(page, INSTAGRAM_URL);
  await expect(page.getByTestId("link-card")).toBeVisible();
  await expect(page.getByTestId("song-preview")).toHaveCount(0);
  await page.goto("/noticas?ver=enviadas");
  note = page.getByTestId("note-card").filter({ hasText: BASE_NOTE });
  await expect(note.getByTestId("link-mark")).toHaveAttribute("data-kind", "link");
  await expect(note.getByTestId("link-mark")).toHaveAttribute("aria-label", "Tiene un enlace");
  await expect(note.getByTestId("link-mark")).toHaveAttribute("title", "Tiene un enlace");
  await expect(note).toHaveAttribute("aria-label", /, con un enlace/);
  const fits = await note.evaluate((card) => {
    const mark = card.querySelector("[data-testid=link-mark]")!.getBoundingClientRect();
    const footer = card.querySelector("footer")!.getBoundingClientRect();
    const paper = card.querySelector("article")!.getBoundingClientRect();
    return { insideFooter: mark.left >= footer.left - 1 && mark.right <= footer.right + 1, insidePaper: mark.left >= paper.left && mark.right <= paper.right };
  });
  expect(fits).toEqual({ insideFooter: true, insidePaper: true });
  await noHorizontalOverflow(page);
  await expectNoSeriousViolations(page);

  // TikTok también lleva la marca de enlace (no la de música), y al editar la tarjeta pasa de enlace a reproductor.
  await setLink(page, TIKTOK_URL);
  await expect(page.getByTestId("song-preview")).toHaveAttribute("data-provider", "tiktok");
  await expect(page.getByTestId("link-card")).toHaveCount(0);
  await page.goto("/noticas?ver=enviadas");
  await expect(page.getByTestId("note-card").filter({ hasText: BASE_NOTE }).getByTestId("link-mark")).toHaveAttribute("data-kind", "link");

  // Quitar el enlace quita la marca.
  await setLink(page, "");
  await expect(page.getByTestId("link-card")).toHaveCount(0);
  await expect(page.getByTestId("song-preview")).toHaveCount(0);
  await page.goto("/noticas?ver=enviadas");
  await expect(page.getByTestId("note-card").filter({ hasText: BASE_NOTE }).getByTestId("link-mark")).toHaveCount(0);
  await ivan.ctx.close();
});

test("un sobre «Ábrelo cuando…» sin abrir no delata el enlace", async ({ browser }) => {
  const ivan = await newSession(browser, "ivan");
  await ivan.page.goto("/noticas?ver=enviadas");
  await ivan.page.getByTestId("note-card").filter({ hasText: "Respira. Todo va a salir bien" }).click();
  await ivan.page.getByTestId("edit-note").click();
  await ivan.page.getByTestId("edit-music").fill(INSTAGRAM_URL);
  await ivan.page.getByTestId("save-edit").click();
  await expect(ivan.page.getByTestId("inline-editor")).toHaveCount(0);
  await ivan.ctx.close();

  const laura = await newSession(browser, "laura");
  await laura.page.goto("/noticas?ver=recibidas");
  const sealed = laura.page.getByTestId("note-card").filter({ hasText: "Cuando tengas un día difícil" });
  await expect(sealed).not.toHaveAttribute("aria-label", /enlace|canción/);
  await expect(sealed.getByTestId("link-mark")).toHaveCount(0);
  await sealed.click();
  await laura.page.getByTestId("open-envelope").click();
  await expect(laura.page.getByTestId("link-card")).toBeVisible();
  await laura.ctx.close();
});

test("el host nunca se recorta: un subdominio larguísimo no esconde el dominio real, que va resaltado", async ({ browser }) => {
  const ivan = await newSession(browser, "ivan", { viewport: { width: 375, height: 812 } });
  const { page } = ivan;
  const host = "accounts.google.com.verify-session.evil-example.xyz";
  await trackExternal(page);
  await setLink(page, `https://${host}/login`);

  const card = page.getByTestId("link-card");
  const hostLine = card.getByTestId("link-host");
  await expect(hostLine).toHaveText(host);
  await expect(card.getByTestId("link-domain")).toHaveText("evil-example.xyz");
  const facts = await hostLine.evaluate((el) => {
    const style = getComputedStyle(el);
    const domain = el.querySelector("[data-testid=link-domain]")!;
    const domainStyle = getComputedStyle(domain);
    const lineHeight = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.5;
    return {
      clipped: el.scrollWidth > el.clientWidth,
      ellipsis: style.textOverflow === "ellipsis",
      wraps: el.getBoundingClientRect().height > lineHeight * 1.2,
      weight: Number(domainStyle.fontWeight),
      sameColor: domainStyle.color === style.color,
    };
  });
  expect(facts.clipped, "no se corta").toBe(false);
  expect(facts.ellipsis, "sin puntos suspensivos").toBe(false);
  expect(facts.wraps, "se parte en varias líneas").toBe(true);
  expect(facts.weight, "el dominio real resalta").toBeGreaterThanOrEqual(600);
  expect(facts.sameColor, "y con otro color").toBe(false);
  await expect(card.getByTestId("link-external-note")).toBeVisible();
  const box = (await card.boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(375);
  await noHorizontalOverflow(page);
  await expectNoSeriousViolations(page);
  await ivan.ctx.close();
});

test("TikTok: «Cerrar reproductor» y «Abrir en TikTok» caben enteros en la tarjeta, a 430 px y en escritorio, sin saltos de alto", async ({ browser }) => {
  for (const viewport of [{ width: 430, height: 932 }, { width: 1280, height: 800 }]) {
    const ivan = await newSession(browser, "ivan", { viewport });
    const { page } = ivan;
    await trackExternal(page);
    await setLink(page, TIKTOK_URL);
    const card = page.getByTestId("song-preview");
    const label = `${viewport.width}px`;
    await expect(card.getByTestId("song-open"), label).toHaveText("Abrir en TikTok");

    const inside = async () => {
      const fig = (await card.boundingBox())!;
      for (const id of ["song-open", "song-close", "song-caption"]) {
        const target = card.getByTestId(id);
        if ((await target.count()) === 0) continue;
        const box = (await target.boundingBox())!;
        expect(box.x, `${label} ${id} dentro (izq.)`).toBeGreaterThanOrEqual(fig.x - 0.5);
        expect(box.x + box.width, `${label} ${id} dentro (der.)`).toBeLessThanOrEqual(fig.x + fig.width + 0.5);
        expect(box.y + box.height, `${label} ${id} dentro (abajo)`).toBeLessThanOrEqual(fig.y + fig.height + 0.5);
        // Y su texto no está recortado por su propio contenedor.
        const clipped = await target.evaluate((el) => el.scrollWidth > el.clientWidth + 1);
        expect(clipped, `${label} ${id} sin recorte`).toBe(false);
      }
      return fig;
    };

    const before = await inside();
    await card.getByTestId("song-play").click();
    await expect(card).toHaveAttribute("data-state", "playing");
    await expect(card.getByTestId("song-close")).toBeVisible();
    await expect(card.getByTestId("song-close")).toHaveText("Cerrar reproductor");
    await settle(page);
    const after = await inside();
    expect(Math.abs(after.height - before.height), `${label}: la altura no salta`).toBeLessThanOrEqual(1);
    expect(Math.abs(after.width - before.width), `${label}: el ancho no cambia`).toBeLessThanOrEqual(1);
    await noHorizontalOverflow(page);
    await ivan.ctx.close();
  }
});

test("TikTok: la zona del reproductor sigue siendo 9:16 en una pantalla baja (375×600), centrada y sin salirse", async ({ browser }) => {
  const ivan = await newSession(browser, "ivan", { viewport: { width: 375, height: 600 } });
  const { page } = ivan;
  await trackExternal(page);
  await setLink(page, TIKTOK_URL);
  const card = page.getByTestId("song-preview");
  const stage = card.getByTestId("song-stage");

  const measure = async () => {
    const s = (await stage.boundingBox())!;
    const fig = (await card.boundingBox())!;
    const parent = await card.evaluate((el) => {
      const p = el.parentElement!;
      const r = p.getBoundingClientRect();
      const cs = getComputedStyle(p);
      return { left: r.left + parseFloat(cs.paddingLeft), right: r.right - parseFloat(cs.paddingRight) };
    });
    return { s, fig, parent };
  };
  for (const state of ["card", "playing"] as const) {
    if (state === "playing") {
      await card.getByTestId("song-play").click();
      await expect(card).toHaveAttribute("data-state", "playing");
      await settle(page);
    }
    const { s, fig, parent } = await measure();
    expect(Math.abs(s.width / s.height - 9 / 16), `${state}: sigue 9:16`).toBeLessThan(0.02);
    expect(s.height, `${state}: alto máximo (75 % de la pantalla)`).toBeLessThanOrEqual(600 * 0.75 + 1);
    expect(fig.width, `${state}: tarjeta angosta`).toBeLessThanOrEqual(17 * 16 + 1);
    expect(fig.x, `${state}: dentro de la pantalla`).toBeGreaterThanOrEqual(0);
    expect(fig.x + fig.width).toBeLessThanOrEqual(375);
    expect(Math.abs(fig.x - parent.left - (parent.right - (fig.x + fig.width))), `${state}: centrada`).toBeLessThanOrEqual(2);
  }
  await noHorizontalOverflow(page);
  await ivan.ctx.close();
});

test("TikTok: una publicación de fotos no se incrusta, queda como enlace", async ({ browser }) => {
  const ivan = await newSession(browser, "ivan");
  const { page } = ivan;
  const requests = await trackExternal(page);
  await setLink(page, `https://www.tiktok.com/@scout2015/photo/${TIKTOK_ID}`);
  await expect(page.getByTestId("song-preview")).toHaveCount(0);
  const card = page.getByTestId("link-card");
  await expect(card.getByTestId("link-host")).toHaveText("www.tiktok.com");
  await expect(card.getByTestId("link-detail")).toHaveText("TikTok · /@scout2015/…");
  await expect(card.getByTestId("link-open")).toHaveAttribute("rel", "noopener noreferrer nofollow");
  await expect(page.locator("iframe")).toHaveCount(0);
  expect(requests).toEqual([]);
  await ivan.ctx.close();
});

test("un enlace guardado que ya no es válido: la lectura lo dice, la lista no lo marca y el texto se puede editar", async ({ browser, page }) => {
  await resetData(page, "demo", { legacyLink: true });
  const ivan = await newSession(browser, "ivan");
  const p = ivan.page;

  // La lista no lo marca como enlace ni como canción.
  await p.goto("/noticas?ver=enviadas");
  const note = p.getByTestId("note-card").filter({ hasText: BASE_NOTE });
  await expect(note.getByTestId("link-mark")).toHaveCount(0);
  await expect(note).not.toHaveAttribute("aria-label", /con un/);

  // La lectura lo dice, sin tarjeta ni enlace.
  await note.click();
  await p.waitForURL(/\/notica\//);
  await expect(p.getByTestId("link-invalid")).toHaveText("Este enlace ya no es válido.");
  await expect(p.getByTestId("link-card")).toHaveCount(0);
  await expect(p.getByTestId("song-preview")).toHaveCount(0);
  await expect(p.locator("a[href*='youtube']")).toHaveCount(0);
  await expectNoSeriousViolations(p);

  // Editar solo el texto guarda sin pelear con el enlace, que no se toca.
  await p.getByTestId("edit-note").click();
  await expect(p.getByTestId("link-problem")).toHaveCount(0);
  await p.getByTestId("edit-content").fill("Texto corregido, con el enlace de antes");
  await p.getByTestId("save-edit").click();
  await expect(p.getByTestId("inline-editor")).toHaveCount(0);
  await expect(p.getByTestId("note-sheet")).toContainText("Texto corregido, con el enlace de antes");
  await expect(p.getByTestId("link-invalid")).toBeVisible();

  // Si la persona toca el enlace, ahí sí se valida; y quitarlo lo deja limpio.
  await p.getByTestId("edit-note").click();
  await p.getByTestId("edit-music").fill("https://usuario@www.youtube.com:9/watch?v=dQw4w9WgXcQ");
  await expect(p.getByTestId("link-problem")).toHaveText(LINK_PROBLEMS.forbiddenAddress);
  await p.getByTestId("save-edit").click();
  await expect(p.getByTestId("edit-error")).toHaveText(LINK_PROBLEMS.forbiddenAddress);
  await expect(p.getByTestId("inline-editor")).toBeVisible();
  await p.getByTestId("edit-music").fill("");
  await expect(p.getByTestId("link-problem")).toHaveCount(0);
  await p.getByTestId("save-edit").click();
  await expect(p.getByTestId("inline-editor")).toHaveCount(0);
  await expect(p.getByTestId("link-invalid")).toHaveCount(0);
  await ivan.ctx.close();
});
