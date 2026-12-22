# Decisiones y limitaciones

## Decisiones

| # | Decisión | Motivo |
| --- | --- | --- |
| 1 | Next.js 16.5 con `proxy.ts`, `cacheComponents` desactivado | Todo el contenido es privado y por usuario; no hay nada que cachear entre personas. |
| 2 | Entrada con **Google**; el código de 6 dígitos por correo queda oculto (`NEXT_PUBLIC_EMAIL_LOGIN=1`) | Registro sin contraseña y sin depender de un SMTP propio. Si se activa el correo, es un código y no un enlace: en iPhone un enlace abre Safari y no la app instalada. |
| 3 | Varios espacios por persona, de dos miembros cada uno (`spaces.kind = 'pareja'`) | La RLS comprueba la membresía fila por fila; la columna `kind` deja sitio para grupos más adelante. |
| 4 | `delivered_at` calculado por trigger + RLS por hora | La regla «no leer antes de tiempo» vive en la base, no en la interfaz. |
| 5 | Sobres sellados vía `sealed_notes()` | El destinatario sabe que algo viene, sin ver ni un byte del contenido. |
| 6 | Visto discreto, no confirmación de lectura: `note_reads` sigue privada y el remitente solo consulta `note_read_status()`; hay que compartir para ver y para ser visto (`profiles.share_reads`) | Antes no había nada. Se cambió a petición del producto: saber que llegó y se abrió tranquiliza, pero sin «en línea», sin conteos y apagable. Quien lo apaga ni ve ni es visto. Cada lectura guarda si se compartía en ese momento (`note_reads.shared`, fijado por la base): encender el interruptor después no destapa lo leído mientras estaba apagado. La otra persona puede leer `share_reads` en el perfil, así que puede notar que está apagado; lo que se garantiza es que no ve cuándo lees. |
| 26 | Una notica entregada solo cambia de texto y enlace; la marca «editada» la pone la base | Lo que ya leyó la otra persona no cambia de papel ni de estilo; lo que sí cambia, se nota. |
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
| 20 | Invitaciones de un solo uso, 7 días, solo se guarda su hash | El enlace se puede compartir por cualquier chat sin que la base guarde un secreto utilizable. |
| 21 | Un espacio que ya fue de dos no admite otra invitación | Quien llegue después no debe heredar lo que otra persona escribió. |
| 22 | Pausa en lugar de «salir»; cada quien quita solo la suya | Frena al instante sin que nadie pueda destruir lo de los dos por su cuenta. |
| 23 | Lo programado vuelve a borradores al pausar | Nada llega durante la pausa ni de sorpresa meses después; quien lo escribió decide. |
| 24 | Borrar un espacio exige a las dos personas y 7 días; la cuenta, 7 días | Hay tiempo para arrepentirse y descargar los datos. |
| 25 | El borrado pendiente de un espacio no lo pausa | Pausar es una decisión aparte, que cualquiera puede tomar. |
| 27 | Una notica puede llevar cualquier enlace `https://`, guardado en `notes.music_url` | La base solo exige `^https://` y 500 caracteres, así que no hace falta migración. El nombre `music_url` queda como deuda (hoy guarda cualquier enlace); renombrarlo exigiría migración y ventana de despliegue sin beneficio para quien usa la app. Un solo validador estricto (`lib/link.ts`) lo comparten el esquema y los formularios. Canciones y TikTok se reproducen al tocar; el resto es una tarjeta con el host real y sin red hasta tocar «Abrir enlace». Para TikTok se usa el Embed Player oficial (`https://www.tiktok.com/player/v1/<id>`) en lugar de `/embed/v2`, y como oEmbed de TikTok no devuelve título, autor ni portada, la tarjeta muestra el `@usuario` leído de la propia dirección. Sin migración, el mensaje del trigger de la base (y su copia en la vista previa) sigue diciendo «canción». Un enlace guardado que ya no pasa la validación (puerto, usuario…) no bloquea editar el texto: se manda `keepLink` y el enlace no se toca; la lectura dice «Este enlace ya no es válido». |
| 28 | Lo recibido llega cerrado la primera vez y el contenido no se envía hasta que se abre | Ocultarlo solo en pantalla lo dejaría en el HTML. No hace falta estado nuevo (basta `note_reads`) y el «visto» queda para cuando de verdad se abre. No es un control de acceso: la RLS sigue dejando leer lo ya entregado (ver `SECURITY.md`). |
| 29 | Efecto de apertura elegido por quien escribe, dibujado en un canvas propio | Sin dependencias, sin red y sin tocar la CSP. Se ve una sola vez y no cambia después de entregada. |
| 30 | Tocar una sorpresa antes de tiempo abre un `<dialog>` nativo, no `alert()` | Explica quién, cuándo y cuánto falta, con foco, Escape y lectores de pantalla resueltos por el navegador. |
| 31 | «Nuestra playlist» junta dedicatorias (tabla `dedications`) y canciones de noticas **sin copiarlas** | Copiar la canción de una notica a otra tabla obligaría a mantener a la vez su visibilidad (entregada, abierta) y se filtraría lo que la notica aún oculta. Se calcula al leer con `space_playlist()` (`security invoker`, una sola consulta, el límite se aplica después de filtrar) y la misma regla vive en `lib/playlist.ts` para la vista previa. |
| 32 | La canción de una notica recibida entra a la playlist solo cuando se abre | Es la misma regla de «Noticas recibidas sin abrir»: la playlist no puede adelantar el enlace que la notica todavía guarda cerrado. Quien escribe ve la de lo que envió (ya entregado). Borradores y programadas nunca. |
| 33 | Solo YouTube y Spotify en la playlist; se guarda la dirección canónica | Son las que se pueden escuchar aquí mismo. Un TikTok o cualquier otro enlace puede ir en una notica, pero no es una canción de la playlist. Se quitan los parámetros de rastreo (`si=`, `t=`) al guardar. |
| 34 | Dedicar es un formulario en la misma página, no una hoja inferior | Con el teclado del iPhone una hoja anclada abajo queda tapada. Sigue el mismo patrón que el formulario de recuerdos. |
| 35 | Entrada a la playlist desde Recuerdos e Inicio, sin tocar la barra inferior (reemplazada por la 46) | La barra ya tiene cinco huecos (dos pestañas, el botón de escribir y dos pestañas) y a 375 px no cabe otro sin quitar tamaño de toque. La pestaña Recuerdos quedaba marcada en `/playlist`, como con `/vales`. |
| 36 | Las dedicatorias no tienen edición, aviso push ni Realtime en esta entrega | Para corregir se quita y se vuelve a dedicar. El aviso (con texto genérico, como los demás) y la actualización en vivo quedan como siguiente paso. |
| 37 | Se piden título y portada (oEmbed) solo para las 24 canciones más nuevas | La lista llega hasta 100 y no vale hacerle 100 consultas a YouTube y Spotify; las demás se ven como tarjeta sin portada y suenan igual. |
| 38 | La playlist muestra 100 y «Ver más» sube de 100 en 100 hasta 500 (`?mostrar=`), con una línea de cuántas se ven | Un tope fijo de 100 escondía canciones (p. ej. una notica vieja recién abierta) sin forma de llegar a ellas. Un enlace en la dirección, sin JavaScript, funciona con el servidor y en el iPhone. 500 es el tope de dedicatorias por espacio; más allá, lo más viejo sigue guardado pero no se muestra de una vez. `space_playlist()` acepta de 1 a 1000 porque la app pide el doble de lo que muestra. |
| 39 | Se piden al doble de filas y se recorta en JavaScript después de comprobar que cada enlace se puede incrustar | La base solo filtra por host (`youtube.com`, `open.spotify.com`…); un canal o un usuario pasa ese filtro y `parseSong` lo descarta. Sin pedir de más, esos enlaces se comerían el cupo de la página. Vista previa y Supabase pasan por las mismas funciones (`playlistRowsFor` / `playlistFromRows`). |
| 40 | Los recortes cuentan puntos de código, no unidades UTF-16 | `char_length` y `left` de PostgreSQL cuentan puntos de código; `String.length` y `slice` no, y partirían un emoji. Los mismos casos (`supabase/tests/fixtures/playlist-messages.json`) los pasan la base y `noteMessage`. Diferencia conocida: los espacios exóticos (no separación) solo los junta JavaScript. |
| 41 | Se permiten canciones repetidas y las noticas archivadas siguen en la playlist | La misma canción puede ser un recuerdo distinto cada vez (dos noticas, o una notica y una dedicatoria): no se deduplica. Archivar es un orden personal de quien escribe, no retira lo que ya se entregó. Las dos reglas tienen prueba en la base y en las unitarias. |
| 42 | El desempate de la lista es el mismo en SQL y JavaScript | `order by created_at desc, id` en la base; en JavaScript, instante al microsegundo (los ms del `Date` y los dígitos que sobran del texto) y luego `id` como texto, que ordena igual que el uuid en minúsculas. |
| 43 | Aviso emergente genérico (tabla `announcements`), con el texto solo en la base | El mensaje es personal y va dirigido a una persona: no puede estar en el código, las pruebas ni los ejemplos. La app solo lee y marca (`seen_at`, único permiso de escritura); crear y borrar queda para el SQL Editor. El enlace solo puede ser una ruta interna. |
| 44 | El aviso se carga junto con la sesión y nunca bloquea | Una consulta más en el mismo `Promise.all`, sin otra vuelta al servidor. Si falla (por ejemplo, sin la migración) se anota y la app sigue. Si no se puede marcar como visto, el diálogo se cierra igual y vuelve a salir en otra carga. |
| 45 | El aviso es un `<dialog>` modal nativo y el confeti se pinta dentro | Foco atrapado, Escape y vuelta del foco los resuelve el navegador. Un diálogo modal va en la capa superior: un lienzo en `body` quedaría debajo, por eso `OpeningEffect` admite un contenedor. Si ya hay otro diálogo abierto, espera a que se cierre. |
| 46 | La pestaña «Recuerdos» de la barra pasa a ser «Rincones», que abre una hoja con los destinos | La playlist y los vales solo aparecían al final de Inicio y de Recuerdos y no se encontraban. La barra sigue con cinco huecos y cualquier rincón queda a dos toques. La hoja se cierra al llegar a la página (mientras tanto, lo tocado se ve atenuado). |
| 47 | Cada rincón tiene su propia vista: la cajita de planes pasa a `/planes` y Recuerdos queda solo con el álbum | Al entrar a un rincón se veían cosas de otros (Recuerdos traía los planes y las tarjetas de la playlist y los vales). A esos se llega por «Rincones» o la columna lateral; las tarjetas de Inicio siguen. Los datos y las acciones no cambian. Una dirección vieja `/recuerdos#planes` abre el álbum. |

