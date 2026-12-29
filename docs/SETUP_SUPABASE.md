# Configurar Supabase

Tiempo aproximado: 20 minutos. Todo se hace una sola vez.

## 1. Crear el proyecto

1. En https://supabase.com/dashboard crea un proyecto. Región sugerida: `us-east-2` (Ohio), la que corresponde a la región de funciones de Vercel en `vercel.json` (`cle1`). Si eliges otra, cambia `regions` para que coincidan.
2. Guarda la contraseña de la base en tu gestor de contraseñas.
3. Copia a tu `.env.local` (ver `.env.example`) estos tres datos. Los dos últimos están en **Settings → API Keys**:

   | Variable | Valor en Supabase |
   | --- | --- |
   | `NEXT_PUBLIC_SUPABASE_URL` | Project URL |
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Publishable key (`sb_publishable_…`), o la antigua `anon` |
   | `SUPABASE_SERVICE_ROLE_KEY` | Secret key (`sb_secret_…`), o la antigua `service_role` |

   La clave secreta **nunca** va con prefijo `NEXT_PUBLIC_`.

## 2. Aplicar el esquema

Opción A, con la CLI:

```bash
npx supabase login
npx supabase link --project-ref TU_REF
npx supabase db push        # aplica supabase/migrations/*
```

Opción B, sin CLI: abre **SQL Editor** y ejecuta, en este orden, el contenido de cada archivo:

1. `supabase/migrations/20261210000000_noticas.sql`
2. `supabase/migrations/20261211000000_papeleria.sql`
3. `supabase/migrations/20261212000000_permisos_api.sql`
4. `supabase/migrations/20261213000000_espacios_invitaciones.sql`
5. `supabase/migrations/20261214000000_pausa_y_borrado.sql`
6. `supabase/migrations/20261215000000_editar_y_lecturas.sql`
7. `supabase/migrations/20261218000000_efectos.sql`
8. `supabase/migrations/20261221000000_dedicatorias.sql`
9. `supabase/migrations/20261221000001_avisos.sql`
10. `supabase/migrations/20261224000000_compromisos.sql`
11. `supabase/migrations/20261224000001_nosotros.sql`
12. `supabase/migrations/20261224000002_aviso_confirmacion.sql`
13. `supabase/migrations/20261224000003_nosotros_campos.sql`
14. `supabase/migrations/20261228000000_canciones_reacciones.sql`
15. `supabase/migrations/20261229000000_noticas_solo_imagen.sql`
16. `supabase/migrations/20261230000000_noticas_reacciones.sql`

No ejecutes `supabase/local-shim/`: es solo para pruebas locales y Supabase ya trae esas piezas.

Comprueba en **Storage** que existe el bucket `noticas` y que **no** es público.

### Actualizar un proyecto que ya está en uso

En este orden:

1. Ejecuta `20261213000000_espacios_invitaciones.sql` y después `20261214000000_pausa_y_borrado.sql`. La versión anterior de la app sigue funcionando con la base ya migrada. La versión nueva **no** funciona sin las dos.
1. bis. Ejecuta `20261215000000_editar_y_lecturas.sql` **antes** de publicar la versión con edición y vistos: la app lee `notes.edited_at` y `profiles.share_reads`. Con la versión anterior de la app esta migración solo cambia una cosa: una notica ya entregada deja de aceptar cambios de papel, tinta o estampilla (solo texto y enlace).
1. ter. Ejecuta `20261218000000_efectos.sql` **antes** de publicar la versión con la primera apertura y los efectos: la app lee y escribe `notes.opening_effect`, así que sin la migración no carga ni guarda noticas. La versión anterior de la app sigue funcionando con la base ya migrada.
1. quater. Ejecuta `20261221000000_dedicatorias.sql` **antes** de publicar la versión con «Nuestra playlist»: la app llama a `space_playlist()` y escribe en `dedications`, así que sin la migración la página `/playlist` no carga. Es solo aditiva (tabla nueva, índices, políticas y una función; redefine `export_my_data` para incluir las dedicatorias) y no toca ninguna fila existente. La versión anterior de la app sigue funcionando con la base ya migrada.
1. quinquies. Ejecuta `20261221000001_avisos.sql` para poder mostrar avisos emergentes (ver «Crear un aviso emergente»). Es solo aditiva (una tabla nueva). La app funciona sin ella: simplemente no muestra ningún aviso y deja un error en el registro del servidor.
1. sexies. Ejecuta `20261224000000_compromisos.sql` y **después** `20261224000001_nosotros.sql` (la segunda depende de la primera), **antes** de publicar la versión con «Compromisos» y «Nosotros»: sin ellas `/compromisos` y `/nosotros` no cargan. Son solo aditivas (dos tablas nuevas y sus funciones; redefinen `export_my_data` sin quitar nada de lo que ya devolvía) y no tocan ninguna fila, tabla ni política existente. La versión anterior de la app sigue funcionando con la base ya migrada. Cada archivo va dentro de `begin; … commit;`: si algo falla a mitad, no queda nada aplicado; pégalo entero.
1. septies. Ejecuta `20261224000002_aviso_confirmacion.sql` **antes** de publicar la versión con el aviso en dos pasos: la app lee las tres columnas nuevas y sin ellas no muestra ningún aviso (deja un error en el registro del servidor). Es solo aditiva (columnas opcionales en `announcements`) y no cambia los avisos ya creados ni los permisos.
1. octies. Ejecuta `20261224000003_nosotros_campos.sql` **antes** de publicar la versión con los apartados nuevos de «Nosotros»: sin ella la ficha abre, pero guardar cualquiera de esos campos falla. Solo redefine `is_valid_card_fields` con 14 claves más; no toca datos, tablas, políticas ni permisos, y las fichas ya guardadas siguen siendo válidas. La versión anterior de la app sigue funcionando con la base ya migrada.
1. nonies. Ejecuta `20261228000000_canciones_reacciones.sql` **justo antes** de publicar la versión con las respuestas a las canciones: sin ella la playlist abre como antes, sin reacciones, comentarios ni pendientes. Es solo aditiva (cuatro tablas nuevas y sus funciones; redefine `export_my_data` sin quitar nada de lo que ya devolvía) y no toca ninguna fila, tabla ni política existente. Lo anterior a su ejecución no aparece como pendiente; una canción dedicada entre la migración y la publicación sí. La versión anterior de la app sigue funcionando con la base ya migrada. Va dentro de `begin; … commit;`: pégalo entero.
1. decies. Ejecuta `20261229000000_noticas_solo_imagen.sql` **antes** de publicar la versión con las noticas de solo imagen: sin ella, enviar una sin texto falla y queda como borrador. Cambia la regla «una notica enviada tiene texto» por «texto o al menos una imagen»: crea el trigger `require_note_content` en `notes` y `note_attachments` y quita la restricción `notes_sent_has_content`. No toca filas, columnas, políticas ni permisos existentes. La versión anterior de la app sigue funcionando con la base ya migrada. Va dentro de `begin; … commit;`: o se aplica entera o no se aplica.
1. undecies. Ejecuta `20261230000000_noticas_reacciones.sql` **antes** de publicar la versión con las seis reacciones de las noticas: sin ella, reaccionar a una notica falla. Solo añade seis valores al tipo `reaction_kind`: no cambia ni borra filas, y las canciones siguen igual. La versión anterior de la app sigue funcionando con la base ya migrada, pero no sabe mostrar una reacción nueva: evita volver a ella después de publicar. Va dentro de `begin; … commit;`: pégalo entero.
2. Define `CRON_SECRET` en Vercel (una cadena aleatoria de 32 caracteres o más). Sin ella no se purga nada.
3. Publica el código nuevo. `vercel.json` registra la purga diaria.
4. Solo entonces activa el registro (sección 3) y publica la app de Google (sección 4.4).

Activar el registro antes de aplicar las migraciones dejaría entrar a desconocidos sin las protecciones nuevas. Tampoco conviene volver a la versión anterior de la app cuando ya haya personas con varios espacios: mezclaría sus datos.

### Crear un aviso emergente

Un aviso es una ventana que una persona concreta ve una sola vez al entrar (con confeti, salvo que pida menos movimiento). No hay pantalla para crearlos: se insertan a mano en **SQL Editor**. El texto es personal: **no lo guardes en el repositorio**.

Sustituye cada marcador `<...>`:

```sql
insert into public.announcements (user_id, title, body, link_path, link_label)
select id,
       '<TÍTULO, hasta 80 caracteres>',
       E'<PRIMERA LÍNEA>\n<SEGUNDA LÍNEA>',   -- hasta 500 en total; \n es un salto de línea
       '/playlist',                             -- ruta interna de la app, o null
       '<TEXTO DEL BOTÓN, hasta 40>'            -- o null si no hay enlace
from auth.users
where email = '<CORREO DE LA PERSONA>'
returning id, user_id;
```

Si no devuelve ninguna fila, el correo no coincide con ninguna cuenta. La persona debe tener ya su perfil (haber entrado al menos una vez). Un apóstrofo dentro del texto se escribe doble (`''`).

- El botón solo aparece si hay ruta **y** texto. La ruta solo admite minúsculas, números, `/` y `-` (nunca otra web).
- Se muestra el pendiente más nuevo. Al cerrarlo o seguir el enlace queda marcado (`seen_at`).

