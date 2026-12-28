# Arquitectura

## Vista general

```
Navegador (PWA)
  ├─ Server Components (páginas)  ──┐
  ├─ Client Components (editor, lectura, gestos, Realtime)
  └─ Service Worker (solo estáticos, push)
                                   │ Server Actions (validación zod)
                                   ▼
                     lib/data/Repo (interfaz)
                     ├─ SupabaseRepo  → Supabase con la sesión del usuario (RLS)
                     └─ PreviewRepo   → memoria, solo desarrollo/QA
                                   │
Supabase: Postgres + RLS + triggers · Auth (Google; código por correo opcional) · Storage privado · Realtime
```

- **Next.js 16 App Router**, TypeScript estricto. Todo es dinámico y privado: `cacheComponents` desactivado.
- **Server Components** para leer datos; **Client Components** solo donde hay interacción (editor, lector, navegación, toasts, Realtime, perfil).
- **Escrituras** por Server Actions (`app/actions.ts`): validan con zod, sanean texto, comprueban la firma real de las imágenes y llaman al repositorio. Nunca confían en el cliente.
- **`proxy.ts`** (antes middleware) refresca la sesión de Supabase y envía al login a quien no tiene sesión.
- **Repositorio** (`lib/data/repo.ts`): una interfaz, dos implementaciones. `SupabaseRepo` usa el cliente con la sesión del usuario, así que **toda consulta pasa por la RLS**. El `service_role` solo se usa en servidor para enviar push y para las tareas programadas (avisos y purga).

## Estructura

```
app/
  page.tsx, Welcome.tsx        bienvenida (papel que se despliega la primera vez)
  entrar/                      entrada con Google (código por correo opcional)
  empezar/                     crear un espacio o usar un código
  invitacion/[code]            recuerda el código del enlace (no une a nadie)
  unirme/                      confirmación de la invitación
  sin-acceso/                  ruta antigua; redirige a empezar
  (app)/layout.tsx             exige sesión + espacio; selector, shell, Realtime, toasts
  (app)/ir                     destino de avisos de otro espacio
  (app)/inicio                 tablero
  (app)/escribir               editor
  (app)/notica/[id]            lectura, reacciones, favoritos
  (app)/noticas                recibidas, enviadas, sobres, borradores, archivo
  (app)/guardadas              «Cositas que quiero guardar»
  (app)/recuerdos              el álbum de recuerdos
  (app)/planes                 «Cajita de planes»
  (app)/playlist               «Nuestra playlist»: canciones dedicadas y las de las noticas
  (app)/compromisos            acuerdos que una persona propone y la otra firma
  (app)/nosotros               la ficha de cada persona (gustos, tallas, fechas…)
  (app)/perfil                 nombre, lectura, avisos, instalar, exportar, pausar y borrar
  api/export                   descarga de datos personales (JSON)
  api/cron/deliver             avisos de sorpresas (CRON_SECRET)
  api/cron/purge               borra lo que cumplió su plazo, una vez al día (CRON_SECRET)
  api/space                    espacio activo, para no refrescar una pestaña atrasada
  api/preview/*                solo vista previa
components/                    papel, sobre, iconos, logo, shell, toasts, Realtime
lib/                           tipos, validación, fechas (America/Bogota), push, datos
supabase/migrations/           esquema, RLS, storage, Realtime
supabase/tests/                pruebas de autorización contra Postgres
supabase/local-shim/           superficie mínima de Supabase para pruebas locales
tests/e2e/                     Playwright
public/                        manifest, sw.js, offline.html, iconos
```

## Modelo de datos

Basado en el modelo orientativo del brief, con estos ajustes:

