import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { noHorizontalOverflow, openClosedNote, resetData, signIn, writeNote } from "./helpers";

// La vista previa imita las reglas de la base; la autorización real
// (invitaciones, aislamiento entre espacios) se prueba en `npm run test:db`.

test.beforeEach(async ({ page }) => {
  await resetData(page);
});

async function freshPage(browser: Browser) {
  const ctx = await browser.newContext({ locale: "es-CO", timezoneId: "America/Bogota", viewport: { width: 390, height: 844 } });
  return ctx.newPage();
}

/** Desde /empezar: crea un espacio y devuelve su enlace y su código. */
async function createSpace(page: Page) {
  await page.getByTestId("create-space").click();
  const code = (await page.getByTestId("invite-code").innerText()).trim();
  const link = (await page.getByTestId("invite-link").innerText()).trim();
  return { code, link };
}

async function switchTo(page: Page, name: string) {
  await page.getByTestId("space-current").click();
  await page.getByTestId("space-option").filter({ hasText: name }).click();
  await page.waitForURL("**/inicio");
  await expect(page.getByTestId("space-current")).toContainText(name);
}

/** Laura queda en dos espacios: el de ejemplo con Iván y uno nuevo con Sam (el activo). */
async function lauraWithTwoSpaces(browser: Browser) {
  const laura = await freshPage(browser);
  await signIn(laura, "laura");
  await laura.getByTestId("space-current").click();
  await laura.getByTestId("add-space").click();
  await laura.waitForURL("**/empezar");
  const { code } = await createSpace(laura);
  await laura.getByTestId("go-to-space").click();
  await laura.waitForURL("**/inicio");

  const sam = await freshPage(browser);
  await signIn(sam, "extrano");
  await sam.getByTestId("code-input").fill(code.toLowerCase());
  await sam.getByTestId("use-code").click();
  await sam.waitForURL("**/unirme");
  await expect(sam.getByTestId("join-title")).toContainText("Laura te invita");
  await sam.getByTestId("accept-invite").click();
  await sam.waitForURL("**/inicio");
  await laura.goto("/inicio");
  return { laura, sam };
}

async function expectNoSeriousViolations(page: Page) {
  await page.waitForTimeout(400);
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  const serious = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(serious.map((v) => `${page.url()}: ${v.id} (${v.nodes.length})`)).toEqual([]);
}

test("una cuenta nueva crea su espacio y comparte la invitación", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await signIn(page, "extrano");
  await expectNoSeriousViolations(page);
  const { code, link } = await createSpace(page);

  expect(code).toMatch(/^[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);
  expect(link).toContain(`/invitacion/${code.replaceAll("-", "")}`);
  const href = await page.getByTestId("invite-whatsapp").getAttribute("href");
  expect(href).toMatch(/^https:\/\/wa\.me\/\?text=/);
  expect(decodeURIComponent(href!)).toContain(link);
  await noHorizontalOverflow(page);
  await expectNoSeriousViolations(page);

  // Un espacio de una sola persona no rompe ninguna pantalla ni muestra datos ajenos.
  await page.getByTestId("go-to-space").click();
  await page.waitForURL("**/inicio");
  await expect(page.getByTestId("no-partner")).toBeVisible();
  await expect(page.getByTestId("space-current")).toContainText("Esperando a alguien");
  // También se puede invitar desde Inicio; la anterior queda anulada.
  await page.getByTestId("create-invitation").click();
  await expect(page.getByTestId("invite-code")).not.toHaveText(code);
  for (const path of ["/inicio", "/noticas", "/noticas?ver=enviadas", "/noticas?ver=sobres", "/guardadas", "/escribir", "/recuerdos", "/planes", "/vales", "/playlist", "/compromisos", "/nosotros", "/nosotros?ver=mia", "/perfil"]) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(200);
    await expect(page.getByRole("main")).toBeVisible();
    await expect(page.getByText(/Iván|Laura|Vi este café/)).toHaveCount(0);
    await noHorizontalOverflow(page);
  }
  // Sola en su espacio, la playlist está vacía y explica por qué todavía no se puede dedicar.
  await page.goto("/playlist");
  await expect(page.getByTestId("playlist-alone")).toContainText("Cuando la otra persona llegue");
  await expect(page.getByTestId("dedicate-open")).toHaveCount(0);
  await expect(page.getByTestId("empty-state")).toBeVisible();
  await expect(page.getByTestId("playlist-entry")).toHaveCount(0);
  await noHorizontalOverflow(page);
  await expectNoSeriousViolations(page);
  expect(errors).toEqual([]);
});

