# Seguridad y privacidad

Noticas guarda cosas íntimas. El objetivo es que **solo las dos personas de cada espacio** puedan leerlo, que nadie (ni la otra) vea lo que todavía no debe ver, que nada pase de un espacio a otro y que la app no se convierta en una herramienta de vigilancia.

## Lo que la app NO hace

- **No hay cifrado de extremo a extremo.** Las notas se guardan cifradas en reposo por Supabase y viajan por HTTPS, pero el proveedor (y quien administre el proyecto con la clave `service_role`) técnicamente podría leerlas. No se afirma lo contrario en ningún texto de la app.
- No registra ubicación, actividad en línea, «última vez», contadores de reacciones ni métricas de comportamiento. Sí cuenta los «Pensé en ti»: quien los recibe ve cuántas veces la otra persona los mandó (hoy y en total). La cuenta sale de lo que ya se guardaba con cada toque, y la interfaz no muestra la lista ni las horas de cada uno. Aparte de eso, lo único parecido es un visto discreto: quien escribe una notica puede ver si la otra persona la abrió y cuándo, siempre que **las dos** lo permitan (Perfil → «Que vean cuando leo sus noticas», activado por defecto). No hay «en línea», ni «escribiendo», ni conteo de veces.
- No usa analítica ni reporte de errores de terceros. Los logs del servidor nunca incluyen el contenido de las notas, solo códigos de error.
- No importa historial de WhatsApp. Los datos de prueba son frases neutras inventadas.

## Acceso

| Control | Dónde |
| --- | --- |
| Registro abierto con Google | Supabase Auth (paso manual, ver `docs/SETUP_SUPABASE.md`) |
| Cuenta sin espacio | Solo puede crear un espacio o usar una invitación; no lee datos de nadie |
| Entrar a un espacio ajeno | Solo con una invitación, aceptada con un botón (nunca al abrir el enlace) |
| Máximo 2 personas por espacio | Trigger `enforce_space_capacity`, que bloquea la fila del espacio |
| Máximo 10 espacios por persona | `create_space()` y `accept_invitation()` |
| Inicios de sesión anónimos | Deben estar desactivados en Supabase: una cuenta anónima tiene el rol `authenticated` y podría usar todo lo que usa una cuenta con Google |
| Entrada por correo (oculta por defecto) | Nunca crea cuentas (`shouldCreateUser: false`) y responde igual exista o no el correo |

## Invitaciones

- Código de 12 caracteres sin letras ambiguas (60 bits), generado en la base. Solo se guarda su **hash**.
- La tabla `space_invitations` no es accesible para usuarios: se crea, consulta y acepta con funciones `SECURITY DEFINER` con `search_path` vacío. `anon` no puede ejecutar ninguna.
- Un solo uso (con bloqueo de fila), vence en 7 días, crear otra anula la anterior, 20 por hora y persona. Un espacio que ya fue de dos no admite más.
- El enlace lleva el código en la ruta, así que puede quedar en registros del servidor y en el historial. Quien tenga el enlace antes que la persona invitada puede usarlo: conviene enviarlo solo a ella.
- Mientras la persona inicia sesión, el código se guarda en una cookie `httpOnly` de una hora.

## Autorización (en la base de datos, no en el frontend)