| Cambio | Por qué |
| --- | --- |
| Varias filas de `space_members` por persona; `spaces.kind` y `paired_at` | Varios espacios de dos. `paired_at` impide reinvitar donde ya hubo dos personas. |
| Tabla `space_invitations` sin acceso directo | Solo el hash del código; se usa con `create_invitation`, `preview_invitation` y `accept_invitation`. |
| Trigger de capacidad (máx. 2) con `FOR UPDATE` | Evita carreras al unirse. |
| `notes.delivered_at` lo calcula un trigger | El cliente no puede adelantar una entrega. Si `scheduled_at` es futuro, la nota queda sellada hasta entonces. |
| `notes.paper_style`, `envelope_title`, `music_url`, `author_archived_at`, `notified_at` | Estilo de papel, sobres «Abre cuando…», enlace (cualquier https; el nombre `music_url` es una deuda), archivo personal y control de avisos. |
| Tabla `note_reads` (no en el brief) | Distinguir nuevas de abiertas para quien recibe. El remitente no puede leerla; solo ve un visto discreto a través de `note_read_status()` y únicamente si las dos personas lo permiten (`profiles.share_reads`). |
| `notes.edited_at` | La pone el trigger cuando cambia el texto o el enlace de una notica ya entregada; el cliente no puede escribirla. |
| `notes.opening_effect` | Efecto de la primera apertura (`ninguno`, `confeti`, `escarcha`, `petalos`), elegido por quien escribe. Como el papel, el trigger no deja cambiarlo después de entregada. |
| `note_reactions` única por (nota, persona) | Una reacción por persona, cambiable. Solo quien recibe reacciona. Sin contadores. |
| Tabla `nudges` («Pensé en ti») | Límite de uno cada 10 min. Quien lo recibe ve cuántas veces fue (hoy y en total); no hay lista ni historial en la interfaz. |
| `memories` con `note_id`, `anecdote`, `song_url`, `photo_path` | Un recuerdo puede nacer de una notica. |
| `push_subscriptions` con `p256dh`/`auth` separados | Validación por columna. |
| `notification_preferences.thinking_of_you` en `false` | «Pensé en ti» es opt-in. |
| Funciones `sealed_notes(espacio)` y `export_my_data(espacio)` | Ver sobres sin contenido; exportación respetando RLS. |
| Tabla `dedications` (espacio, autor, enlace, mensaje de hasta 140) y función `space_playlist(espacio, límite)` | «Nuestra playlist». Las dedicatorias son de las dos personas desde que se guardan; las canciones de noticas no se copian: `space_playlist()` (`security invoker`) junta las dos fuentes en una sola consulta y aplica ahí quién ve qué. |
| Tablas `song_feedback`, `song_listens`, `playlist_visits`, `playlist_news_baseline`; funciones `set_song_reaction`, `set_song_comment`, `mark_song_heard`, `heard_songs`, `song_responses`, `playlist_news`, `mark_playlist_seen`, `my_song_feedback` | Reacciones, comentario corto, «ya la escuchó» y novedades de la playlist. El cliente solo tiene SELECT; todo se escribe con las funciones. |

| Tabla `commitments` y funciones `propose_commitment`, `edit_commitment`, `withdraw_commitment`, `request_commitment_change`, `sign_commitment` | «Compromisos». El cliente solo tiene SELECT; todo cambio pasa por las funciones. |
| Tabla `profile_cards` y función `save_profile_card` | «Nosotros». Una ficha por (espacio, persona), atada a `space_members` en cascada; cada quien escribe la suya. |

Restricciones: longitudes máximas, `https://` en enlaces, autor ≠ destinatario, texto o al menos una imagen al enviar (no es un `check` sino el trigger `require_note_content`, sobre `notes` y `note_attachments`; una imagen cuenta solo si su archivo está en Storage), título obligatorio en sobres. Índices para recibidas, enviadas, favoritos, adjuntos y avisos pendientes.

## Nuestra playlist

`/playlist` junta dos fuentes, de la más nueva a la más vieja. Muestra 100 y «Ver más» (un enlace `?mostrar=200`, renderizado en el servidor, sin JavaScript) sube de 100 en 100 hasta 500; si hay más, la página lo dice («Mostrando las 100 canciones más nuevas»):

