import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { newSession, noHorizontalOverflow, openSealedLetter, resetData } from "./helpers";

// Reactions, short comment, heard signal and pending items of «Nuestra
// playlist». In the demo data Laura dedicated a YouTube song and Iván a Spotify
// one (neither counts as pending), and Iván's sealed note carries a song.

const PROVIDER_HOST = /(^|\.)(youtube\.com|youtube-nocookie\.com|youtu\.be|ytimg\.com|googlevideo\.com|spotify\.com|scdn\.co|spotifycdn\.com)$/;
const NEW_SONG = "https://youtu.be/aqz-KE-bpKQ";

test.use({ serviceWorkers: "block" });

test.beforeEach(async ({ page }) => {
  await resetData(page);
});

/** Players are faked: the tests never reach the network. */
const fakePlayers = (page: Page) =>
  page.route((url) => PROVIDER_HOST.test(url.hostname), (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>reproductor</title>" }));

async function session(browser: Parameters<typeof newSession>[0], who: "ivan" | "laura", opts: Parameters<typeof newSession>[2] = {}) {
  const s = await newSession(browser, who, { serviceWorkers: "block", ...opts });
  await fakePlayers(s.page);
  return s;
}

const entry = (page: Page, provider: "youtube" | "spotify") => page.locator(`[data-testid="playlist-entry"][data-source="dedication"][data-provider="${provider}"]`);
const badge = (page: Page) => page.getByTestId("corners-open").getByTestId("pending-badge");

/** A tap before hydration is lost: retry until its effect shows. */
async function tap(button: ReturnType<Page["getByTestId"]>, done: () => Promise<void>) {
  await expect(async () => {
    if (await button.isVisible()) await button.click({ timeout: 1000 });
    await done();
  }).toPass({ timeout: 15_000 });
}

async function play(card: ReturnType<Page["getByTestId"]>) {
  const preview = card.getByTestId("song-preview");
  await tap(card.getByTestId("song-play"), () => expect(preview).toHaveAttribute("data-state", "playing", { timeout: 3000 }));
}

async function dedicate(page: Page, message: string) {
  await page.goto("/playlist");
  await tap(page.getByTestId("dedicate-open"), () => expect(page.getByTestId("dedicate-form")).toBeVisible({ timeout: 3000 }));
  await page.getByTestId("dedicate-link").fill(NEW_SONG);
  await page.getByTestId("dedicate-message").fill(message);
  await page.getByTestId("dedicate-send").click();
  await expect(page.getByTestId("dedicate-form")).toHaveCount(0);
}

async function expectNoSeriousViolations(page: Page) {
  await page.evaluate(async () => {
    const finite = document.getAnimations().filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime ?? 0));
    await Promise.allSettled(finite.map((a) => a.finished));
  });
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  expect(results.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id} (${v.nodes.length})`)).toEqual([]);
}

test("una canción nueva queda pendiente y se limpia al visitar la playlist", async ({ browser }) => {
  const ivan = await session(browser, "ivan");
  const laura = await session(browser, "laura");
  // Existing content does not count.
  await expect(ivan.page.getByTestId("greeting")).toBeVisible();
  await expect(ivan.page.getByTestId("pending-songs")).toHaveCount(0);

  await dedicate(laura.page, "Recién dedicada");
  await ivan.page.goto("/inicio");
  await expect(ivan.page.getByTestId("pending-songs")).toHaveText("1 canción nueva para ti");
  await expect(badge(ivan.page)).toContainText("1 compromiso pendiente, 1 novedad en la playlist");

  await ivan.page.getByTestId("pending-songs").click();
  await ivan.page.waitForURL("**/playlist");
  await expect(badge(ivan.page)).not.toContainText("playlist");
  await expect(badge(ivan.page)).toContainText("1 compromiso pendiente");
  await ivan.page.getByTestId("bottom-nav").getByRole("link", { name: "Inicio" }).click();
  await ivan.page.waitForURL("**/inicio");
  await expect(ivan.page.getByTestId("greeting")).toBeVisible();
  await expect(ivan.page.getByTestId("pending-songs")).toHaveCount(0);
  await ivan.ctx.close();
  await laura.ctx.close();
});

test("escuchar, reaccionar y comentar le llega a quien dedicó, y se puede cambiar o quitar", async ({ browser }) => {
  const laura = await session(browser, "laura");
  const ivan = await session(browser, "ivan");
  await ivan.page.goto("/playlist");
  const theirs = entry(ivan.page, "youtube");

  await play(theirs);
  // The player stays open while reacting and commenting.
  await tap(theirs.getByTestId("song-react-me_encanta"), () => expect(theirs.getByTestId("song-react-me_encanta")).toHaveAttribute("aria-pressed", "true", { timeout: 3000 }));
  await theirs.getByTestId("song-comment-open").click();
  await expect(theirs.getByTestId("song-comment-input")).toBeFocused();
  await theirs.getByTestId("song-comment-input").fill("Me la sé de memoria");
  await theirs.getByTestId("song-comment-save").click();
  await expect(theirs.getByTestId("song-comment-form")).toHaveCount(0);
  await expect(theirs.getByTestId("song-my-response")).toHaveText("Tú: Me la sé de memoria");
  await expect(theirs.getByTestId("song-preview")).toHaveAttribute("data-state", "playing");
  // The partner's song never shows the heard signal.
  await expect(theirs.getByTestId("song-heard")).toHaveCount(0);

  await laura.page.goto("/inicio");
  await expect(laura.page.getByTestId("pending-replies")).toHaveText("1 respuesta nueva a tus canciones");
  await laura.page.getByTestId("pending-replies").click();
  await laura.page.waitForURL("**/playlist");
  const mine = entry(laura.page, "youtube");
  await expect(mine.getByTestId("song-heard")).toHaveText("Iván ya la escuchó");
  await expect(mine.getByTestId("song-partner-response")).toContainText("Iván:");
  await expect(mine.getByTestId("song-partner-response")).toContainText("Me encanta");
  await expect(mine.getByTestId("song-partner-response")).toContainText("Me la sé de memoria");
  await expect(entry(laura.page, "spotify").getByTestId("song-heard")).toHaveCount(0);
  await expect(badge(laura.page)).toHaveCount(0);

  // The person who dedicated it can respond too.
  await tap(mine.getByTestId("song-react-me_diablito"), () => expect(mine.getByTestId("song-react-me_diablito")).toHaveAttribute("aria-pressed", "true", { timeout: 3000 }));

  // Change and remove.
  await theirs.getByTestId("song-react-me_encanta").click();
  await expect(theirs.getByTestId("song-react-me_encanta")).toHaveAttribute("aria-pressed", "false");
  await theirs.getByTestId("song-comment-open").click();
  await expect(theirs.getByTestId("song-comment-input")).toHaveValue("Me la sé de memoria");
  await theirs.getByTestId("song-comment-input").fill("😀".repeat(150));
  await expect(theirs.getByText("140/140")).toBeVisible();
  await theirs.getByTestId("song-comment-input").press("Escape");
  await expect(theirs.getByTestId("song-comment-form")).toHaveCount(0);
  await expect(theirs.getByTestId("song-comment-open")).toBeFocused();
  await theirs.getByTestId("song-comment-open").click();
  await theirs.getByTestId("song-comment-remove").click();
  await expect(theirs.getByTestId("song-my-response")).toHaveCount(0);
  await ivan.page.reload();
  await expect(theirs.getByTestId("song-react-me_encanta")).toHaveAttribute("aria-pressed", "false");
  await expect(theirs.getByTestId("song-my-response")).toHaveCount(0);

  await laura.page.reload();
  await expect(mine.getByTestId("song-partner-response")).toHaveCount(0);
  await expect(mine.getByTestId("song-heard")).toBeVisible();
  await laura.ctx.close();
  await ivan.ctx.close();
});

test("una reacción anterior se sigue viendo, el comentario no la toca y una nueva la reemplaza", async ({ browser, page: reset }) => {
  await resetData(reset, "demo", { retiredSongReaction: true });
  const ivan = await session(browser, "ivan");
  const laura = await session(browser, "laura");
  await ivan.page.goto("/playlist");
  const theirs = entry(ivan.page, "youtube");
  const previous = theirs.getByTestId("song-previous-reaction");
  const buttons = theirs.getByRole("group", { name: "Reaccionar a la canción" }).getByRole("button");
  await expect(previous).toHaveText("Tu reacción: 😘 Beso");
  await expect(buttons).toHaveText([/Me encanta$/, /Me gusta$/, /Me divierte$/, /Me entristece$/, /Me enoja$/, /Me 😈$/]);
  await expect(buttons.and(ivan.page.locator("[aria-pressed=true]"))).toHaveCount(0);

  // Saving only the comment leaves the stored reaction as it was.
  await tap(theirs.getByTestId("song-comment-open"), () => expect(theirs.getByTestId("song-comment-form")).toBeVisible({ timeout: 3000 }));
  await theirs.getByTestId("song-comment-input").fill("La sigo repitiendo");
  await theirs.getByTestId("song-comment-save").click();
  await expect(theirs.getByTestId("song-comment-form")).toHaveCount(0);
  await ivan.page.reload();
  await expect(previous).toHaveText("Tu reacción: 😘 Beso");
  await expect(theirs.getByTestId("song-my-response")).toHaveText("Tú: La sigo repitiendo");

  await laura.page.goto("/inicio");
  await laura.page.getByTestId("pending-replies").click();
  await laura.page.waitForURL("**/playlist");
  const mine = entry(laura.page, "youtube");
  await expect(mine.getByTestId("song-partner-response")).toContainText("Beso");
  await expect(mine.getByTestId("song-partner-response")).toContainText("La sigo repitiendo");
  await expect(badge(laura.page)).toHaveCount(0);

  const devil = theirs.getByTestId("song-react-me_diablito");
  await tap(devil, () => expect(devil).toHaveAttribute("aria-pressed", "true", { timeout: 3000 }));
  await expect(previous).toHaveCount(0);
  await ivan.page.reload();
  await expect(devil).toHaveAttribute("aria-pressed", "true");
  await expect(previous).toHaveCount(0);
  await expect(theirs.getByTestId("song-my-response")).toHaveText("Tú: La sigo repitiendo");

  // The new reaction is pending for the partner, like an old one was.
  await laura.page.goto("/inicio");
  await expect(laura.page.getByTestId("pending-replies")).toHaveText("1 respuesta nueva a tus canciones");
  await laura.page.goto("/playlist");
  await expect(mine.getByTestId("song-partner-response")).toContainText("Me 😈");
  await expect(mine.getByTestId("song-partner-response")).not.toContainText("Beso");

  // Three columns; with double-size text, two, with no clipped button and no word split in two.
  const columns = async () => new Set(await Promise.all((await buttons.all()).map(async (b) => Math.round((await b.boundingBox())!.x)))).size;
  // Reload: the partner's visit can be refreshing this page right now.
  await ivan.page.reload();
  await expect(buttons).toHaveCount(6);
  expect(await columns()).toBe(3);
  await ivan.page.addStyleTag({ content: "html { font-size: 200% !important; }" });
  await noHorizontalOverflow(ivan.page);
  await expect.poll(columns).toBe(2);
  const fits = async () => {
    await noHorizontalOverflow(ivan.page);
    for (const button of await buttons.all()) {
      expect(await button.evaluate((el) => el.scrollWidth - el.clientWidth), "botón recortado").toBeLessThanOrEqual(0);
      const split = await button.locator("span").last().evaluate((label) => {
        const text = label.firstChild as Text;
        return [...text.data.matchAll(/\S+/g)].filter((word) => {
          const range = document.createRange();
          range.setStart(text, word.index);
          range.setEnd(text, word.index + word[0].length);
          return range.getClientRects().length > 1;
        }).map((word) => word[0]);
      });
      expect(split, "palabra partida").toEqual([]);
    }
  };
  await fits();
  // Narrower phone, same large text: one column rather than a split word.
  await ivan.page.setViewportSize({ width: 360, height: 800 });
  await expect.poll(columns).toBe(1);
  await fits();
  await ivan.ctx.close();
  await laura.ctx.close();
});

test("tocar reproducir dentro de la notica cuenta como escuchada", async ({ browser }) => {
  const ivan = await session(browser, "ivan");
  const laura = await session(browser, "laura");
  const fromNote = ivan.page.locator('[data-testid="playlist-entry"][data-source="note"]');
  await ivan.page.goto("/playlist");
  await expect(fromNote).toHaveCount(1);
  await expect(fromNote.getByTestId("song-heard")).toHaveCount(0);

  // Before opening it, Laura neither sees it in her playlist nor counts it as a new song.
  await laura.page.goto("/playlist");
  await expect(laura.page.locator('[data-source="note"]')).toHaveCount(0);
  await openSealedLetter(laura.page);
  await play(laura.page.getByTestId("note-sheet"));

  await expect(async () => {
    await ivan.page.reload();
    await expect(fromNote.getByTestId("song-heard")).toHaveText("Laura ya la escuchó", { timeout: 2000 });
  }).toPass({ timeout: 15_000 });
  await ivan.ctx.close();
  await laura.ctx.close();
});

test("en pausa se lee lo que se dijo, sin botones para responder", async ({ browser }) => {
  const laura = await session(browser, "laura");
  const ivan = await session(browser, "ivan");
  await ivan.page.goto("/playlist");
  const theirs = entry(ivan.page, "youtube");
  await tap(theirs.getByTestId("song-react-me_divierte"), () => expect(theirs.getByTestId("song-react-me_divierte")).toHaveAttribute("aria-pressed", "true", { timeout: 3000 }));

  await laura.page.goto("/perfil");
  await laura.page.getByTestId("pause-space").click();
  await laura.page.getByTestId("confirm-space").click();
  await expect(laura.page.getByTestId("resume-space")).toBeVisible();

  await laura.page.goto("/playlist");
  await expect(entry(laura.page, "youtube").getByTestId("song-partner-response")).toContainText("Me divierte");
  // My own reaction stays visible, read-only, without its button.
  await ivan.page.goto("/playlist");
  await expect(theirs.getByTestId("song-my-response")).toContainText(/Tú: .*Me divierte/);
  for (const { page } of [laura, ivan]) {
    await page.goto("/playlist");
    await expect(page.getByTestId("playlist-paused")).toBeVisible();
    await expect(page.getByTestId("song-react-me_divierte")).toHaveCount(0);
    await expect(page.getByTestId("song-comment-open")).toHaveCount(0);
  }
  await laura.ctx.close();
  await ivan.ctx.close();
});

test("si las respuestas no cargan, visitar la playlist no las da por vistas", async ({ browser }) => {
  const laura = await session(browser, "laura");
  const ivan = await session(browser, "ivan");
  await ivan.page.goto("/playlist");
  const theirs = entry(ivan.page, "youtube");
  await tap(theirs.getByTestId("song-react-me_diablito"), () => expect(theirs.getByTestId("song-react-me_diablito")).toHaveAttribute("aria-pressed", "true", { timeout: 3000 }));

  const { ctx, page } = laura;
  await ctx.addCookies([{ name: "noticas_preview_responses_fail", value: "1", url: new URL(page.url()).origin }]);
  await page.goto("/playlist");
  await expect(entry(page, "youtube")).toBeVisible();
  await expect(page.getByTestId("song-response")).toHaveCount(0);
  // Hydrated and quiet: a visit would have been recorded by now.
  await tap(page.getByTestId("dedicate-open"), () => expect(page.getByTestId("dedicate-form")).toBeVisible({ timeout: 3000 }));
  await page.waitForLoadState("networkidle");
  await page.goto("/inicio");
  await expect(page.getByTestId("pending-replies")).toHaveText("1 respuesta nueva a tus canciones");

  // Once they load, the same visit clears it.
  await ctx.clearCookies({ name: "noticas_preview_responses_fail" });
  await page.goto("/playlist");
  await expect(entry(page, "youtube").getByTestId("song-partner-response")).toContainText("Me 😈");
  await expect(badge(page)).toHaveCount(0);
  await page.goto("/inicio");
  await expect(page.getByTestId("greeting")).toBeVisible();
  await expect(page.getByTestId("pending-replies")).toHaveCount(0);
  await laura.ctx.close();
  await ivan.ctx.close();
});

test("en un iPhone no se desborda, es accesible y la barra de abajo no tapa nada", async ({ browser }) => {
  const laura = await session(browser, "laura", { viewport: { width: 375, height: 667 } });
  const ivan = await session(browser, "ivan", { viewport: { width: 375, height: 667 } });
  await ivan.page.goto("/playlist");
  const theirs = entry(ivan.page, "youtube");
  await play(theirs);
  await tap(theirs.getByTestId("song-react-me_gusta"), () => expect(theirs.getByTestId("song-react-me_gusta")).toHaveAttribute("aria-pressed", "true", { timeout: 3000 }));

  const { page } = laura;
  await page.goto("/playlist");
  const mine = entry(page, "youtube");
  await expect(mine.getByTestId("song-heard")).toBeVisible();
  await expect(mine.getByTestId("song-partner-response")).toBeVisible();
  await noHorizontalOverflow(page);
  await expectNoSeriousViolations(page);

  // Touch targets are at least 44 px.
  for (const id of ["song-react-me_encanta", "song-comment-open"]) {
    const box = await mine.getByTestId(id).boundingBox();
    expect(box!.height, id).toBeGreaterThanOrEqual(44);
  }
  await mine.getByTestId("song-comment-open").click();
  await mine.getByTestId("song-comment-input").fill("Gracias por escucharla");
  await noHorizontalOverflow(page);
  await expectNoSeriousViolations(page);
  await mine.getByRole("button", { name: "Cancelar" }).click();

  // Scrolled to the bottom, the last block stays above the tab bar.
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const last = await page.getByTestId("song-response").last().boundingBox();
  const nav = await page.getByTestId("bottom-nav").boundingBox();
  expect(last!.y + last!.height).toBeLessThanOrEqual(nav!.y);

  // No overflow at 320 px either.
  await page.setViewportSize({ width: 320, height: 568 });
  await noHorizontalOverflow(page);
  await laura.ctx.close();
  await ivan.ctx.close();
});
