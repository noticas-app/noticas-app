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
   | `CRON_SECRET` | cadena aleatoria de 32+ caracteres (*Sensitive*) |

   **No** definas `NOTICAS_PREVIEW` en Vercel. (En producción la vista previa no se activa aunque la definas.)
4. Deploy.
5. En Supabase → **Authentication → URL Configuration**, pon la URL final como `Site URL` y agrega `https://TU-APP.vercel.app/auth/callback` en `Redirect URLs` (ver `docs/SETUP_SUPABASE.md`, sección 4).
6. Si usas un dominio propio, agrégalo en Vercel → Domains. Web Push en iPhone necesita HTTPS (Vercel lo da).
7. Cron: ver `docs/SETUP_SUPABASE.md`, paso 8.

## Después de publicar

- Entra con los dos correos, uno en cada teléfono.
- Activa los avisos en Perfil (en iPhone, primero instala la app; ver `INSTALL_MOBILE.md`).
- Haz la lista «Verificación en Supabase» de `TEST_REPORT.md`.
- Opcional: Vercel Speed Insights da LCP/INP reales de los dos teléfonos sin recopilar contenido. No está activado por defecto para no añadir terceros; si lo activas, actualiza la CSP en `next.config.ts`.