- **RLS activada en todas las tablas.** El rol `anon` no tiene ningún privilegio.
- Cada política comprueba la membresía en el espacio **de esa fila**. Una persona en dos espacios no puede enlazar, copiar ni mover datos de uno a otro (destinatario, respuesta, recuerdo, rutas de archivos, vales, «pensé en ti»). Los perfiles solo se ven entre quienes comparten un espacio.
- La app además acota cada lectura y escritura al espacio activo, que se valida contra las membresías.
- Cada consulta del usuario usa su propia sesión; la RLS decide.
- Notas: el autor ve las suyas; el destinatario solo ve notas **enviadas** cuyo `delivered_at` ya pasó.
- `delivered_at` lo calcula un trigger; no hay permiso de UPDATE sobre esa columna, ni sobre `author_id`, `space_id` o `notified_at`.
- El trigger impide cambiar el autor, el espacio o el destinatario después de enviar, volver a borrador, y escribir a alguien de otro espacio.
- Favoritos: privados de cada persona. El autor no sabe si su nota fue guardada.
- Lecturas (`note_reads`): la tabla sigue siendo privada de quien lee; el remitente no puede consultarla. Lo único que se abre es la función `SECURITY DEFINER` `note_read_status(uuid[])`, que solo contesta sobre noticas **escritas por quien llama**, ya entregadas, solo con la lectura de la otra persona, y solo si las dos tienen `profiles.share_reads` activado (apagarlo es de dos vías: quien no comparte tampoco ve). Cada lectura guarda en `note_reads.shared` lo que valía el interruptor **en el momento de leer** (lo fija un trigger, junto con `read_at`; el cliente no puede falsearlos ni cambiarlos): volver a encenderlo no destapa lo que se leyó mientras estaba apagado. Límite conocido: `profiles_select` deja que quien comparte espacio lea el perfil de la otra persona, así que puede **notar que el interruptor está apagado**. Lo que se garantiza es que no ve **cuándo** lees, no que no sepa que lo apagaste. `anon` no puede ejecutarla.
- Editar: quien escribió una notica puede cambiar su texto y su enlace después de entregada; el trigger rechaza cambiar cualquier otra columna de una notica entregada. `edited_at` solo lo pone la base (el cliente no tiene permiso de UPDATE sobre esa columna) y la otra persona ve una marca «editada». En un espacio en pausa no se edita (`guard_paused_space`).
- Reacciones: solo el destinatario, una por nota. Las noticas y las canciones ofrecen las mismas seis. El tipo `reaction_kind` conserva además las cinco anteriores, para seguir leyendo las ya guardadas; que no se puedan elegir de nuevo lo comprueba la validación del servidor, no la base.
- Recuerdos y planes: los dos miembros del espacio.
- Exportación (`export_my_data`) con `security invoker`: obedece la RLS. Lo recibido que todavía no se ha abierto sale sin texto, enlace ni firma.
- Efecto de apertura (`notes.opening_effect`): lista cerrada por `check`; una notica entregada no lo cambia.
- Dedicatorias (`dedications`): las ven los dos miembros del espacio y nadie más; solo se inserta como miembro y como uno mismo (`author_id = auth.uid()`; un trigger `SECURITY DEFINER` lo vuelve a comprobar y fija la hora), solo el autor borra y no hay UPDATE. El enlace lo restringe un `check` a https de YouTube o Spotify, sin espacios ni caracteres de control, y el mensaje a 1-140 caracteres. Límites: 30 por hora y persona y 500 por espacio (con bloqueo, como las demás cuotas). En pausa no se crea ni se quita (`guard_paused_space` y política restrictiva). `anon` no tiene ningún privilegio. Se borran con el espacio y con la cuenta de su autor (la clave foránea es en cascada; no bloquea la purga).
- Playlist (`space_playlist()`, `security invoker`): corre con la RLS de quien llama y suma a las dedicatorias solo las canciones de noticas ya entregadas (`status = 'sent'` y `delivered_at <= now()`) que quien llama escribió o que recibió y **ya abrió** (existe su fila en `note_reads`). Nunca borradores, programadas ni recibidas sin abrir. Sin sesión no devuelve nada; el límite se acota a 1-1000 (la app pide hasta el doble de lo que muestra, máximo 500); `anon` no puede ejecutarla. `export_my_data` incluye las dedicatorias propias y conserva la ocultación de lo recibido sin abrir.
- Respuestas a las canciones (`song_feedback`, `song_listens`, `playlist_visits`): el cliente solo tiene SELECT; escribir pasa por funciones `SECURITY DEFINER` que comprueban que quien llama vea esa canción en ese espacio (una dedicatoria del espacio, o la canción de una notica entregada que escribió o ya abrió) y que no haya pausa. La fila es siempre de `auth.uid()`: una reacción y un comentario (1-140) por persona y canción, así que el volumen queda acotado por el número de canciones (la app además limita a 300 cambios por hora). Las reacciones y comentarios los leen las dos personas, pero en una notica sin abrir no se leen. Las escuchas las lee solo quien escuchó; quien puso la canción se entera por `heard_songs()` y, en las de noticas, solo si las dos comparten sus lecturas. Se borran en cascada con la dedicatoria, la notica, la cuenta y el espacio. `export_my_data` incluye las propias, también las que la RLS ya no muestra porque la notica cambió de canción (`my_song_feedback()`, solo las de `auth.uid()`). `anon` no tiene ningún privilegio.

