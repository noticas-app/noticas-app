import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.PORT ?? 3100);
const withWebkit = process.env.PW_WEBKIT === "1";

/**
 * Las pruebas E2E corren contra la app en modo vista previa (datos en
 * memoria). La autorización real del backend se prueba por separado,
 * directamente contra PostgreSQL: `npm run test:db`.
 */
export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1, // el almacén de vista previa es compartido
  retries: 0,
  reporter: [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: "es-CO",
    timezoneId: "America/Bogota",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "chromium-mobile", use: { ...devices["Pixel 7"], viewport: { width: 390, height: 844 } } },
    { name: "chromium-desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } }, testMatch: /(visual|navigation)\.spec\.ts/ },
    ...(withWebkit
      ? [{ name: "webkit-mobile", use: { ...devices["iPhone 13"] } }]
      : []),
  ],
  // Seguridad: la suite escribe y borra datos, y nunca debe llegar a un Supabase
  // real. Las variables vacías ganan a `.env.local` (Next no pisa las que ya
  // existen). Las NEXT_PUBLIC_ se fijan al compilar, así que la suite compila su
  // propia versión, y no reutiliza un servidor que pudo arrancar de otra forma.
  webServer: {
    command: `next build && next start -p ${PORT}`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    env: {
      NOTICAS_PREVIEW: "1",
      NEXT_PUBLIC_SUPABASE_URL: "",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "",
      SUPABASE_SERVICE_ROLE_KEY: "",
    },
    timeout: 240_000,
  },
});
