# Informe de pruebas

Fecha: 10 de diciembre de 2026. Todos los resultados de abajo son de ejecuciones reales en el entorno de desarrollo.

## Resumen

| Verificación | Resultado | Entorno |
| --- | --- | --- |
| TypeScript estricto (`tsc --noEmit`) | Sin errores | — |
| ESLint | Sin errores | — |
| Build de producción | Correcto | Next.js 16.5.1 |
| Autorización en base de datos | **21 / 21** | PostgreSQL 16 + réplica mínima de Supabase |
| Playwright end-to-end | **31 pasan**, 5 omitidas por diseño | Chromium 1243, modo vista previa |
| Accesibilidad (axe, WCAG 2.2 A/AA) | 0 infracciones graves o críticas en 10 pantallas (incluye Vales y Sobres); foco visible con teclado | Chromium |
| Web vitals | Dentro del objetivo en 4 pantallas | Chromium, CPU 4× más lenta |
| WebKit / Safari | **No ejecutado** | Navegador no instalable en este entorno |
| Supabase real | **No ejecutado** | Sin credenciales |

Las 5 omitidas son combinaciones proyecto/tamaño que no aplican (por ejemplo, las pruebas funcionales no se repiten en el proyecto de escritorio, que solo hace capturas).

## Base de datos (`npm run test:db`)

`supabase/tests/rls.test.mjs` crea una base nueva, aplica `supabase/local-shim` y la migración, y prueba como cada usuario (Iván, Laura, alguien con cuenta pero sin espacio y alguien de otro espacio) con los roles `authenticated`, `anon` y `service_role`.

Cubre: aislamiento entre espacios; `anon` sin acceso; tercer miembro rechazado; una persona no puede unirse a dos espacios; el autor edita y el destinatario no; no se puede cambiar autor, espacio ni destinatario después de enviar; **nota programada invisible para el destinatario antes de su hora (tabla, adjuntos en Storage y exportación)**; no se puede adelantar `delivered_at`; `sealed_notes()` sin contenido; lecturas, favoritos y suscripciones privadas (la lectura solo llega al remitente por `note_read_status()`, con el permiso de las dos personas; ver `supabase/tests/rls.test.mjs`); solo el destinatario reacciona; límite de notas; límite de «Pensé en ti»; el service role puede marcar avisos.

## Escenarios del brief (Playwright, Chromium 390×844)

| # | Escenario | Estado |
| --- | --- | --- |
| 1 | Acceso autorizado de Iván | Pasa |
| 2 | Acceso autorizado de Laura | Pasa |
| 3 | Rechazo de usuarios externos y sin sesión | Pasa |
| 4 | Crear una nota | Pasa |
| 5 | Recepción en tiempo real en otra sesión | Pasa (sondeo de vista previa, no Supabase Realtime) |
| 6 | Editar una nota propia | Pasa |
| 7 | Rechazar edición de una nota ajena | Pasa |
| 8 | Reacciones, sin contadores | Pasa |
| 9 | Favoritos privados | Pasa |
| 10 | Notas programadas en sobre cerrado | Pasa |
| 11 | Sin acceso anticipado (también por URL directa) | Pasa |
| 12 | Adjuntar foto y verla del otro lado | Pasa |
| 13 | Pérdida de conexión: aviso y texto conservado | Pasa |
| 14 | Recuperación de borradores locales | Pasa |
| 15 | Cerrar sesión (y no poder volver a entrar sin sesión) | Pasa |
| 16 | Accesibilidad básica (axe) | Pasa |
| 17 | Navegación móvil inferior y sin desbordes | Pasa |
| 18 | Estados vacíos | Pasa |
| 19 | Manejo de errores (validación, 404, nota ajena) | Pasa |
| 20 | Movimiento reducido (sin desplazamientos; solo fundidos ≤150 ms) | Pasa |

### Fase 2

| # | Escenario | Estado |
| --- | --- | --- |
| 21 | Mural y lista: cambiar la vista y que se recuerde | Pasa |
| 22 | Pestañas de Noticas sin recortes a 375 px | Pasa |
| 23 | Tinta, estampilla y firma dibujada llegan con la notica | Pasa |
| 24 | Vales: regalar, usar una sola vez, quien regala lo ve | Pasa |
| 25 | Sensaciones: menos movimiento, sin decoración, sin vales | Pasa |
| 26 | Teclado abierto: la barra inferior se oculta y vuelve | Pasa (emulado en Chromium) |
| 27 | Recuerdos como álbum de polaroids | Pasa |