- Compromisos (`commitments`): los leen los dos miembros del espacio. El cliente no tiene INSERT, UPDATE ni DELETE; todo pasa por funciones `SECURITY DEFINER` que comprueban membresía, pausa y papel: solo quien propuso cambia o retira lo pendiente, solo la otra persona firma o pide un cambio, y nadie firma lo propio (también lo impide un `check`). La hora de la firma, la firmante y los nombres los pone la base. La firma exige la versión que se estaba viendo, y editar exige además el número de pedido de cambio que se veía. Una vez firmado, un trigger rechaza cambiarlo o borrarlo, incluso con `service_role`. `TRUNCATE` está revocado (también a `service_role`) y otro trigger lo impide incluso en cascada desde `spaces`.
- Cuándo desaparece un compromiso sellado: **solo** cuando se borra el espacio completo (las dos personas lo aprobaron y pasaron los 7 días, o quedaba una sola y lo pidió) o cuando ya no queda ninguna cuenta en él. Pausar, ocultar o que una persona borre su cuenta no lo quita. Quien administre la base puede desactivar el trigger o borrar tablas; contra eso no hay garantía.
- Nosotros (`profile_cards`): la ficha la leen los miembros de ese espacio y la escribe solo su dueña (RLS). Depende de la membresía en cascada, así que quien ya no es miembro no deja ficha visible allí. Claves, largos y cantidad de datos propios los limita un `check`. Guarda datos personales (fecha de nacimiento, tallas, alergias, miedos, recuerdos…): no sale de ese espacio ni va en avisos. El borrador sin guardar queda en `localStorage` del dispositivo. Un formulario atrasado solo envía lo que cambió y los datos propios se funden en la base, así que no revierte lo guardado desde otro lado. `service_role` tampoco puede hacer `TRUNCATE` de esta tabla.
- Avisos emergentes (`announcements`): cada persona lee solo los suyos y solo puede escribir `seen_at`; crearlos y borrarlos es cosa de quien administra la base. La confirmación en dos pasos es una cortesía de la interfaz, no una firma: no deja más constancia que `seen_at`, y la propia cuenta podría marcarlo llamando a la API.
- Firma: solo la persona edita la suya (`profiles.signature_path`, con `check` de formato y largo). La copia que lleva cada notica la pone un trigger `SECURITY DEFINER` al enviar; el valor que mande el cliente se ignora.
- Vales: los ven quien regala y quien recibe. Solo quien recibe puede cambiar `status` (y solo esa columna), una vez. Quien regala puede retirarlo mientras no se haya usado. Límite de 20 por hora.
- Unirse: el formulario envía el código que se estaba mostrando y el servidor lo vuelve a validar; abrir otro enlace en otra pestaña no cambia a qué espacio se entra.

**Verificado:** 188 pruebas en `supabase/tests/` contra PostgreSQL, incluyendo: persona externa no ve nada; destinatario no lee una nota programada antes de tiempo (ni sus adjuntos en Storage); no puede adelantar `delivered_at`; tercer miembro rechazado; `note_reads` ilegible para el cliente y el visto solo por `note_read_status` (solo la autora, solo si ambas personas lo comparten, y la hora y el permiso de cada lectura los fija la base al leer); edición de una notica entregada limitada a texto y enlace, con `edited_at` fijado por el servidor y bloqueada en pausa; `anon` sin acceso; aislamiento entre dos espacios de la misma persona; invitaciones de un solo uso, vencidas, revocadas y concurrentes; cuotas; la actualización desde las tres primeras migraciones sin perder datos; pausa, borrado entre dos, plazos y purga; en compromisos, que ni la pareja ni alguien de fuera puedan editar, borrar, firmar lo propio o falsear la firma, y que firmar falle si el texto cambió; en las fichas, que nadie escriba la de otra persona; en las noticas de solo imagen, que ninguna quede enviada sin texto ni imagen (al enviar, al borrar el texto, al quitar el adjunto o con dos cambios a la vez); que añadir las reacciones nuevas no cambie ninguna fila y las anteriores sigan, también en las canciones. Además, 152 pruebas en `tests/unit/` con un cliente falso (acotación al espacio activo, avisos, purga de archivos, secreto del cron, noticas sin abrir, playlist y dedicatorias, compromisos y fichas, guardados a medias sin borrar ni duplicar imágenes, y quitar imágenes solo de un borrador propio).

## Noticas recibidas sin abrir

Hasta que la persona la abre, el servidor de la app no le envía el texto, el enlace, la firma ni las fotos, en ninguna pantalla. Sí envía lo que hace falta para dibujarla cerrada: quién la dejó, cuándo, papel, color, estampilla, efecto y, en los sobres, el título.