test("el enlace funciona sin sesión, pide confirmar y sirve una sola vez", async ({ browser, page }) => {
  await signIn(page, "extrano");
  const { link } = await createSpace(page);
  await page.getByTestId("go-to-space").click();
  await page.waitForURL("**/inicio");

  const guest = await freshPage(browser);
  await guest.goto(link);
  await guest.waitForURL("**/entrar");
  await expect(guest.getByTestId("invited-hint")).toBeVisible();
  await guest.getByTestId("preview-laura").click();
  await guest.waitForURL("**/unirme");
  await expect(guest.getByTestId("join-title")).toContainText("Sam te invita");
  await expectNoSeriousViolations(guest);

  // Abrir el enlace no une a nadie: falta pulsar el botón.
  await page.reload();
  await expect(page.getByTestId("no-partner")).toBeVisible();

  await guest.getByTestId("accept-invite").click();
  await guest.waitForURL("**/inicio");
  await expect(guest.getByTestId("space-current")).toContainText("Con Sam");
  expect((await guest.context().cookies()).map((c) => c.name)).not.toContain("noticas_invitacion");
  await page.reload();
  await expect(page.getByTestId("space-current")).toContainText("Con Laura");
  await expect(page.getByTestId("no-partner")).toHaveCount(0);

  const late = await freshPage(browser);
  await late.goto(link);
  await late.waitForURL("**/entrar");
  await late.getByTestId("preview-ivan").click();
  await late.waitForURL("**/unirme");
  await expect(late.getByTestId("join-title")).toContainText("ya no sirve");
  await expect(late.getByTestId("accept-invite")).toHaveCount(0);
  await late.getByTestId("dismiss-invite").click();
  await late.waitForURL("**/inicio");
});

test("la ruta de invitación valida el código y solo redirige a rutas propias", async ({ request, page }) => {
  const ok = await request.get("/invitacion/abcd-efgh-jkmn", { maxRedirects: 0 });
  expect(ok.status()).toBe(303);
  expect(ok.headers().location).toBe("/unirme");
  const cookie = ok.headers()["set-cookie"];
  expect(cookie).toMatch(/noticas_invitacion=ABCDEFGHJKMN/);
  expect(cookie).toMatch(/HttpOnly/i);
  expect(cookie).toMatch(/Secure/i);
  expect(cookie).toMatch(/SameSite=lax/i);
  expect(cookie).toMatch(/Max-Age=3600/i);

  for (const bad of ["abc", "%2F%2Fevil.example", "ABCDEFGHJKM0"]) {
    const r = await request.get(`/invitacion/${bad}`, { maxRedirects: 0 });
    expect(r.status(), bad).toBe(303);
    expect(r.headers().location, bad).toBe("/empezar?codigo=invalido");
    expect(r.headers()["set-cookie"] ?? "", bad).not.toContain("noticas_invitacion");
  }

  await signIn(page, "extrano");
  await page.getByTestId("code-input").fill("1234");
  await page.getByTestId("use-code").click();
  await expect(page.getByTestId("code-error")).toContainText("no parece completo");
  await page.getByTestId("code-input").fill("ABCD-EFGH-JKMN");
  await page.getByTestId("use-code").click();
  await page.waitForURL("**/unirme");
  await expect(page.getByTestId("join-title")).toContainText("ya no sirve");
});

test("con dos espacios, cada pantalla muestra solo el activo", async ({ browser }) => {
  const { laura, sam } = await lauraWithTwoSpaces(browser);
  await writeNote(sam, "Hola desde el otro rinconcito.");

  await switchTo(laura, "Con Sam");
  // Llega cerrada y sin su texto: se reconoce por su dirección.
  const card = laura.getByTestId("note-card").filter({ hasText: "Una notica doblada para ti" });
  await expect(card).toBeVisible();
  const fromSam = (await card.getAttribute("href"))!;
  await expect(laura.getByText("Hola desde el otro rinconcito.")).toHaveCount(0);
  await expect(laura.getByText(/Vi este café|Iván pensó en ti|pensó en ti hace un ratico/)).toHaveCount(0);
  await laura.getByTestId("space-current").click();
  await expect(laura.getByTestId("space-option")).toHaveCount(2);
  await expectNoSeriousViolations(laura);

  for (const path of ["/noticas", "/noticas?ver=sobres", "/guardadas", "/recuerdos", "/planes", "/playlist"]) {
    await laura.goto(path);
    await expect(laura.getByText(/Vi este café|café de la 45|Ver una película en casa|Cuando tengas un día difícil/), path).toHaveCount(0);
  }
  // La playlist de Iván y Laura (dedicatorias y canciones de noticas) no se cuela en el espacio de Sam.
  await laura.goto("/playlist");
  await expect(laura.getByTestId("playlist-entry")).toHaveCount(0);
  await expect(laura.getByText("trancón")).toHaveCount(0);
  // «Un café, yo invito» también es una idea sugerida: se cuentan los vales.
  await laura.goto("/vales");
  await expect(laura.getByTestId("voucher")).toHaveCount(0);
  const exported = await laura.evaluate(async () => (await fetch("/api/export")).text());
  expect(exported).not.toContain("Gracias por acompañarme hoy");
  expect(exported).not.toContain("café de la 45");

  await laura.goto("/inicio");
  await switchTo(laura, "Con Iván");
  await expect(laura.locator(`a[href="${fromSam}"]`)).toHaveCount(0);
  await laura.goto("/recuerdos");
  await expect(laura.getByTestId("memory-card")).toHaveCount(1);
});

