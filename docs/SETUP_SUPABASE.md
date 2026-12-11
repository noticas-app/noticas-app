# Configurar Supabase

Tiempo aproximado: 20 minutos. Todo se hace una sola vez.

## 1. Crear el proyecto

1. En https://supabase.com/dashboard crea un proyecto. Región sugerida: la más cercana a Colombia disponible (por ejemplo `us-east-1`).
2. Guarda la contraseña de la base en tu gestor de contraseñas.
3. En **Project Settings → API** copia `Project URL`, `anon public` y `service_role` a tu `.env.local` (ver `.env.example`). La `service_role` **nunca** va con prefijo `NEXT_PUBLIC_`.

## 2. Aplicar el esquema

Opción A, con la CLI:

```bash
npx supabase login
npx supabase link --project-ref TU_REF
npx supabase db push        # aplica supabase/migrations/*
```

Opción B, sin CLI: abre **SQL Editor**, pega el contenido de `supabase/migrations/20261210000000_noticas.sql` y ejecútalo.

No ejecutes `supabase/local-shim/`: es solo para pruebas locales y Supabase ya trae esas piezas.

Comprueba en **Storage** que existe el bucket `noticas` y que **no** es público.

## 3. Cerrar el registro

**Authentication → Sign In / Providers**:

- Desactiva **Allow new users to sign up**.
- Deja activo **Email**. Desactiva los demás proveedores.
- **Confirm email**: activado.

## 4. Correo con código

La app pide un código de 6 dígitos (funciona mejor que un enlace mágico dentro de la app instalada en iPhone).

**Authentication → Email Templates → Magic Link**: el cuerpo debe incluir `{{ .Token }}`. Ejemplo:

```html
<p>Tu código para entrar a Noticas es:</p>
<p style="font-size:28px;letter-spacing:6px"><strong>{{ .Token }}</strong></p>
<p>Vence en unos minutos. Si no lo pediste, ignora este correo.</p>
```

Asunto sugerido: `Tu código de Noticas`.

Recomendado: configura SMTP propio en **Project Settings → Auth → SMTP** (Resend, Postmark…). El SMTP de prueba de Supabase tiene un límite muy bajo de correos por hora.

**Authentication → URL Configuration**: `Site URL` = la URL de Vercel.

## 5. Invitar a Iván y Laura

Desde tu computador, con `.env.local` lleno:

```bash
node --env-file=.env.local scripts/setup-space.mjs ivan@correo.com "Iván" laura@correo.com "Laura"
```

Crea las dos cuentas confirmadas, el espacio y las dos membresías. Un tercer intento de agregar a alguien falla en la base.

## 6. Notificaciones

```bash
node scripts/generate-vapid.mjs
```

Copia las dos claves a `.env.local` y a Vercel, con `VAPID_SUBJECT=mailto:tu-correo`.

## 7. Avisos de sorpresas programadas

Las notas programadas se **desbloquean solas** a su hora (lo decide la base). Lo que necesita un cron es el **aviso push**. Elige una opción:

- **Vercel Pro**: el `vercel.json` incluido llama `/api/cron/deliver` cada 5 minutos. Vercel envía `Authorization: Bearer $CRON_SECRET` automáticamente si defines `CRON_SECRET`.
- **Vercel Hobby** (cron solo una vez al día): borra la entrada de `vercel.json` y usa `pg_cron` + `pg_net` en Supabase (**Database → Extensions**, activa ambas) y luego en SQL Editor:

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

## 8. Comprobar

Sigue la lista «Verificación en Supabase» de `TEST_REPORT.md`. Esa verificación no se pudo hacer durante el desarrollo porque no había un proyecto disponible.