La base de datos suma dos pruebas: **firma** (trazo inválido rechazado, la otra persona no puede cambiarla, el cliente no puede inyectarla, la copia en la notica no cambia si después cambia el perfil) y **vales** (solo los dos los ven, no se regala a sí mismo ni a alguien de fuera, solo quien recibe lo usa, una sola vez, no se revierte ni se retira después).

Regresión encontrada y corregida durante la fase 2: un estado de carga a nivel de grupo hacía que una notica inexistente o programada respondiera 200 en vez de 404 (el contenido nunca se mostró). Ahora el estado de carga vive en cada sección y la lectura de noticas no lo usa.

**Importante:** los escenarios E2E corren contra el modo vista previa (`PreviewRepo` en memoria), que reproduce las reglas de la RLS pero **no es Supabase**. Las reglas reales están cubiertas por las pruebas de base de datos.

## Tamaños

Capturas en `docs/screenshots/` de bienvenida, entrar, inicio, escribir, lectura, noticas, recuerdos y perfil a **375×812, 390×844, 430×932, 768×1024 y 1440×900** (40 capturas). Todas comprueban que no hay desborde horizontal. Se revisaron visualmente y se corrigieron: sello del sobre encima del texto, etiqueta de vista previa sobre los títulos, botón de envío partido en 375 px, iconos «×» de texto y cinta recortada al abrir una nota.

Las capturas son de página completa, por eso la barra inferior fija aparece a mitad de la imagen en las pantallas largas. En el teléfono queda abajo.

Fase 2: capturas antes/después en `docs/fase2/antes/` y `docs/fase2/despues/` (375, 390, 430, 768 y 1440 px), revisadas una por una. Se corrigieron: franja en post-its y carticas (capas de fondo desalineadas), fecha partida en el mural, lista de planes fuera de los renglones, sello «Usado» sobre el título y pestañas recortadas al lado izquierdo.

## Rendimiento

`tests/e2e/vitals.spec.ts`, Chromium a 390×844 con CPU 4× más lenta, red simulada de 9 Mbps / 60 ms y `next start` local. Resultados en `docs/vitals.json`.

| Pantalla | LCP | CLS | INP (interacción medida) |
| --- | --- | --- | --- |
| Inicio | 184 ms | 0 | 16 ms |
| Escribir | 132 ms | 0 | 40 ms (cambiar estilo de papel) |
| Noticas | 212 ms | 0 | 32 ms (cambiar de pestaña) |
| Recuerdos | 112 ms | 0 | 16 ms |
| **Objetivo** | < 2 500 ms | < 0,1 | < 200 ms |

Son métricas de laboratorio. No incluyen la latencia de Vercel ni de Supabase, que añade un viaje de ida y vuelta a la base en cada página. Habría que confirmarlas en los teléfonos reales (ver `docs/DEPLOY_VERCEL.md`).

## No verificado

- **WebKit / Safari / iPhone**: `PW_WEBKIT=1 npx playwright test` cuando WebKit esté instalado (`npx playwright install webkit`).
- **Supabase real**: Auth por código, Realtime, Storage con URL firmadas, push.
- **Instalación como PWA y llegada de avisos** en un iPhone y un Android reales.
- **Lectores de pantalla** (VoiceOver, TalkBack): solo se validó la estructura con axe.

## Verificación en Supabase (hacer tras configurar)

1. Intentar entrar con un correo no invitado: debe decir que llega un código, pero no llega nada.
2. Iván y Laura entran, cada uno en su teléfono.
3. Iván deja una notica; aparece en el teléfono de Laura sin recargar.
4. Iván programa una para dentro de 10 minutos. Laura ve el sobre sellado; con la URL de la nota recibe «no encontrada». A la hora, se abre sola y llega el aviso.
5. Laura reacciona; Iván ve la reacción, sin contador.
6. Laura guarda una nota en favoritos; Iván no tiene forma de saberlo.
7. Foto adjunta: se ve en los dos; la URL de la imagen deja de funcionar a los 10 minutos.
8. En SQL Editor, `select * from storage.buckets where id='noticas'` muestra `public = false`.
9. Avisos en pantalla bloqueada: no muestran el texto de la nota.
10. Perfil → Descargar mis datos y, en una cuenta de prueba, Borrar cuenta.