1. **Dedicatorias** (`dedications`): un enlace de YouTube o Spotify y un mensaje opcional. Las ven las dos personas al instante; solo quien la dedicó puede quitarla y nadie las edita.
2. **Canciones de noticas** (`notes.music_url`): solo YouTube y Spotify, de noticas **entregadas** (ni borradores ni programadas) y que quien mira ya puede ver: las que escribió, o las recibidas que **ya abrió** (`note_reads`). Una recibida sin abrir no adelanta su canción ni su texto. Sale el inicio del texto (140 caracteres) y un enlace a la notica; no se quita desde la playlist.

La lista se calcula en el servidor y en las dos implementaciones del repositorio con la misma regla: `space_playlist(espacio, límite)` en SQL para Supabase (límite de 1 a 1000) y `lib/playlist.ts` (`notePlaylistEntries`, `playlistRowsFor`) para la vista previa. Los dos repositorios piden el doble de lo que se muestra (`playlistFetchSize`, acotado a 1000) y pasan las filas por `playlistFromRows`, que descarta lo que no se puede incrustar (un canal de YouTube, por ejemplo, pasa el filtro de host de la base pero no es una canción), ordena y recorta a lo pedido; así esos enlaces no se comen el cupo y `more` dice si hay canciones más viejas. Los recortes cuentan puntos de código (como `char_length`/`left`) y el desempate es el mismo en SQL y JavaScript: instante al microsegundo y luego `id`. La interfaz no decide nada de privacidad. Escribir pasa por `dedicateSongAction`/`deleteDedicationAction` (zod en `dedicationSchema`: del texto pegado se queda con el primer enlace, solo YouTube o Spotify, se guarda la dirección canónica) y por la RLS. No hay aviso push ni Realtime para las dedicatorias (pendiente).

### Respuestas a las canciones

Debajo de cada canción (de las dos fuentes) cada persona puede dejar **una reacción y un comentario de hasta 140 caracteres**, y cambiarlos o quitarlos. `components/SongPreview.tsx` solo crea el reproductor al tocar; si la canción es de la otra persona, ese toque llama `mark_song_heard()` y quien la puso ve «ya la escuchó». La playlist pide todo de una vez con `song_responses(espacio, ids)`; si falla, las canciones se ven igual, sin esa parte. Solo se puede leer o escribir sobre una canción que quien llama ve en la playlist (la misma regla de `space_playlist()`), y en pausa se lee pero no se escribe. No hay aviso push ni Realtime para las respuestas.

**Cómo se llega:** desde cualquier pantalla, con la pestaña «Rincones» de la barra inferior, que abre una hoja (`components/CornersSheet.tsx`) con Compromisos, Nosotros, la playlist, los vales (si están encendidos en Perfil), la cajita de planes, Recuerdos y Guardadas. En escritorio esos destinos van directos en la columna lateral. Cada uno tiene su propia vista (la cajita de planes en `/planes`; Recuerdos es solo el álbum) y los «rinconcitos» de Inicio siguen ahí.

## Compromisos

Un acuerdo tiene dos estados: **pendiente** (`signed_at` nulo) y **sellado**.

1. Cualquiera de las dos personas propone (título de hasta 80, detalle opcional de hasta 1000). Hace falta pareja. Límites: 30 por hora y persona, 500 por espacio.
2. Mientras está pendiente, quien propuso puede cambiarlo (sube `revision` y borra el pedido de cambio) o retirarlo. La otra persona puede pedir un cambio (hasta 280; sube `request_revision`) o firmar. `edit_commitment` exige las dos versiones que se estaban viendo.
3. `sign_commitment(id, revision)` bloquea la fila, comprueba que la versión sea la que se estaba viendo y fija `signed_by`, `signed_at` y los dos nombres. Si el texto cambió, falla y la pantalla muestra el nuevo.
4. Sellado, el trigger `commitments_keep_sealed` rechaza cualquier UPDATE o DELETE directo. Solo pasan las cascadas: borrar el espacio, o dejar en nulo `proposed_by`/`signed_by` al borrarse una cuenta.