**Es una sorpresa, no un control de acceso.** A diferencia de las programadas, una notica ya entregada **sí** la puede leer su destinatario según la RLS. Con conocimientos técnicos y su propia sesión podría consultarla directo a la API de Supabase, y los avisos de Realtime (`postgres_changes`) llevan la fila completa a su navegador aunque la app no la muestre. Ninguna de las dos cosas marca la notica como vista.

## Pausa y borrado

- Cualquiera de las dos personas puede pausar. Mientras haya alguna pausa no se crea, envía, cambia ni borra nada en ese espacio (notas, reacciones, «pensé en ti», vales, recuerdos, planes, archivos, invitaciones) y no salen avisos; todo se sigue leyendo. Lo imponen triggers y políticas restrictivas, no la interfaz.
- Cada quien quita solo su pausa. Lo programado que no había llegado vuelve a los borradores de su autor y no se envía solo.
- Borrar un espacio de dos necesita el pedido de una persona y la aprobación de la otra; con una sola persona basta la suya. En ambos casos hay 7 días en los que se puede cancelar. Las tablas no admiten escrituras directas: solo las funciones.
- Borrar la cuenta se programa a 7 días; mientras tanto sus espacios están en pausa y puede cancelarlo.
- La purga (`/api/cron/purge`, una vez al día) vuelve a comprobar la fecha y el consentimiento bajo bloqueo, así que una cancelación confirmada antes gana. El borrado ocurre entre el momento en que vence y unas 24 horas después. Los archivos se anotan en la misma transacción y se reintentan si Storage falla.
- Una URL firmada emitida antes sigue sirviendo hasta que venza (10 minutos).

## Archivos

- Bucket `noticas` **privado**, 8 MB, solo JPEG/PNG/WebP.
- Rutas `notes/<espacio>/<nota>/…` y `memories/<espacio>/…`. Las políticas de Storage consultan la tabla `notes`, así que heredan la regla de entrega programada.
- Acceso por **URL firmadas de 10 minutos**.
- Máximo 300 archivos por persona, cuenten o no en una notica o recuerdo (política y trigger en `storage.objects`). Cada quien puede borrar sus archivos que no estén en uso; los de otra persona no se pueden reclamar ni borrar.
- El servidor comprueba la firma binaria (bytes mágicos) además del tipo declarado. El cliente reduce las fotos a 1600 px y las recodifica a JPEG, lo que también elimina metadatos EXIF (incluida la ubicación) en la mayoría de navegadores. Los dibujos se envían como PNG.

## Contenido