**Aviso en dos pasos.** Si además lleva una pregunta de confirmación, es obligatorio: no tiene botón de cerrar y no se quita con Escape ni tocando fuera. Se lee el título y el texto → «Aceptar» → la pregunta, con «Sí, acepto» y «Volver a leer» → el cierre, con el botón del enlace. Queda marcado (`seen_at`) al pulsar «Sí, acepto»; si no se puede guardar, lo dice, deja reintentar y ofrece «Cerrar por ahora» (vuelve a salir en otra carga). Los botones están en el código y no llevan género; todo lo demás sale de la base. **Créalo después de publicar el código**: la versión anterior lo mostraría como un aviso normal, que se cierra sin confirmar y queda visto.

```sql
insert into public.announcements (user_id, title, body, link_path, link_label, confirm_question, closing_title, closing_body)
select id,
       '<TÍTULO, hasta 80 caracteres>',
       E'<PRIMERA LÍNEA>\n<SEGUNDA LÍNEA>',   -- hasta 500 en total
       '/compromisos',                          -- ruta interna de la app, o null
       '<TEXTO DEL BOTÓN, hasta 40>',           -- o null si no hay enlace
       '<PREGUNTA DE CONFIRMACIÓN, hasta 200>', -- null = aviso normal
       '<TÍTULO DEL CIERRE, hasta 80>',         -- o null: dice «Listo»
       E'<CIERRE, hasta 500>'                   -- o null
from auth.users
where email = '<CORREO DE LA PERSONA>'
returning id, user_id;
```

- Para comprobarlo antes, crea uno con tu propio correo. Para volver a mostrarlo: `update public.announcements set seen_at = null where id = '<ID>';`
- Para retirarlo: `delete from public.announcements where id = '<ID>';`

## 3. Abrir el registro

Cualquiera puede crear una cuenta con Google, pero una cuenta nueva no ve nada: solo puede crear su espacio o usar una invitación.

**Authentication → Sign In / Providers**:

- Activa **Allow new users to sign up**.
- Deja **desactivado** **Allow anonymous sign-ins**, siempre. Una cuenta anónima tiene el rol `authenticated` y podría crear espacios y subir archivos sin identificarse.
- Deja activo **Google** (sección 4). Desactiva los demás proveedores, incluido **Email**, salvo que uses el código por correo (sección 5).
- **Confirm email**: activado.

## 4. Entrar con Google

La primera vez que alguien entra con Google se crea su cuenta, con el nombre de su perfil de Google (se puede cambiar en Perfil). Si ya existe una cuenta con el mismo correo, Supabase las vincula.

En los ejemplos, `TU_REF` es la referencia de tu proyecto de Supabase y `TU-APP` el dominio de tu app.

### 4.1 Crear el cliente OAuth en Google

1. En https://console.cloud.google.com crea un proyecto o elige uno.
2. Abre **Google Auth Platform** y completa los datos básicos (nombre de la app y correo de contacto). En **Audience** elige **External**.
3. Mientras la app esté en modo **Testing**, solo entran los correos agregados en **Test users**. Para abrir el registro hay que publicarla (sección 4.4).
4. En **Data Access** bastan los permisos básicos: `openid`, `.../auth/userinfo.email` y `.../auth/userinfo.profile`.
5. En **Clients → Create client** elige el tipo **Web application**.
6. En **Authorized redirect URIs** agrega la dirección de Supabase, no la de la app:

   ```text
   https://TU_REF.supabase.co/auth/v1/callback
   ```

7. Copia el **Client ID** y el **Client secret**.

### 4.2 Activar el proveedor en Supabase

**Authentication → Sign In / Providers → Google**: actívalo, pega el Client ID y el Client secret, y guarda. Estos valores viven solo en Supabase: la app no necesita variables nuevas.

### 4.3 Autorizar las direcciones de la app

**Authentication → URL Configuration**:

- `Site URL`: la URL de Vercel (`https://TU-APP.vercel.app`).
- `Redirect URLs`: el callback de cada dirección desde la que se vaya a entrar:

  ```text
  https://TU-APP.vercel.app/auth/callback
  http://localhost:3000/auth/callback
  ```

Si falta una dirección, Supabase devuelve a la persona a `Site URL` y la sesión no se crea. Si usas un dominio propio, agrega también su callback.

### 4.4 Publicar la app de Google

En **Google Auth Platform → Audience** pulsa **Publish app** para pasar de **Testing** a **In production**. Con los permisos básicos de la sección 4.1 Google no suele exigir verificación. Si agregas logotipo o permisos sensibles, puede pedirla, junto con una página de política de privacidad.

