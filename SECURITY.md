# Seguridad y privacidad

Noticas guarda cosas íntimas de dos personas. El objetivo es que **solo Iván y Laura** puedan leer su espacio, que nadie (ni el otro) vea lo que todavía no debe ver, y que la app no se convierta en una herramienta de vigilancia entre ellos.

## Lo que la app NO hace

- **No hay cifrado de extremo a extremo.** Las notas se guardan cifradas en reposo por Supabase y viajan por HTTPS, pero el proveedor (y quien administre el proyecto con la clave `service_role`) técnicamente podría leerlas. No se afirma lo contrario en ningún texto de la app.
- No registra ubicación, actividad en línea, «última vez», confirmaciones de lectura, contadores de reacciones ni métricas de comportamiento.
- No usa analítica ni reporte de errores de terceros. Los logs del servidor nunca incluyen el contenido de las notas, solo códigos de error.
- No importa historial de WhatsApp. Los datos de prueba son frases neutras inventadas.

## Acceso

| Control | Dónde |
| --- | --- |
| Registro público desactivado | Supabase Auth (paso manual, ver `docs/SETUP_SUPABASE.md`) y `shouldCreateUser: false` en el login |
| Solo por invitación | `scripts/setup-space.mjs` crea las cuentas con la clave de servicio |
| Máximo 2 personas por espacio y 1 espacio por persona | Trigger `enforce_space_capacity` + `unique(user_id)` |
| Sin enumeración de cuentas | El login responde igual exista o no el correo |
| Límite de intentos | 5 códigos por correo cada 15 min (app) + límites propios de Supabase Auth |
| Cuenta sin espacio | Ve «sin acceso» y no puede leer nada |

## Autorización (en la base de datos, no en el frontend)

- **RLS activada en todas las tablas.** El rol `anon` no tiene ningún privilegio.
- Cada consulta del usuario usa su propia sesión; la RLS decide.
- Notas: el autor ve las suyas; el destinatario solo ve notas **enviadas** cuyo `delivered_at` ya pasó.
- `delivered_at` lo calcula un trigger; no hay permiso de UPDATE sobre esa columna, ni sobre `author_id`, `space_id` o `notified_at`.
- El trigger impide cambiar el autor, el espacio o el destinatario después de enviar, volver a borrador, y escribir a alguien de otro espacio.
- Lecturas (`note_reads`) y favoritos: privados de cada persona. El autor no sabe si su nota fue leída o guardada.
- Reacciones: solo el destinatario, una por nota.
- Recuerdos y planes: los dos miembros del espacio.
- Exportación (`export_my_data`) con `security invoker`: obedece la RLS.

- Firma: solo la persona edita la suya (`profiles.signature_path`, con `check` de formato y largo). La copia que lleva cada notica la pone un trigger `SECURITY DEFINER` al enviar; el valor que mande el cliente se ignora.
- Vales: los ven quien regala y quien recibe. Solo quien recibe puede cambiar `status` (y solo esa columna), una vez. Quien regala puede retirarlo mientras no se haya usado. Límite de 20 por hora.

**Verificado:** 21 pruebas en `supabase/tests/rls.test.mjs` contra PostgreSQL 16, incluyendo: persona externa no ve nada; destinatario no lee una nota programada antes de tiempo (ni sus adjuntos en Storage); no puede adelantar `delivered_at`; tercer miembro rechazado; no hay confirmaciones de lectura; `anon` sin acceso.

## Archivos

- Bucket `noticas` **privado**, 8 MB, solo JPEG/PNG/WebP.
- Rutas `notes/<espacio>/<nota>/…` y `memories/<espacio>/…`. Las políticas de Storage consultan la tabla `notes`, así que heredan la regla de entrega programada.
- Acceso por **URL firmadas de 10 minutos**.
- El servidor comprueba la firma binaria (bytes mágicos) además del tipo declarado. El cliente reduce las fotos a 1600 px y las recodifica a JPEG, lo que también elimina metadatos EXIF (incluida la ubicación) en la mayoría de navegadores. Los dibujos se envían como PNG.

## Contenido

- React escapa todo el texto; no se usa `dangerouslySetInnerHTML` con contenido de usuario.
- Texto limpiado de caracteres de control y de dirección bidi.
- Enlaces de música: solo `https://` de Spotify, Apple Music, YouTube, Deezer y SoundCloud; se abren con `rel="noopener noreferrer"`.
- Cabeceras: CSP estricta (sin orígenes de terceros salvo Supabase), `frame-ancestors 'none'`, `nosniff`, `Referrer-Policy: same-origin`, `Permissions-Policy` que niega cámara, micrófono y geolocalización.

## Límites de uso

| Qué | Límite | Dónde |
| --- | --- | --- |
| Notas | 30 por minuto | Trigger en la base (global) |
| «Pensé en ti» | 1 cada 10 min | Trigger en la base (global) |
| Códigos de acceso | 5 cada 15 min | Memoria del servidor (por instancia) |
| Reacciones, recuerdos, etc. | ventana deslizante | Memoria del servidor (por instancia) |

Los límites en memoria se reinician con cada instancia de Vercel. Para dos personas es suficiente; si se quisiera un límite estricto global, habría que moverlos a una tabla o a Upstash.

## Claves

- `SUPABASE_SERVICE_ROLE_KEY`, `VAPID_PRIVATE_KEY` y `CRON_SECRET` solo existen en el servidor (módulos marcados `server-only`).
- El repositorio no contiene secretos; `.env.example` solo tiene nombres.
- El cron exige `Authorization: Bearer <CRON_SECRET>` comparado en tiempo constante.

## Preferencias sensoriales

La cookie `noticas_sentidos` guarda solo preferencias de interfaz (movimiento, sonido, vibración, ambiente, decoración, vista y vales). No contiene contenido, identificadores ni actividad. No es `httpOnly` porque no es sensible. Los sonidos se sintetizan en el dispositivo: no se descargan audios ni se graba nada.

## Notificaciones

El texto de los avisos nunca incluye el contenido de una nota: «Te dejaron una notica», «Una pequeña sorpresa ya se puede abrir», etc. Así nada íntimo aparece en la pantalla bloqueada. El enlace del aviso solo puede abrir rutas del mismo origen.

## Dispositivo

- El service worker no guarda páginas ni respuestas de API: solo estáticos públicos.
- Los borradores sin enviar quedan en `localStorage` de ese dispositivo y se borran al enviar o al cerrar sesión. Quien tenga el teléfono desbloqueado podría verlos.
- Las cookies de sesión son `httpOnly`, `secure` y `sameSite=lax` (las gestiona `@supabase/ssr`).

## Control de los datos

- **Exportar**: Perfil → «Descargar mis datos» (JSON con todo lo que la persona puede ver).
- **Borrar cuenta**: Perfil → escribir «borrar». Elimina las fotos que subió y su usuario; en cascada sus notas, reacciones, favoritos, recuerdos, planes y suscripciones. Las notas que la otra persona escribió quedan con ella.

## Pendientes conocidos

- Las políticas y triggers se probaron en PostgreSQL 16 con una réplica mínima de las funciones de Supabase (`supabase/local-shim`), **no en un proyecto Supabase real**. Hay que repetir las pruebas manuales de `TEST_REPORT.md` → «Verificación en Supabase».
- Supabase Realtime aplica RLS a `postgres_changes`, pero no se pudo comprobar en vivo.
- No hay protección contra alguien con acceso físico al teléfono desbloqueado (no hay PIN propio de la app).
