# Noticas

_Un poquito de nosotros._

Espacios privados de dos personas donde dejarse noticas: notas cortas o cartas, con color de papel, foto, dibujo (o solo la imagen, sin texto) o un enlace (canción, TikTok…), programadas para más tarde o guardadas en un sobre «Abre cuando…».

Además tienen **Nuestra playlist**: las canciones de YouTube y Spotify que se dedican entre ustedes (con un mensaje de hasta 140 caracteres) y las que llegan en las noticas, juntas y de la más nueva a la más vieja, con reproductor al tocar. La canción de una notica recibida aparece cuando se abre esa notica, nunca antes. A cada canción se le puede dejar una reacción y un comentario corto, y quien la puso ve cuando la otra persona la escuchó.

Y dos rincones sobre ustedes: **Compromisos**, acuerdos que una persona propone y la otra firma (una vez firmados no se pueden editar ni borrar desde la app), y **Nosotros**, una ficha por persona con sus gustos, tallas, fechas, miedos, historia y lo que quiera contar, para no tener que adivinar.

Al entrar, **Tienes pendiente** reúne las noticas sin abrir, los compromisos que esperan algo de ti y lo nuevo de la playlist; «Rincones» lleva el número de los compromisos y de la playlist. El botón **Pensé en ti** le llega a la otra persona, que ve cuántas veces fue hoy (en Inicio) y en total (en Recuerdos).

Lo recibido llega cerrado la primera vez (la carta con sello de lacre, lo demás doblado o en su sobre) y se abre con un toque, con el efecto que haya elegido quien lo escribió (confeti, escarcha, pétalos o ninguno). Las sorpresas programadas muestran una cuenta regresiva y, si se tocan antes de tiempo, explican quién las dejó y cuándo se abren.

> No todo lo bonito necesita ser una gran declaración. A veces basta una notica.

## Estado

| Parte | Estado |
| --- | --- |
| Interfaz completa (Next.js 16, React 19, Tailwind 4, Motion) | Hecha y revisada en navegador real a 5 tamaños |
| Esquema, RLS, storage y triggers (Supabase/PostgreSQL) | Hecho y **probado contra PostgreSQL real** (182 pruebas en `supabase/tests/`) |
| Registro con Google, varios espacios por persona e invitaciones | Probado en la base y en vista previa; falta comprobarlo contra Supabase real |
| Pruebas Playwright | En Chromium, **en modo vista previa** |
| Fase 2: papelería, firma, vales, ambientes, sensaciones | Hecha y revisada en capturas antes/después |
| Nuestra playlist (dedicar canciones y juntar las de las noticas) | Probada en PostgreSQL real, con pruebas unitarias y en vista previa; falta Supabase real y iPhone |
| Compromisos y Nosotros | Probados en PostgreSQL real, con pruebas unitarias y en vista previa; falta Supabase real y iPhone |
| Conexión real a Supabase (Auth, Realtime, Storage, Push) | Entrada con Google comprobada; Realtime, Storage y Push sin verificar a fondo |
| WebKit / Safari | No probado: el navegador no se pudo instalar en este entorno |

Lee `TEST_REPORT.md` para el detalle de qué se verificó y qué no.

## Arranque rápido (vista previa, sin Supabase)

```bash
npm install
npm run build:preview
NOTICAS_PREVIEW=1 npm start   # http://localhost:3000
```

La vista previa usa datos de ejemplo en memoria y botones para entrar como Iván, Laura o una cuenta nueva sin espacio. Solo se activa con `NOTICAS_PREVIEW=1`, sin Supabase configurado y nunca en producción de Vercel. Muestra una etiqueta visible «Vista previa con datos de ejemplo».

## Puesta en marcha real

1. **Supabase** — `docs/SETUP_SUPABASE.md` (proyecto, migraciones, registro abierto con Google, invitaciones, purga diaria y cron de avisos).
2. **Vercel** — `docs/DEPLOY_VERCEL.md`.
3. **Instalar en el celular** — `docs/INSTALL_MOBILE.md`.

## Comandos

| Comando | Qué hace |
| --- | --- |
| `npm run dev` | Desarrollo con Supabase (`.env.local`) |
| `npm run dev:preview` | Desarrollo con datos de ejemplo |
| `npm run typecheck` / `npm run lint` | TypeScript estricto y ESLint |
| `npm run test:unit` | Pruebas del servidor con un cliente falso, sin Supabase |
| `npm run test:db` | Pruebas de autorización contra PostgreSQL (`DATABASE_ADMIN_URL`) |
| `npm run test:e2e` | Playwright (compila y levanta la app en modo vista previa, con las variables de Supabase vacías; deja esa compilación en `.next`) |
| `node scripts/generate-vapid.mjs` | Claves para notificaciones push |
| `node --env-file=.env.local scripts/setup-space.mjs …` | Opcional: crea dos cuentas y su espacio |

## Documentación

- `ARCHITECTURE.md` — estructura, flujo de datos, modelo y decisiones técnicas.
- `DESIGN_SYSTEM.md` — dirección artística, tokens, tipografía, materialidad, movimiento, microcopy.
- `SECURITY.md` — modelo de amenazas, RLS, privacidad y pendientes.
- `TEST_REPORT.md` — resultados reales, métricas y limitaciones.
- `docs/SKILLS.md` — skills usadas y cómo instalarlas.
- `docs/DECISIONS.md` — registro de decisiones y limitaciones.
- `docs/screenshots/` — capturas de validación (375, 390, 430, 768 y 1440 px).
- `docs/fase2/` — auditoría, decisiones, limitaciones y capturas antes/después del refinamiento artístico.

Si ya tienes un proyecto de Supabase, aplica las migraciones que falten (`supabase db push`) siguiendo el orden de `docs/SETUP_SUPABASE.md`.