## 5. Correo con código (opcional)

Está oculto por defecto. Para mostrarlo, define `NEXT_PUBLIC_EMAIL_LOGIN=1` en el entorno, vuelve a publicar y activa el proveedor **Email**. Solo sirve para cuentas que ya existen y necesita un SMTP propio.

La app pide un código de 6 dígitos (funciona mejor que un enlace mágico dentro de la app instalada en iPhone).

**Authentication → Email Templates → Magic Link**: el cuerpo debe incluir `{{ .Token }}`. Ejemplo:

```html
<p>Tu código para entrar a Noticas es:</p>
<p style="font-size:28px;letter-spacing:6px"><strong>{{ .Token }}</strong></p>
<p>Vence en unos minutos. Si no lo pediste, ignora este correo.</p>
```

Asunto sugerido: `Tu código de Noticas`.

Recomendado: configura SMTP propio en **Project Settings → Auth → SMTP** (Resend, Postmark…). El SMTP de prueba de Supabase tiene un límite muy bajo de correos por hora.

## 6. Espacios e invitaciones

No hace falta ningún paso manual: quien entra sin espacio elige **Crear mi espacio** o **Tengo un código**. La invitación (enlace y código) sirve una sola vez, vence en 7 días y crear otra anula la anterior.

Opcional, para crear dos cuentas y su espacio por adelantado, desde tu computador, con `.env.local` lleno:

```bash
node --env-file=.env.local scripts/setup-space.mjs ivan@correo.com "Iván" laura@correo.com "Laura"
```

Crea las dos cuentas confirmadas, el espacio y las dos membresías. Si ya comparten un espacio no hace nada. Un tercer intento de agregar a alguien falla en la base. Para entrar con Google, usa aquí el correo de la cuenta de Google de cada persona.

## 7. Notificaciones

```bash
node scripts/generate-vapid.mjs
```

Copia las dos claves a `.env.local` y a Vercel, con `VAPID_SUBJECT=mailto:tu-correo`.

## 8. Tareas programadas

### 8.1 Purga de lo que ya cumplió su plazo

`vercel.json` llama una vez al día a `/api/cron/purge`, que borra los espacios y las cuentas cuyos 7 días pasaron, con sus archivos. Vercel envía solo el `CRON_SECRET` definido en el proyecto. Repetirla no hace daño. Para comprobarla a mano:

```bash
curl -H "Authorization: Bearer TU_CRON_SECRET" https://TU-APP.vercel.app/api/cron/purge
```

Responde `ok: true` y cuántas cosas borró. Un código 500 indica que algo quedó pendiente y se reintentará.

### 8.2 Avisos de sorpresas programadas

Las notas programadas se **desbloquean solas** a su hora (lo decide la base). Lo que necesita un cron es el **aviso push**.

Este cron no está en `vercel.json`, porque el plan Hobby de Vercel solo permite tareas diarias. Usa `pg_cron` + `pg_net` en Supabase (**Database → Extensions**, activa ambas) y, cuando ya tengas la URL de Vercel, ejecuta en SQL Editor:

```sql
select cron.schedule(
  'noticas-avisos',
  '*/5 * * * *',
  $$ select net.http_get(
       url := 'https://TU-APP.vercel.app/api/cron/deliver',
       headers := jsonb_build_object('Authorization', 'Bearer TU_CRON_SECRET')
     ) $$
);
```

Guarda el `CRON_SECRET` en Vault si prefieres no dejarlo en texto dentro del job.

## 9. Comprobar

Con el despliegue listo:

1. Entra con una cuenta que ya tenía espacio: debe llegar a Inicio.
2. Entra con una cuenta de Google nueva: debe ver «Empecemos».
3. Crea un espacio, envía la invitación y acéptala desde otro teléfono.
4. Con una persona en dos espacios, comprueba que cada uno muestra solo lo suyo.
5. Crea un recuerdo con foto y quítalo. Las políticas nuevas exigen que Storage registre quién subió el archivo y cuentan sus archivos; esto solo se comprueba contra Supabase real.
6. Envía una notica con un dibujo.
7. Pausa un espacio, comprueba que la otra persona lo ve y que no puede enviar ni subir fotos; quita la pausa.
8. Llama a la purga a mano (sección 8.1). Con una cuenta de prueba, programa su borrado, adelanta `purge_after` en la tabla `account_deletions` y vuelve a llamarla: la cuenta y sus archivos deben desaparecer.

Sigue la lista «Verificación en Supabase» de `TEST_REPORT.md`. Esa verificación no se pudo hacer durante el desarrollo porque no había un proyecto disponible.
