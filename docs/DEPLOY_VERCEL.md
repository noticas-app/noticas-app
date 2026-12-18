# Publicar en Vercel

1. Sube el proyecto a un repositorio **privado** de GitHub (el `.gitignore` ya excluye `.env*` salvo `.env.example`).
2. En https://vercel.com/new importa el repositorio. Framework: Next.js (se detecta solo).
3. **Environment Variables** (Production y Preview):

   | Variable | Valor |
   | --- | --- |
   | `NEXT_PUBLIC_SUPABASE_URL` | Project URL |
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | anon public |
   | `SUPABASE_SERVICE_ROLE_KEY` | service_role (marcar como *Sensitive*) |
   | `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | clave pública VAPID |
   | `VAPID_PRIVATE_KEY` | clave privada VAPID (*Sensitive*) |
   | `VAPID_SUBJECT` | `mailto:tu-correo` |
   | `CRON_SECRET` | **obligatoria**; cadena aleatoria de 32+ caracteres (*Sensitive*). Sin ella no se purga ni se avisa |
   | `NEXT_PUBLIC_EMAIL_LOGIN` | opcional; `1` muestra también la entrada con código por correo |

   **No** definas `NOTICAS_PREVIEW` en Vercel. (En producción la vista previa no se activa aunque la definas.)
4. Antes de publicar una actualización, aplica las migraciones que falten (ver `docs/SETUP_SUPABASE.md`). Después, Deploy.
5. En Supabase → **Authentication → URL Configuration**, pon la URL final como `Site URL` y agrega `https://TU-APP.vercel.app/auth/callback` en `Redirect URLs` (ver `docs/SETUP_SUPABASE.md`, sección 4).
6. Si usas un dominio propio, agrégalo en Vercel → Domains. Web Push en iPhone necesita HTTPS (Vercel lo da).
7. Tareas programadas: la purga diaria ya está en `vercel.json` (revisa **Settings → Cron Jobs**). Los avisos de sorpresas se configuran aparte. Ver `docs/SETUP_SUPABASE.md`, paso 8.
8. Región: `vercel.json` fija las funciones en `cle1` (Cleveland), junto a la base en `us-east-2` (Ohio). Cada pantalla hace varias consultas seguidas, así que la distancia entre ambas se nota. Si tu proyecto de Supabase está en otra región, cambia `regions`.

## Después de publicar

- Entra con Google en cada teléfono; si todavía no comparten espacio, crea uno y envía la invitación.
- Activa los avisos en Perfil (en iPhone, primero instala la app; ver `INSTALL_MOBILE.md`).
- Haz la lista «Verificación en Supabase» de `TEST_REPORT.md`.
- Opcional: Vercel Speed Insights da LCP/INP reales de los dos teléfonos sin recopilar contenido. No está activado por defecto para no añadir terceros; si lo activas, actualiza la CSP en `next.config.ts`.