## Limitaciones del entorno de desarrollo

- **No había proyecto Supabase.** Auth, Realtime, Storage y Push con Supabase real están escritos pero **no probados en vivo**. La lógica de autorización sí se probó en PostgreSQL 16 con una réplica mínima de las funciones de Supabase.
- **WebKit no se pudo instalar** (descarga bloqueada). Las pruebas de Playwright corrieron solo en Chromium. El proyecto WebKit está listo: `PW_WEBKIT=1 npx playwright test`. Ojo: WebKit puede rechazar las cookies `secure` sobre `http://localhost`.
- **No se probó en teléfonos reales**, ni la instalación de la PWA ni la llegada de avisos.
- Las métricas de rendimiento son de laboratorio (servidor local, red y CPU simuladas), no de usuarios reales.

## Limitaciones del producto

- No hay cifrado de extremo a extremo.
- Los límites de uso por IP/correo en el servidor viven en memoria por instancia.
- Si las dos personas editan el mismo recuerdo a la vez, gana el último guardado.
- No hay modo oscuro (el papel crema es parte de la identidad; podría añadirse una versión «escritorio de noche»).
- Los adjuntos son solo imágenes (foto o dibujo); la música va como enlace.
- Borrar la cuenta borra las notas que escribió esa persona y también las que le escribieron.
- No se puede salir de un espacio dejando lo demás como está: se pausa, se oculta o se borra entre los dos.
- Si la otra persona no responde, un espacio de dos no se puede borrar; solo pausar y ocultar.