Lo que espera algo de cada persona (firmar o atender un cambio pedido) se muestra como se explica en «Tienes pendiente». Lo que se está escribiendo se guarda con `lib/drafts.ts` hasta enviarlo o cancelar.

## Tienes pendiente

Lo pendiente se deriva en cada lectura (`lib/pending.ts`), así que desaparece solo al resolverlo. La excepción es la playlist: se guarda la última visita (`playlist_visits`) y lo nuevo desaparece al visitarla.

| Fila en Inicio | De dónde sale | Se limpia al |
| --- | --- | --- |
| Noticas sin abrir | Recibidas en el espacio activo, ya entregadas (una programada no cuenta) y sin lectura propia en `note_reads`. Un sobre «Abre cuando…» solo cuenta si tenía fecha y ya llegó. Se revisan las 500 más nuevas. | Abrirla |
| Compromisos por firmar | Pendientes que propuso la otra persona y sin pedido de cambio abierto | Firmar o pedir un cambio |
| Cambios pedidos | Pendientes propios con `change_request` | Editar o retirar |
| Canciones nuevas | Dedicatorias de la otra persona posteriores a la última visita (y a la migración). Las canciones de noticas no cuentan: ya cuenta la notica sin abrir | Visitar la playlist |
| Respuestas a tus canciones | Reacción o comentario de la otra persona a una canción propia, posterior a la última visita. Escuchar no cuenta | Visitar la playlist |

Los compromisos solo cuentan con pareja y sin pausa; su suma es el número de «Compromisos», y las canciones y respuestas nuevas, el de «Nuestra playlist» (`playlist_news()`); «Rincones» lleva los dos. La playlist marca la visita desde el navegador, una vez a la vista (`mark_playlist_seen()`, con la hora de la lectura). `getPending()` (`lib/pending-server.ts`) hace las consultas en paralelo y las comparte entre el layout y la página de una misma petición; si una falla, no se muestra esa parte.

El layout no se repinta al navegar entre páginas. Las acciones propias llaman `revalidatePath("/", "layout")`, y además Inicio, Compromisos y la playlist le pasan al shell el número que acaban de leer (`SyncPending`; manda la lectura más nueva). Lo que proponga la otra persona se ve al abrir Inicio o Compromisos, o al volver a la app: `commitments` no está en Realtime.

## «Pensé en ti»: cuentas

Inicio muestra cuántas veces lo mandó la pareja desde la medianoche de Bogotá (`startOfDayInBogota`) y Recuerdos el total en el espacio. Son consultas de solo cuenta (`countNudges`): sin pareja, en cero o si fallan no se muestra nada.

## Nosotros

`/nosotros` abre la ficha de la otra persona y `?ver=mia` la propia. La lista de campos y sus límites vive en `lib/card.ts`, repetida como `check` en la base (`is_valid_card_fields`, `is_valid_card_extras`); un campo nuevo pide una migración que redefina `is_valid_card_fields` sin quitar claves (la última es `20261224000003_nosotros_campos.sql`). Se edita por grupos en una hoja: cada formulario recuerda lo que mostraba al abrirse, envía solo los campos que cambiaron respecto de eso y `save_profile_card()` (`security invoker`) los mezcla; un valor vacío quita el campo. Los datos propios van con su punto de partida y se funden a tres bandas (`merge_card_extras`, y `mergeExtras` en `lib/card.ts`). El borrador, con ese punto de partida, queda en `localStorage` hasta guardar o cancelar.

## Avisos emergentes

