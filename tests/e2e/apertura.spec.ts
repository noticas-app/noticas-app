import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type Request, type Route } from "@playwright/test";
import { newSession, noHorizontalOverflow, openClosedNote, resetData, signIn, writeNote } from "./helpers";

// El momento de abrir: lo recibido llega cerrado (sello, doblez o sobre), lo
// programado muestra cuánto falta y quien escribe elige el efecto de apertura.
// Que el contenido programado no salga de la base se prueba en `npm run test:db`.

test.beforeEach(async ({ page }) => {
  await resetData(page);
});

/** Trozos de las notas de ejemplo que Laura todavía no ha abierto. */
const UNREAD_SECRETS = [
  "Hoy estuve pensando en lo bonito", // cartica con sello
  "4uLU6hMCjMI75M1A2tKUQC", // su canción
  "Que te vaya muy bien", // del día, doblada
  "Respira. Todo va a salir", // sobre «Ábrelo cuando…»
  "Buenos días. Que hoy sea", // programada
];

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

async function hrefOf(page: Page, text: string) {
  return (await page.getByTestId("note-card").filter({ hasText: text }).getAttribute("href"))!;
}

async function newestSentId(page: Page, text: string) {
  await page.goto("/noticas?ver=enviadas");
  return (await hrefOf(page, text)).split("/notica/")[1];
}