test("una notica de otro espacio no se abre bajo la persona equivocada", async ({ browser }) => {
  const { laura, sam } = await lauraWithTwoSpaces(browser);
  await writeNote(sam, "Esto es solo de Sam y Laura.");
  await switchTo(laura, "Con Sam");
  await laura.getByTestId("note-card").filter({ hasText: "Una notica doblada para ti" }).click();
  await laura.waitForURL(/\/notica\//);
  await openClosedNote(laura);
  const noteUrl = new URL(laura.url()).pathname;

  await laura.goto("/inicio");
  await switchTo(laura, "Con Iván");
  await laura.goto(noteUrl);
  await expect(laura.getByTestId("other-space")).toContainText("con Sam");
  await expect(laura.getByText("Esto es solo de Sam y Laura.")).toHaveCount(0);
  await laura.getByTestId("switch-and-open").click();
  await expect(laura.getByText("Esto es solo de Sam y Laura.")).toBeVisible();
  await expect(laura.getByTestId("space-current")).toContainText("Con Sam");

  // Los avisos sin notica (vales, «pensé en ti») pasan por /ir.
  await laura.goto("/ir?espacio=33333333-3333-4333-8333-333333333333&a=vales");
  await expect(laura.getByTestId("other-space")).toContainText("con Iván");
  await laura.getByTestId("switch-and-open").click();
  await laura.waitForURL("**/vales");
  await laura.goto("/ir?espacio=no-es-un-espacio&a=https://evil.example");
  await laura.waitForURL("**/inicio");
});

/** Lo mismo que pasa al volver a la pestaña: dispara el refresco y espera la consulta. */
async function refocus(page: Page) {
  const asked = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/space");
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await asked;
}

test("refrescar una pestaña que quedó atrás no borra lo escrito ni cambia a quién va", async ({ browser }) => {
  const { laura } = await lauraWithTwoSpaces(browser);  await switchTo(laura, "Con Iván");
  await laura.goto("/escribir");
  await laura.getByTestId("note-content").fill("Solo para Iván, con foto y dibujo.");
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  await laura.getByTestId("photo-input").setInputFiles({ name: "foto.png", mimeType: "image/png", buffer: png });
  await laura.getByRole("button", { name: "Dibujo", exact: true }).click();
  const canvas = laura.getByLabel("Espacio para dibujar");
  await canvas.scrollIntoViewIfNeeded();
  const box = (await canvas.boundingBox())!;
  await laura.mouse.move(box.x + 20, box.y + 20);
  await laura.mouse.down();
  await laura.mouse.move(box.x + 90, box.y + 60, { steps: 5 });
  await laura.mouse.up();
  await laura.getByRole("button", { name: "Usar este dibujo" }).click();

  const intact = async () => {
    await expect(laura.getByTestId("note-content")).toHaveValue("Solo para Iván, con foto y dibujo.");
    await expect(laura.getByAltText("Foto elegida")).toBeVisible();
    await expect(laura.getByAltText("Tu dibujo")).toBeVisible();
    await expect(laura.getByText("De Laura, para Iván.")).toBeVisible();
  };

  const other = await laura.context().newPage();
  await other.goto("/inicio");
  await switchTo(other, "Con Sam");
  // Algo cambia en los datos y, además, la persona vuelve a esta pestaña.
  await writeNote(other, "Una para Sam.");

  await refocus(laura);
  await expect(laura.getByTestId("stale-space")).toBeVisible();
  // Se da tiempo a que cualquier refresco pendiente llegue a la pantalla.
  await laura.waitForTimeout(3000);
  await intact();

  await laura.getByTestId("stay-here").click();
  await expect(laura.getByTestId("stale-space")).toHaveCount(0);
  await refocus(laura);
  await laura.waitForTimeout(1500);
  await intact();
  await laura.getByTestId("send-note").click();
  await laura.waitForURL("**/inicio");
  await expect(laura.getByTestId("space-current")).toContainText("Con Iván");
  await laura.goto("/noticas?ver=enviadas");
  await expect(laura.getByText("Solo para Iván, con foto y dibujo.")).toBeVisible();
  // La foto y el dibujo llegaron con ella.
  await laura.getByText("Solo para Iván, con foto y dibujo.").click();
  await laura.waitForURL(/\/notica\//);
  await expect(laura.getByAltText("Foto adjunta")).toBeVisible();
  await expect(laura.getByAltText("Dibujo adjunto")).toBeVisible();
});

test("unirse acepta la invitación que está en pantalla, no la última que se abrió", async ({ browser, page }) => {
  await signIn(page, "extrano");
  const first = await createSpace(page);
  await page.getByTestId("go-to-space").click();
  await page.waitForURL("**/inicio");
  await page.goto("/empezar");
  const second = await createSpace(page);

  const guest = await freshPage(browser);
  await signIn(guest, "laura");
  await guest.goto(first.link);
  await guest.waitForURL("**/unirme");
  await expect(guest.getByTestId("join-title")).toContainText("Sam te invita");
  const another = await guest.context().newPage();
  await another.goto(second.link);
  await another.waitForURL("**/unirme");

  await guest.getByTestId("accept-invite").click();
  await guest.waitForURL("**/inicio");
  // La otra sigue guardada y sin usar; la que se veía es la que se gastó.
  const held = (await guest.context().cookies()).find((c) => c.name === "noticas_invitacion");
  expect(held?.value).toBe(second.code.replaceAll("-", ""));

  const late = await freshPage(browser);
  await signIn(late, "ivan");
  await late.goto(first.link);
  await expect(late.getByTestId("join-title")).toContainText("ya no sirve");
  await late.goto(second.link);
  await expect(late.getByTestId("join-title")).toContainText("Sam te invita");
});

test("una pestaña que quedó en otro espacio no envía a la persona equivocada", async ({ browser }) => {
  const { laura } = await lauraWithTwoSpaces(browser);
  await switchTo(laura, "Con Iván");
  await laura.goto("/escribir");
  await laura.getByTestId("note-content").fill("Mensaje pensado para Iván.");

  const other = await laura.context().newPage();
  await other.goto("/inicio");
  await switchTo(other, "Con Sam");

  await laura.getByTestId("send-note").click();
  await expect(laura.getByTestId("editor-error")).toContainText("Cambiaste de espacio");

  await other.goto("/noticas?ver=enviadas");
  await expect(other.getByText("Mensaje pensado para Iván.")).toHaveCount(0);
  // El borrador local es de cada espacio.
  await other.goto("/escribir");
  await expect(other.getByTestId("note-content")).toHaveValue("");
});

test("lo escrito para un compromiso de un espacio no acaba en otro", async ({ browser }) => {
  const { laura, sam } = await lauraWithTwoSpaces(browser);
  const open = async (page: Page, button: string, form: string) => {
    await expect(async () => {
      await page.getByTestId(button).click({ timeout: 1000 });
      await expect(page.getByTestId(form)).toBeVisible({ timeout: 3000 });
    }).toPass({ timeout: 15_000 });
  };
  await sam.goto("/compromisos");
  await open(sam, "commitment-new", "commitment-form");
  await sam.getByTestId("commitment-title").fill("Propuesta de Sam");
  await sam.getByTestId("commitment-save").click();
  await expect(sam.getByTestId("pending-commitment")).toHaveCount(1);

  await laura.goto("/compromisos");
  await open(laura, "commitment-new", "commitment-form");
  await laura.getByTestId("commitment-title").fill("Solo entre Sam y yo");

  // En otra pestaña pasa al espacio con Iván: desde aquí ya no se puede guardar.
  const other = await laura.context().newPage();
  await other.goto("/inicio");
  await switchTo(other, "Iván");
  await laura.getByTestId("commitment-save").click();
  await expect(laura.getByTestId("commitment-error")).toContainText("Cambiaste de espacio");
  await expect(laura.getByTestId("commitment-title")).toHaveValue("Solo entre Sam y yo");

  // Otra acción que falla repinta esta misma pantalla con el otro espacio: el formulario no viaja.
  await laura.getByTestId("commitment-sign").click();
  await laura.getByTestId("sign-confirm-yes").click();
  await expect(laura.getByTestId("sealed-commitment")).toHaveCount(1);
  await expect(laura.getByTestId("commitment-form")).toHaveCount(0);
  await expect(laura.getByText("Solo entre Sam y yo")).toHaveCount(0);
  // Sigue guardado para su espacio.
  await switchTo(other, "Sam");
  await laura.goto("/compromisos");
  await expect(laura.getByTestId("commitment-title")).toHaveValue("Solo entre Sam y yo");
  await laura.context().close();
  await sam.context().close();
});