`announcements` guarda ventanas que una persona ve una vez; el texto vive solo en la base. Con `confirm_question`, `components/AnnouncementDialog.tsx` la vuelve obligatoria y en dos pasos (leer, confirmar) y muestra un cierre (`closing_title`, `closing_body`) después de marcarla vista.

## Espacio activo

La RLS permite ver todos los espacios propios, así que la app acota **cada lectura y escritura** al espacio activo. La preferencia vive en la cookie `noticas_espacio` y se valida siempre contra las membresías. Las escrituras llevan además el espacio que la persona estaba viendo: si cambió en otra pestaña, se rechazan. Una notica o un aviso de otro espacio pide cambiar antes de mostrarse.

## Pausa y borrado

`space_pauses`, `space_hidden`, `space_deletions` y `account_deletions` solo se escriben con funciones `SECURITY DEFINER`. Un espacio está en pausa si alguien puso la suya o si la cuenta de alguien está por borrarse; un trigger en cada tabla de contenido rechaza las escrituras. La purga (`lib/purge.ts`) llama a `purge_due_space()` y `purge_due_account()`, que borran las filas y anotan las carpetas en `storage_purges` en la misma transacción; los archivos se borran después y se reintentan.

## Notas programadas

1. El autor elige un preajuste («Para cuando despiertes» 6:30, «Para mañana» 9:00, «Para cuando termine tu día» 21:00) o fecha y hora. Todo en hora de Colombia (UTC−5 fijo, sin horario de verano).
2. El trigger fija `delivered_at`.
3. La política `notes_select` solo deja leer al destinatario si `delivered_at <= now()`. Antes de eso la nota **no existe** para él (tampoco por Realtime, Storage ni la exportación).
4. `sealed_notes()` devuelve solo id, autor, tipo, color y hora para dibujar el sobre.
5. El cliente programa un refresco a esa hora; el cron `/api/cron/deliver` envía el aviso push.

## Primera apertura

No hay estado nuevo: una notica está cerrada si quien mira la recibe y todavía no tiene su lectura en `note_reads` (`lib/opening.ts`).

1. Los dos repositorios entregan las noticas cerradas sin texto, enlace, firma ni fotos (`sealUnopened`), también como extracto de una respuesta o un recuerdo. No se consultan adjuntos ni metadatos del enlace.
2. `ClosedNote` dibuja el sello, el doblez o el sobre. Un toque llama a `openNoteAction`, que guarda la lectura (ahí nace el «visto»); el servidor responde en la misma petición con la notica completa.
3. El efecto (`OpeningEffect`, un canvas propio de unos 2 s, sin dependencias ni red) solo se monta en esa primera apertura. Con menos movimiento no hay sello que se parte, desdoblado ni partículas.

Abrir tiene un plazo de 12 s: si el contenido no llega, vuelve a verse cerrada y se puede tocar de nuevo (una navegación descarta la acción colgada, que Next si no dejaría en cola por delante del reintento).

Las sorpresas programadas usan `Countdown`: el primer pintado parte de la hora del servidor y sigue con el reloj local corregido contra ella (`lib/clock.ts`). Al llegar a cero pide a `LiveUpdates` que vuelva a consultar el tablero, y sigue insistiendo cada medio minuto mientras la tarjeta esté en pantalla.

## Tiempo real

`LiveUpdates` se suscribe con Supabase Realtime a inserciones y cambios en `notes` (filtrado por destinatario), `note_reactions` y `nudges`. Realtime aplica la RLS. Al recibir un evento refresca la vista del servidor. En la vista previa, consulta una marca de versión cada 2 s.

## PWA

Manifest, iconos (192, 512, maskable, Apple), service worker y página sin conexión. El service worker **solo** guarda en caché `/_next/static` (archivos con hash), iconos y `offline.html`. Nunca páginas ni API. Los borradores sin enviar viven en `localStorage` del dispositivo y se borran al enviar o al cerrar sesión.

## Decisiones

Ver `docs/DECISIONS.md`.