/** Hora de Colombia dentro de `minutes` minutos, para los campos de fecha y hora. */
function bogotaIn(minutes: number) {
  const at = new Date(Math.ceil((Date.now() + minutes * 60_000) / 60_000) * 60_000);
  return {
    date: new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota" }).format(at),
    time: new Intl.DateTimeFormat("en-GB", { timeZone: "America/Bogota", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(at),
  };
}

/** Las server actions de Next: un POST con su identificador en la cabecera. */
const isAction = (r: Request) => r.method() === "POST" && Boolean(r.headers()["next-action"]);

/** Laura, ante la cartica sellada, llegando desde su lista. */
async function atSealedLetter(page: Page) {
  await signIn(page, "laura");
  await page.goto("/noticas?ver=recibidas");
  await page.getByTestId("note-card").filter({ hasText: "Una carta sellada para ti" }).click();
  await page.waitForURL(/\/notica\//);
  await expect(page.getByTestId("break-seal")).toBeVisible();
}

const effectPicker = (page: Page) => page.getByRole("group", { name: "Al abrirla" });

/** Errores de página y de consola (una hidratación distinta llega por aquí). */
function pageErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  return errors;
}

test("sin abrir, ninguna pantalla entrega el texto ni el enlace; el visto llega al abrir", async ({ browser }) => {
  const ivan = await newSession(browser, "ivan");
  const laura = await newSession(browser, "laura");
  const { page } = laura;
  const providers: string[] = [];
  page.on("request", (r) => {
    if (/spotify|scdn/.test(new URL(r.url()).hostname)) providers.push(r.url());
  });

  await page.goto("/noticas?ver=recibidas");
  const letter = await hrefOf(page, "Una carta sellada para ti");
  const id = letter.split("/notica/")[1];
  const folded = await hrefOf(page, "Una notica doblada para ti");
  const envelope = await hrefOf(page, "Cuando tengas un día difícil");

  // Cada respuesta debe ser la pantalla de verdad (control positivo): una de
  // error o una redirección tampoco traería secretos.
  for (const [path, expected] of [
    ["/inicio", "Una carta sellada para ti"],
    ["/noticas?ver=recibidas", "Una notica doblada para ti"],
    ["/noticas?ver=sobres", "Cuando tengas un día difícil"],
    ["/guardadas", "Cositas que quiero guardar"],
    ["/recuerdos", "Recuerdos"],
    ["/api/export", id],
    [letter, "break-seal"],
    [folded, "unfold-note"],
    [envelope, "open-envelope"],
    [`/recuerdos?desde=${id}`, "Desde una notica que aún no abres."],
    [`/escribir?responder=${id}`, "Respondiendo a una notica que aún no abres."],
  ]) {
    const response = await page.request.get(path);
    expect(response.status(), path).toBe(200);
    const body = await response.text();
    expect(body, `${path} es la pantalla esperada`).toContain(expected);
    for (const secret of UNREAD_SECRETS) expect(body, `${path} no lleva «${secret}»`).not.toContain(secret);
  }
  await page.goto(`/recuerdos?desde=${id}`);
  await expect(page.getByText("Desde una notica que aún no abres.")).toBeVisible();
  await page.goto(`/escribir?responder=${id}`);
  await expect(page.getByText("Respondiendo a una notica que aún no abres.")).toBeVisible();

  // Entrar a la notica sin tocar el sello no la marca como vista.
  await page.goto(letter);
  await expect(page.getByTestId("closed-note")).toHaveAttribute("data-ritual", "seal");
  await expect(page.getByTestId("note-sheet")).toHaveCount(0);
  await expect(page.getByTestId("react-me_encanta")).toHaveCount(0);
  await expect(page.getByTestId("favorite")).toHaveCount(0);
  await expect(page.getByTestId("opening-effect")).toHaveCount(0);
  await noHorizontalOverflow(page);
  await expectNoSeriousViolations(page);
  await ivan.page.goto(letter);
  await expect(ivan.page.getByTestId("read-receipt")).toHaveAttribute("data-state", "sent");
  // Quien la escribió nunca ve el ritual.
  await expect(ivan.page.getByTestId("closed-note")).toHaveCount(0);
  await expect(ivan.page.getByTestId("note-sheet")).toContainText("Hoy estuve pensando");
  await expect(ivan.page.getByTestId("opening-effect")).toHaveCount(0);
  expect(providers, "nada se pide a Spotify con la carta cerrada").toEqual([]);

  // Con teclado: un Enter rompe el sello y el foco queda en la notica.
  await page.getByTestId("break-seal").focus();
  await expect(page.getByTestId("break-seal")).toHaveAccessibleName("Romper el sello y abrir la carta de Iván");
  await expect(async () => {
    if (await page.getByTestId("break-seal").isVisible()) await page.keyboard.press("Enter");
    await expect(page.getByTestId("note-sheet")).toBeVisible({ timeout: 3000 });
  }).toPass({ timeout: 15_000 });
  await expect(page.getByTestId("reader-paper")).toBeFocused();
  await expect(page.getByTestId("note-sheet")).toContainText("Hoy estuve pensando");
  // La cartica de ejemplo lleva pétalos: suenan una vez y se retiran solos.
  await expect(page.getByTestId("opening-effect")).toHaveAttribute("data-effect", "petalos");
  await expect(page.getByTestId("opening-effect")).toHaveCount(0, { timeout: 6000 });
  await expect(page.getByTestId("react-me_encanta")).toBeVisible();
  await expectNoSeriousViolations(page);

  await expect(async () => {
    await ivan.page.goto(letter);
    await expect(ivan.page.getByTestId("read-receipt")).toHaveAttribute("data-state", "seen", { timeout: 1000 });
  }).toPass({ timeout: 10_000 });

  // Desde ahí se ve como siempre: abierta, sin ritual y sin efecto.
  await page.reload();
  await expect(page.getByTestId("note-sheet")).toContainText("Hoy estuve pensando");
  await expect(page.getByTestId("closed-note")).toHaveCount(0);
  await expect(page.getByTestId("opening-effect")).toHaveCount(0);
  await page.goto("/noticas?ver=recibidas");
  await expect(page.getByTestId("note-card").filter({ hasText: "Hoy estuve pensando" })).toBeVisible();
  await ivan.ctx.close();
  await laura.ctx.close();
});

test("la doblada y el sobre se abren con un solo toque, y abrir no interrumpe otros toques", async ({ page }) => {
  await signIn(page, "laura");
  await page.goto("/noticas?ver=recibidas");

  await page.getByTestId("note-card").filter({ hasText: "Una notica doblada para ti" }).click();
  await page.waitForURL(/\/notica\//);
  await expect(page.getByTestId("closed-note")).toHaveAttribute("data-ritual", "fold");
  await expect(page.getByTestId("unfold-note")).toHaveAccessibleName("Desdoblar la notica de Iván");
  await openClosedNote(page);
  await expect(page.getByTestId("note-sheet")).toContainText("Que te vaya muy bien");
  await expect(page.getByTestId("opening-effect")).toHaveAttribute("data-effect", "confeti");
  // El efecto no atrapa los toques: la reacción responde mientras cae.
  await page.getByTestId("react-me_encanta").click({ timeout: 1500 });
  await expect(page.getByTestId("react-me_encanta")).toHaveAttribute("aria-pressed", "true");

  await page.goto("/noticas?ver=recibidas");
  const card = page.getByTestId("note-card").filter({ hasText: "Cuando tengas un día difícil" });
  await expect(card).toHaveAttribute("aria-label", /sin abrir/);
  await card.click();
  await page.waitForURL(/\/notica\//);
  await expect(page.getByTestId("closed-note")).toHaveAttribute("data-ritual", "envelope");
  await expect(page.getByTestId("open-when-envelope")).toContainText("Cuando tengas un día difícil");
  await openClosedNote(page);
  await expect(page.getByTestId("note-sheet")).toContainText("Respira. Todo va a salir bien");
  await expect(page.getByTestId("closed-note")).toHaveCount(0);
});

test("efecto de apertura: se prueba al elegirlo, se guarda, se ve una sola vez y no cambia después de entregada", async ({ browser }) => {
  const ivan = await newSession(browser, "ivan");
  await ivan.page.goto("/escribir");
  const none = effectPicker(ivan.page).getByRole("button", { name: "Sin efecto" });
  await expect(none).toHaveAttribute("aria-pressed", "true");
  await ivan.page.getByTestId("note-content").fill("Con confeti para ti");
  await effectPicker(ivan.page).getByRole("button", { name: "Confeti" }).click();
  await expect(ivan.page.getByTestId("opening-effect")).toHaveAttribute("data-effect", "confeti");
  await expect(ivan.page.getByTestId("opening-effect")).toHaveCount(0, { timeout: 6000 });
  await noHorizontalOverflow(ivan.page);
  await expectNoSeriousViolations(ivan.page);
  await ivan.page.getByTestId("send-note").click();
  await ivan.page.waitForURL("**/inicio");
  const id = await newestSentId(ivan.page, "Con confeti para ti");

  // Entregada: se puede corregir el texto, no el efecto.
  await ivan.page.goto(`/notica/${id}`);
  await ivan.page.getByTestId("edit-note").click();
  await expect(ivan.page.getByTestId("inline-editor")).toBeVisible();
  await expect(effectPicker(ivan.page)).toHaveCount(0);

  const laura = await newSession(browser, "laura");
  await laura.page.goto(`/notica/${id}`);
  await openClosedNote(laura.page);
  await expect(laura.page.getByTestId("opening-effect")).toHaveAttribute("data-effect", "confeti");
  await expect(laura.page.getByTestId("opening-effect")).toHaveCount(0, { timeout: 6000 });
  await laura.page.reload();
  await expect(laura.page.getByTestId("note-sheet")).toContainText("Con confeti para ti");
  await expect(laura.page.getByTestId("opening-effect")).toHaveCount(0);

  // En una programada el efecto se conserva al volver a editarla.
  await ivan.page.goto("/escribir");
  await ivan.page.getByTestId("note-content").fill("Escarcha para después");
  await effectPicker(ivan.page).getByRole("button", { name: "Escarcha" }).click();
  await ivan.page.getByRole("button", { name: "Elegir fecha" }).click();
  const later = bogotaIn(36 * 60);
  await ivan.page.getByTestId("schedule-date").fill(later.date);
  await ivan.page.getByTestId("schedule-time").fill(later.time);
  await ivan.page.getByTestId("send-note").click();
  await ivan.page.waitForURL("**/inicio");
  await ivan.page.goto(`/escribir?editar=${await newestSentId(ivan.page, "Escarcha para después")}`);
  await expect(effectPicker(ivan.page).getByRole("button", { name: "Escarcha" })).toHaveAttribute("aria-pressed", "true");
  await ivan.ctx.close();
  await laura.ctx.close();
});

test("con menos movimiento no hay partículas, pero la notica llega cerrada y se abre igual", async ({ browser }) => {
  const laura = await newSession(browser, "laura", { reducedMotion: "reduce" });
  const errors = pageErrors(laura.page);
  await laura.page.goto("/noticas?ver=recibidas");
  await laura.page.getByTestId("note-card").filter({ hasText: "Una carta sellada para ti" }).click();
  await laura.page.waitForURL(/\/notica\//);
  await expect(laura.page.getByTestId("closed-note")).toBeVisible();
  await openClosedNote(laura.page);
  await expect(laura.page.getByTestId("opening-effect")).toHaveCount(0);
  await expect(laura.page.getByTestId("reader-paper")).toBeFocused();

  // En el editor se elige igual, sin muestra.
  await laura.page.goto("/escribir");
  await effectPicker(laura.page).getByRole("button", { name: "Pétalos" }).click();
  await expect(effectPicker(laura.page).getByRole("button", { name: "Pétalos" })).toHaveAttribute("aria-pressed", "true");
  await expect(laura.page.getByTestId("opening-effect")).toHaveCount(0);
  await expect(laura.page.getByText("Con menos movimiento aquí no se muestra la muestra.")).toBeVisible();
  expect(errors, "sin errores de hidratación ni de consola").toEqual([]);
  await laura.ctx.close();
});

test("si abrir falla, vuelve a quedar cerrada y el segundo intento funciona", async ({ page }) => {
  await atSealedLetter(page);
  await page.route("**/notica/*", (route) => (isAction(route.request()) ? route.abort() : route.continue()));
  await page.getByTestId("break-seal").click();
  await expect(page.getByText("No pudimos abrirla. Revisa tu conexión e inténtalo nuevamente.")).toBeVisible();
  await expect(page.getByTestId("break-seal")).not.toHaveAttribute("aria-disabled", "true");
  await expect(page.getByTestId("note-sheet")).toHaveCount(0);

  await page.unroute("**/notica/*");
  await openClosedNote(page);
  await expect(page.getByTestId("note-sheet")).toContainText("Hoy estuve pensando");
});

test("si abrir se cuelga, vence el plazo, se reintenta y la respuesta tardía no rompe nada", async ({ page }) => {
  const errors = pageErrors(page);
  await page.clock.install();
  await atSealedLetter(page);
  // La primera petición se queda en el aire; las demás pasan.
  const held: Route[] = [];
  await page.route("**/notica/*", (route) => {
    if (!isAction(route.request()) || held.length) return route.continue();
    held.push(route);
  });
  await page.getByTestId("break-seal").click();
  await expect.poll(() => held.length).toBe(1);
  await expect(page.getByText("Abriendo…")).toBeVisible();

  await page.clock.fastForward(12_000);
  await expect(page.getByText(/Está tardando demasiado/)).toBeVisible();
  await expect(page.getByTestId("break-seal")).not.toHaveAttribute("aria-disabled", "true");
  await page.getByTestId("break-seal").click();
  await expect(page.getByTestId("note-sheet")).toContainText("Hoy estuve pensando", { timeout: 8000 });

  const late = page.waitForResponse((r) => isAction(r.request()));
  await held[0].continue();
  await late;
  await page.waitForTimeout(1000);
  await expect(page.getByTestId("note-sheet")).toContainText("Hoy estuve pensando");
  await expect(page.getByTestId("closed-note")).toHaveCount(0);
  // La pantalla sigue respondiendo: nada quedó en cola detrás de la petición vieja.
  await page.getByTestId("react-me_encanta").click();
  await expect(page.getByTestId("react-me_encanta")).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(page.getByTestId("react-me_encanta")).toHaveAttribute("aria-pressed", "true");
  expect(errors).toEqual([]);
});

test("si la notica se abrió pero la respuesta se perdió, al vencer el plazo aparece abierta", async ({ page }) => {
  await page.clock.install();
  await atSealedLetter(page);
  let reached = false;
  await page.route("**/notica/*", async (route) => {
    if (!isAction(route.request())) return route.continue();
    await route.fetch(); // llega al servidor, pero la respuesta nunca vuelve
    reached = true;
  });
  await page.getByTestId("break-seal").click();
  await expect.poll(() => reached).toBe(true);
  await page.clock.fastForward(12_000);
  await expect(page.getByTestId("note-sheet")).toContainText("Hoy estuve pensando");
  await expect(page.getByTestId("closed-note")).toHaveCount(0);
});

test("con el reloj del teléfono mal puesto, la cuenta regresiva sigue la hora del servidor", async ({ browser }) => {
  for (const hours of [10, -3]) {
    const laura = await newSession(browser, "laura");
    await laura.page.clock.install({ time: Date.now() + hours * 3600_000 });
    await laura.page.goto("/inicio");
    const countdown = laura.page.getByTestId("sealed-note").getByTestId("countdown");
    await expect(countdown, `${hours} h`).toHaveText(/^Faltan (8 h 5\d min|9 h)$/);
    await laura.page.clock.runFor(2500);
    await expect(countdown, `${hours} h`).toHaveText(/^Faltan (8 h 5\d min|9 h)$/);
    await expect(laura.page.getByText("Una pequeña sorpresa ya se puede abrir.")).toHaveCount(0);
    await laura.ctx.close();
  }
});

test("una sorpresa programada no se abre: un diálogo explica quién, cuándo y cuánto falta", async ({ page }) => {
  const errors = pageErrors(page);
  await signIn(page, "laura");
  await page.goto("/inicio");

  const sealed = page.getByTestId("sealed-note").first();
  await expect(sealed.getByTestId("countdown")).toHaveText(/^Faltan? [89] h/);
  const opener = page.getByTestId("sealed-open").first();
  await expect(opener).toHaveAccessibleName(/^Sorpresa de Iván\. Se abre .+\. Ver cuánto falta$/);
  const dialog = page.getByTestId("locked-dialog");
  await expect(async () => {
    await opener.click();
    await expect(dialog).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 15_000 });

  await expect(page).toHaveURL(/\/inicio$/);
  await expect(dialog).toContainText("Todavía no se puede abrir");
  await expect(dialog).toContainText("Iván la dejó programada");
  await expect(dialog).toContainText(/Se abre el .+, \d{1,2}:\d{2}.+\(hora de Colombia\)/);
  await expect(dialog.getByTestId("countdown")).toHaveText(/^Faltan? [89] h/);
  await expect(page.getByText("Buenos días. Que hoy sea")).toHaveCount(0);
  await expect(page.getByTestId("locked-close")).toBeFocused();
  await noHorizontalOverflow(page);
  await expectNoSeriousViolations(page);

  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(dialog).toBeVisible();
  await page.getByTestId("locked-close").click();
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
  expect(errors, "sin errores de hidratación ni de consola").toEqual([]);
});

test("al llegar la hora aparece sola, aunque al principio no haya conexión, y el foco no se pierde", async ({ browser }) => {
  test.setTimeout(240_000);
  const ivan = await newSession(browser, "ivan");
  const laura = await newSession(browser, "laura");
  await laura.page.clock.install();
  // Sin el sondeo de la vista previa, nada más que la cuenta regresiva avisa.
  await laura.page.route("**/api/preview/version", (route) => route.abort());
  // Laura carga la app cuando la única sorpresa es la de dentro de 9 horas: esa
  // es la que vigila el temporizador general (LiveUpdates).
  await laura.page.goto("/noticas");
  await writeNote(ivan.page, "Ya llegó la hora", { schedule: bogotaIn(1) });
  const id = await newestSentId(ivan.page, "Ya llegó la hora");
  // Navega dentro de la app, así el temporizador general no se vuelve a calcular.
  await laura.page.getByRole("link", { name: "Inicio" }).filter({ visible: true }).first().click();
  await laura.page.waitForURL("**/inicio");
  await expect(laura.page.getByTestId("sealed-note")).toHaveCount(2);

  await laura.page.route("**/api/space", (route) => route.abort());
  await laura.page.getByTestId("sealed-open").first().click();
  const dialog = laura.page.getByTestId("locked-dialog");
  await expect(dialog.getByTestId("countdown")).toHaveText("Ya casi se abre", { timeout: 150_000 });
  // Se acaban los intentos seguidos sin conexión: la sorpresa sigue ahí.
  await laura.page.clock.runFor(60_000);
  await expect(laura.page.getByTestId("sealed-note")).toHaveCount(2);
  await expect(dialog).toBeVisible();

  // Vuelve la conexión: el reintento lento la trae.
  await laura.page.unroute("**/api/space");
  await laura.page.clock.runFor(31_000);
  await expect(laura.page.getByTestId("sealed-note")).toHaveCount(1);
  await expect(dialog).toHaveCount(0);
  const card = laura.page.locator(`a[data-testid="note-card"][href="/notica/${id}"]`).first();
  await expect(card).toBeFocused();
  await expect(laura.page.getByText("Ya llegó la hora")).toHaveCount(0);
  await expect(card.getByTestId("closed-face")).toBeVisible();
  await card.click();
  await laura.page.waitForURL(new RegExp(`/notica/${id}$`));
  await openClosedNote(laura.page);
  await expect(laura.page.getByTestId("note-sheet")).toContainText("Ya llegó la hora");
  await ivan.ctx.close();
  await laura.ctx.close();
});