- React escapa todo el texto; no se usa `dangerouslySetInnerHTML` con contenido de usuario.
- Texto limpiado de caracteres de control y de dirección bidi.
- Enlaces: una notica puede llevar cualquier enlace `https://` (canción, TikTok, Instagram, lo que sea). Un único validador estricto (`lib/link.ts`, usado por el esquema Zod y por los formularios) exige: `https`, 500 caracteres como máximo, sin credenciales (`usuario@`), sin puerto, sin espacios ni caracteres de control o de dirección bidi ni `\`, y un nombre de host con punto que no sea una IP, `localhost` ni `*.local`/`*.internal`/`*.lan`. La columna sigue llamándose `music_url` (deuda de nombre, ver `docs/DECISIONS.md`); la base solo exige `^https://` y 500 caracteres, así que no hay migración.
- Riesgo de suplantación (phishing): con el registro abierto, alguien puede mandar un enlace a una cuenta ajena. Mitigación: la tarjeta muestra siempre el host real completo (`URL.hostname`; un dominio internacional aparece como `xn--…`, nunca como letras que imiten otro), SIN recortarlo (se parte en varias líneas, para que un subdominio larguísimo no esconda el dominio real) y con su dominio (las dos o tres últimas etiquetas) resaltado; la ruta se muestra tal como está guardada, sin decodificar y sin caracteres de control o bidi; nunca se abre sola, el botón «Abrir enlace» abre una pestaña nueva con `rel="noopener noreferrer nofollow"` y el enlace va directo al destino: no hay redirecciones a través de nuestro servidor. Los acortadores (t.co, fb.watch, pin.it, spotify.link…) no tienen nombre amable. Los hosts no reconocidos llevan el aviso «Enlace externo: se abre fuera de Noticas».
- Los enlaces que no son de reproductor (Instagram incluido) no se consultan desde el servidor ni desde el navegador: sin favicon, sin OpenGraph, sin petición al sitio enlazado hasta que la persona toca «Abrir enlace». No se incrustan.
- Cabeceras: CSP estricta, `frame-ancestors 'none'`, `nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy` que niega cámara, micrófono y geolocalización. Los únicos orígenes de terceros son el proyecto de Supabase y, solo para reproducir una canción o un TikTok, los tres marcos de `frame-src`: `https://www.youtube-nocookie.com`, `https://open.spotify.com` y `https://www.tiktok.com`.
- Canciones (YouTube y Spotify): el enlace se analiza de forma estricta (https, sin credenciales ni puerto, host de una lista cerrada) y la dirección del reproductor y la consulta oEmbed se arman solo con el tipo y el id validados, nunca con el host escrito por la persona (`lib/song.ts`). Título, autor y portada los consulta el servidor por oEmbed (3 s de tiempo, caché de un día, sin redirecciones, tamaño máximo, solo texto validado); la portada solo se acepta de los hosts de `images.remotePatterns` y la sirve `/_next/image`, así que el navegador no habla con YouTube ni con Spotify hasta que la persona toca «Reproducir». Ese `<iframe>` lleva `sandbox`, `allow` mínimo y `referrerpolicy="strict-origin-when-cross-origin"`: YouTube falla (error 153) sin Referer, y la política del sitio sigue siendo `no-referrer`, relajada solo para ese marco. `Permissions-Policy` delega `autoplay`, `encrypted-media`, `fullscreen`, `picture-in-picture` y `clipboard-write` únicamente a esos tres orígenes.
- TikTok: se reconocen `tiktok.com/@usuario/video/<id>` (también `www.` y `m.`) y los enlaces cortos `tiktok.com/t/<código>`, `vm.tiktok.com/<código>` y `vt.tiktok.com/<código>`. El reproductor (`https://www.tiktok.com/player/v1/<id>`) se arma solo con el id validado y se crea al tocar «Reproducir», con el mismo `sandbox`, `referrerpolicy` y `allow` mínimo que los otros. No hay portada de TikTok (no se amplía `images.remotePatterns`). Un enlace corto lo resuelve el servidor con UNA petición a un host fijo (`vm.tiktok.com`, `vt.tiktok.com` o `www.tiktok.com`) y `redirect: "manual"`: lee `Location`, se queda solo con su origen y su ruta (la búsqueda de seguimiento se descarta), la analiza con el mismo analizador estricto y solo acepta un video de tiktok.com; nunca sigue la redirección a otro host y el código se valida con una expresión estricta. Tiene 2 s de tiempo y solo se guarda en caché (un día) un video resuelto: cualquier otra respuesta (403, captcha, 429, 5xx, tiempo agotado, forma rara) lanza para que no se almacene y la tarjeta queda como enlace (`lib/tiktok-short.ts`).
- `/_next/image` no pide sesión (la usa el navegador de cualquiera). Para limitar su abuso y la cuota del plan, `next.config.ts` deja pasar solo los hosts y rutas de las portadas, unos pocos anchos, una sola calidad y un caché largo.

## Límites de uso

| Qué | Límite | Dónde |
| --- | --- | --- |
| Notas | 30 por minuto | Trigger en la base (la hora la pone el servidor) |
| «Pensé en ti» | 1 cada 10 min por persona destinataria | Trigger en la base (la hora la pone el servidor) |
| Invitaciones | 20 por hora y persona | `create_invitation()` |
| Vales | 20 por hora | Trigger en la base y memoria del servidor |
| Archivos | 300 por persona, 8 MB cada uno | Storage |
| Recuerdos / planes | 500 / 200 por espacio | Trigger en la base |
| Canciones dedicadas | 30 por hora y persona, 500 por espacio | Trigger en la base (y memoria del servidor: 30 por hora) |
| Suscripciones push | 10 por persona (rota la más antigua) | Trigger en la base |
| Compromisos | 30 propuestas por hora y persona, 500 por espacio | `propose_commitment()` (y memoria del servidor) |
| Ficha de «Nosotros» | 80 o 300 caracteres por campo, 10 datos propios | `check` en la base |
| Avisos por notica | uno al entregarla y uno por la primera reacción | `notified_at`, `reaction_notified_at` |
| Pedir / verificar código por correo | 5 / 10 cada 15 min | Memoria del servidor (por instancia) |

