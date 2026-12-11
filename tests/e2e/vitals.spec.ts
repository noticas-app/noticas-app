import { expect, test } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { resetData, signIn } from "./helpers";

// Mide LCP, CLS e INP en Chromium con CPU ralentizada 4× y red "4G rápida"
// simulada. Servidor local de producción (next start): no incluye latencia
// real de Vercel ni de Supabase. Resultados en docs/vitals.json.
test("métricas web vitales", async ({ page, context }, info) => {
  test.skip(info.project.name !== "chromium-mobile", "solo móvil");
  await resetData(page);
  await signIn(page, "laura");
  const cdp = await context.newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 60, downloadThroughput: (9 * 1024 * 1024) / 8, uploadThroughput: (1.5 * 1024 * 1024) / 8 });

  const results: Record<string, { lcp: number; cls: number; inp: number | null }> = {};
  for (const path of ["/inicio", "/escribir", "/noticas", "/recuerdos"]) {
    await page.addInitScript(() => {
      const w = window as unknown as { __v: { lcp: number; cls: number; inp: number } };
      w.__v = { lcp: 0, cls: 0, inp: 0 };
      new PerformanceObserver((l) => { for (const e of l.getEntries()) w.__v.lcp = e.startTime; }).observe({ type: "largest-contentful-paint", buffered: true });
      new PerformanceObserver((l) => {
        for (const e of l.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) if (!e.hadRecentInput) w.__v.cls += e.value;
      }).observe({ type: "layout-shift", buffered: true });
      new PerformanceObserver((l) => { for (const e of l.getEntries()) w.__v.inp = Math.max(w.__v.inp, e.duration); })
        .observe({ type: "event", buffered: true, durationThreshold: 16 } as PerformanceObserverInit);
    });
    await page.goto(path, { waitUntil: "networkidle" });
    await page.waitForTimeout(1500);
    // Una interacción representativa para INP.
    if (path === "/escribir") { await page.getByRole("button", { name: "Cartica" }).click(); }
    else if (path === "/noticas") { await page.getByRole("link", { name: "Enviadas" }).click(); await page.waitForURL(/enviadas/); }
    else { await page.keyboard.press("Tab"); await page.mouse.click(5, 5); }
    await page.waitForTimeout(800);
    const v = await page.evaluate(() => (window as unknown as { __v: { lcp: number; cls: number; inp: number } }).__v);
    results[path] = { lcp: Math.round(v.lcp), cls: Number(v.cls.toFixed(4)), inp: v.inp ? Math.round(v.inp) : null };
  }
  mkdirSync("docs", { recursive: true });
  writeFileSync("docs/vitals.json", JSON.stringify({ measuredAt: new Date().toISOString(), conditions: "Chromium, CPU 4×, 9 Mbps / 60 ms, next start local", results }, null, 2));
  console.log(results);
  for (const r of Object.values(results)) {
    expect(r.lcp).toBeLessThan(2500);
    expect(r.cls).toBeLessThan(0.1);
    if (r.inp !== null) expect(r.inp).toBeLessThan(200);
  }
});
