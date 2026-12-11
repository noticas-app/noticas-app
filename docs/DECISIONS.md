# Decisiones y limitaciones

## Decisiones

| # | Decisión | Motivo |
| --- | --- | --- |
| 1 | Next.js 16.5 con `proxy.ts`, `cacheComponents` desactivado | Todo el contenido es privado y por usuario; no hay nada que cachear entre personas. |
| 2 | Login con **código de 6 dígitos** por correo, no enlace mágico | En iPhone, un enlace abre Safari y no la app instalada; el código se escribe dentro de la app. |
| 3 | Un espacio por persona (`unique(user_id)`) | Simplifica toda la RLS y coincide con el caso real (dos personas). |
| 4 | `delivered_at` calculado por trigger + RLS por hora | La regla «no leer antes de tiempo» vive en la base, no en la interfaz. |
| 5 | Sobres sellados vía `sealed_notes()` | El destinatario sabe que algo viene, sin ver ni un byte del contenido. |
| 6 | Sin confirmaciones de lectura (`note_reads` privada) | El brief prohíbe vigilancia; leer no crea obligación de responder. |
| 7 | Reacción única y cambiable, sin contadores | Una reacción es un gesto, no una métrica. |
| 8 | «Pensé en ti» apagado por defecto y limitado a 1 cada 10 min | Opt-in según el brief; evita que se vuelva insistente. |
| 9 | Letra manuscrita solo en notas ≤320 caracteres y desactivable | Kalam es bonita pero cansa en textos largos. |
| 10 | Kalam en lugar de Caveat | Más legible en párrafos y con acentos claros. |
| 11 | Acento de acción `#8B4F3C` derivado de `#B97963` | `#B97963` con texto blanco da 3,4:1; no pasa AA. Se conserva el original para sellos y cinta. |
| 12 | Fotos reducidas a 1600 px en el navegador | Menos datos móviles, subidas más rápidas y elimina EXIF. |
| 13 | Service worker que no guarda páginas ni API | Nada íntimo queda en cachés persistentes. |
| 14 | Borradores en `localStorage`, no en IndexedDB cifrada | Suficiente para recuperar un texto a medias; se borran al enviar y al cerrar sesión. Documentado en SECURITY.md. |
| 15 | Modo vista previa en memoria | Permite probar y revisar la interfaz sin credenciales, sin fingir que Supabase funciona. Bloqueado en producción y siempre rotulado. |
| 16 | Avisos push con texto genérico | Pantalla bloqueada sin contenido, siempre. |
| 17 | Sobres «Abre cuando…» vacíos | El brief prohíbe generar mensajes románticos en nombre de los usuarios. |
| 18 | Hora de Colombia fija (UTC−5) | Colombia no tiene horario de verano. |
| 19 | Sin analítica ni Sentry | El brief prohíbe contenido sentimental en herramientas de terceros; para dos personas no aporta. |

## Limitaciones del entorno de desarrollo

- **No había proyecto Supabase.** Auth, Realtime, Storage y Push con Supabase real están escritos pero **no probados en vivo**. La lógica de autorización sí se probó en PostgreSQL 16 con una réplica mínima de las funciones de Supabase.
- **WebKit no se pudo instalar** (descarga bloqueada). Las pruebas de Playwright corrieron solo en Chromium. El proyecto WebKit está listo: `PW_WEBKIT=1 npx playwright test`.
- **No se probó en teléfonos reales**, ni la instalación de la PWA ni la llegada de avisos.
- Las métricas de rendimiento son de laboratorio (servidor local, red y CPU simuladas), no de usuarios reales.

## Limitaciones del producto

- No hay cifrado de extremo a extremo.
- Los límites de uso por IP/correo en el servidor viven en memoria por instancia.
- Si las dos personas editan el mismo recuerdo a la vez, gana el último guardado.
- No hay modo oscuro (el papel crema es parte de la identidad; podría añadirse una versión «escritorio de noche»).
- Los adjuntos son solo imágenes (foto o dibujo); la música va como enlace.
- Borrar la cuenta no borra las notas que escribió la otra persona.