Reacciones, recuerdos y planes **no tienen límite por tiempo**; solo los topes de arriba. Los límites en memoria se reinician con cada instancia de Vercel. No hay límite al número de cuentas ni de espacios que se creen en total: con 300 archivos de 8 MB, una sola cuenta puede ocupar unos 2,4 GB, más que el plan gratuito de Supabase. Conviene vigilar el uso al abrir el registro.

## Claves

- `SUPABASE_SERVICE_ROLE_KEY`, `VAPID_PRIVATE_KEY` y `CRON_SECRET` solo existen en el servidor (módulos marcados `server-only`).
- El repositorio no contiene secretos; `.env.example` solo tiene nombres.
- Las dos tareas programadas exigen `Authorization: Bearer <CRON_SECRET>` comparado en tiempo constante; sin la variable definida responden 401 siempre.

## Preferencias sensoriales

La cookie `noticas_sentidos` guarda solo preferencias de interfaz (movimiento, sonido, vibración, ambiente, decoración, vista y vales). No contiene contenido, identificadores ni actividad. No es `httpOnly` porque no es sensible. Los sonidos se sintetizan en el dispositivo: no se descargan audios ni se graba nada.

## Notificaciones

El texto de los avisos nunca incluye el contenido de una nota: «Te dejaron una notica», «Una pequeña sorpresa ya se puede abrir», etc. Así nada íntimo aparece en la pantalla bloqueada. El enlace del aviso solo puede abrir rutas del mismo origen.

El servidor solo envía a los servicios de push de Chrome, Firefox, Apple y Windows, por `https` y en el puerto por defecto (lo comprueban la base y el servidor), con un tiempo límite de 5 segundos.

## Dispositivo

- El service worker no guarda páginas ni respuestas de API: solo estáticos públicos.
- Los borradores sin enviar (notas, compromisos a medias y la ficha) quedan en `localStorage` de ese dispositivo y se borran al enviar o al cerrar sesión desde cualquier botón de la app. Si la sesión caduca o se cierra desde otro dispositivo, siguen ahí. Quien tenga el teléfono desbloqueado podría verlos.
- Las cookies de sesión de Supabase son `secure` en producción y `sameSite=lax`, pero **no** `httpOnly`: el cliente del navegador las necesita (Realtime y el flujo PKCE de Google). La protección contra su robo es la CSP y no insertar HTML de usuarios.
- Las cookies del espacio activo y de la invitación pendiente sí son `httpOnly`.

## Control de los datos

- **Exportar**: Perfil → «Descargar mis datos» (JSON del espacio activo; en cada espacio se descarga por separado).
- **Borrar cuenta**: Perfil (o la bienvenida, sin espacio) → escribir «borrar». A los 7 días se eliminan el usuario y, en cascada, las notas que escribió **y las que le escribieron** con sus archivos, reacciones, favoritos, vales y suscripciones, además de los espacios en los que no quede nadie. Los recuerdos (con sus fotos) y planes de espacios compartidos quedan, sin autor. Los compromisos sellados quedan para la otra persona **con los dos nombres**; las propuestas sin firmar de la cuenta borrada se quitan y su ficha de «Nosotros» se borra. En un espacio compartido pueden quedar archivos suyos que nunca llegaron a usarse.

## Pendientes conocidos

- Las políticas y triggers se probaron en PostgreSQL con una réplica mínima de las funciones de Supabase (`supabase/local-shim`), **no en un proyecto Supabase real**. Hay que repetir las pruebas manuales de `TEST_REPORT.md` → «Verificación en Supabase».
- Supabase Realtime aplica RLS a `postgres_changes`, pero no se pudo comprobar en vivo.
- Falta comprobar en Supabase real: el trigger y las políticas sobre `storage.objects`, y que `purge_due_account()` pueda borrar en `auth.users` (si no puede, la purga falla sin borrar nada).
- No se puede salir de un espacio sin borrarlo ni bloquear a alguien. La pausa es lo más parecido.
- Las dedicatorias y las respuestas a las canciones no envían aviso push ni se actualizan en vivo (Realtime): la otra persona las ve al abrir Inicio o la playlist. Queda para una siguiente entrega.
- La playlist con una canción de una notica que su autora archivó la sigue mostrando (archivar es un orden personal, no un retiro).
- No hay protección contra alguien con acceso físico al teléfono desbloqueado (no hay PIN propio de la app).
