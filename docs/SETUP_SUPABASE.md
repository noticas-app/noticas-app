# Configurar Supabase

Tiempo aproximado: 20 minutos. Todo se hace una sola vez.

## 1. Crear el proyecto

1. En https://supabase.com/dashboard crea un proyecto. Región sugerida: la más cercana a Colombia disponible (por ejemplo `us-east-1`).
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

No ejecutes `supabase/local-shim/`: es solo para pruebas locales y Supabase ya trae esas piezas.

Comprueba en **Storage** que existe el bucket `noticas` y que **no** es público.

## 3. Cerrar el registro

**Authentication → Sign In / Providers**:

- Desactiva **Allow new users to sign up**. Debe seguir desactivado también con Google.
- Deja activos solo **Email** y **Google** (sección 4). Desactiva los demás proveedores.
- **Confirm email**: activado.

## 4. Entrar con Google

Google no crea cuentas: entra solo quien ya tiene una cuenta creada en la sección 6 con **el mismo correo** de su cuenta de Google. Supabase vincula ambas por ese correo. Cualquier otra cuenta de Google ve un mensaje de que no está invitada.

En los ejemplos, `TU_REF` es la referencia de tu proyecto de Supabase y `TU-APP` el dominio de tu app.

### 4.1 Crear el cliente OAuth en Google

1. En https://console.cloud.google.com crea un proyecto o elige uno.
2. Abre **Google Auth Platform** y completa los datos básicos (nombre de la app y correo de contacto). En **Audience** elige **External**.
3. Mientras la app esté en modo **Testing**, agrega en **Test users** los correos de las dos personas.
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

## 5. Correo con código

La app pide un código de 6 dígitos (funciona mejor que un enlace mágico dentro de la app instalada en iPhone).

**Authentication → Email Templates → Magic Link**: el cuerpo debe incluir `{{ .Token }}`. Ejemplo:

```html
<p>Tu código para entrar a Noticas es:</p>
<p style="font-size:28px;letter-spacing:6px"><strong>{{ .Token }}</strong></p>
<p>Vence en unos minutos. Si no lo pediste, ignora este correo.</p>
```

Asunto sugerido: `Tu código de Noticas`.

Recomendado: configura SMTP propio en **Project Settings → Auth → SMTP** (Resend, Postmark…). El SMTP de prueba de Supabase tiene un límite muy bajo de correos por hora.

## 6. Invitar a Iván y Laura

Desde tu computador, con `.env.local` lleno:

```bash
node --env-file=.env.local scripts/setup-space.mjs ivan@correo.com "Iván" laura@correo.com "Laura"
```

Crea las dos cuentas confirmadas, el espacio y las dos membresías. Un tercer intento de agregar a alguien falla en la base. Para entrar con Google, usa aquí el correo de la cuenta de Google de cada persona.

## 7. Notificaciones

```bash
node scripts/generate-vapid.mjs
```

Copia las dos claves a `.env.local` y a Vercel, con `VAPID_SUBJECT=mailto:tu-correo`.

## 8. Avisos de sorpresas programadas

Las notas programadas se **desbloquean solas** a su hora (lo decide la base). Lo que necesita un cron es el **aviso push**.

`vercel.json` no define ningún cron, porque el plan Hobby de Vercel solo permite uno al día y el despliegue fallaría. Usa `pg_cron` + `pg_net` en Supabase (**Database → Extensions**, activa ambas) y, cuando ya tengas la URL de Vercel, ejecuta en SQL Editor:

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

Con el despliegue listo, prueba «Continuar con Google» con una cuenta invitada (debe llegar a Inicio) y con otra que no lo esté (debe ver el mensaje de que no está invitada).

Sigue la lista «Verificación en Supabase» de `TEST_REPORT.md`. Esa verificación no se pudo hacer durante el desarrollo porque no había un proyecto disponible.
