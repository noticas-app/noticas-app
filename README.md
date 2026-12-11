# Noticas

_Un poquito de nosotros._

Un espacio privado para dos personas, Iván y Laura, donde dejarse noticas: notas cortas o cartas, con color de papel, foto, dibujo o canción, programadas para más tarde o guardadas en un sobre «Abre cuando…».

> No todo lo bonito necesita ser una gran declaración. A veces basta una notica.

## Estado

| Parte | Estado |
| --- | --- |
| Interfaz completa (Next.js 16, React 19, Tailwind 4, Motion) | Hecha y revisada en navegador real a 5 tamaños |
| Esquema, RLS, storage y triggers (Supabase/PostgreSQL) | Hecho y **probado contra PostgreSQL 16 real** (21 pruebas) |
| Pruebas Playwright (20 escenarios del brief + 7 de la fase 2) | Pasan en Chromium, **en modo vista previa** |
| Fase 2: papelería, firma, vales, ambientes, sensaciones | Hecha y revisada en capturas antes/después |
| Conexión real a Supabase (Auth, Realtime, Storage, Push) | Código escrito, **sin probar todavía**: faltan credenciales de un proyecto |
| WebKit / Safari | No probado: el navegador no se pudo instalar en este entorno |

Lee `TEST_REPORT.md` para el detalle de qué se verificó y qué no.

## Arranque rápido (vista previa, sin Supabase)

```bash
npm install
npm run build:preview
NOTICAS_PREVIEW=1 npm start   # http://localhost:3000
```

La vista previa usa datos de ejemplo en memoria y botones para entrar como Iván o Laura. Solo se activa con `NOTICAS_PREVIEW=1`, sin Supabase configurado y nunca en producción de Vercel. Muestra una etiqueta visible «Vista previa con datos de ejemplo».

## Puesta en marcha real

1. **Supabase** — `docs/SETUP_SUPABASE.md` (proyecto, migración, registro cerrado, plantilla de correo, invitaciones, cron de avisos).
2. **Vercel** — `docs/DEPLOY_VERCEL.md`.
3. **Instalar en el celular** — `docs/INSTALL_MOBILE.md`.

## Comandos

| Comando | Qué hace |
| --- | --- |
| `npm run dev` | Desarrollo con Supabase (`.env.local`) |
| `npm run dev:preview` | Desarrollo con datos de ejemplo |
| `npm run typecheck` / `npm run lint` | TypeScript estricto y ESLint |
| `npm run test:db` | Pruebas de autorización contra PostgreSQL (`DATABASE_ADMIN_URL`) |
| `npm run test:e2e` | Playwright (levanta `next start` en modo vista previa; compila antes con `build:preview`) |
| `node scripts/generate-vapid.mjs` | Claves para notificaciones push |
| `node --env-file=.env.local scripts/setup-space.mjs …` | Crea las dos cuentas y su espacio |

## Documentación

- `ARCHITECTURE.md` — estructura, flujo de datos, modelo y decisiones técnicas.
- `DESIGN_SYSTEM.md` — dirección artística, tokens, tipografía, materialidad, movimiento, microcopy.
- `SECURITY.md` — modelo de amenazas, RLS, privacidad y pendientes.
- `TEST_REPORT.md` — resultados reales, métricas y limitaciones.
- `docs/SKILLS.md` — skills usadas y cómo instalarlas.
- `docs/DECISIONS.md` — registro de decisiones y limitaciones.
- `docs/screenshots/` — capturas de validación (375, 390, 430, 768 y 1440 px).
- `docs/fase2/` — auditoría, decisiones, limitaciones y capturas antes/después del refinamiento artístico.

Si ya tienes un proyecto de Supabase, aplica también `supabase/migrations/20261211000000_papeleria.sql` (`supabase db push`).
