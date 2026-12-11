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
Supabase: Postgres + RLS + triggers · Auth (OTP por correo) · Storage privado · Realtime
```

- **Next.js 16 App Router**, TypeScript estricto. Todo es dinámico y privado: `cacheComponents` desactivado.
- **Server Components** para leer datos; **Client Components** solo donde hay interacción (editor, lector, navegación, toasts, Realtime, perfil).
- **Escrituras** por Server Actions (`app/actions.ts`): validan con zod, sanean texto, comprueban la firma real de las imágenes y llaman al repositorio. Nunca confían en el cliente.
- **`proxy.ts`** (antes middleware) refresca la sesión de Supabase y envía al login a quien no tiene sesión.
- **Repositorio** (`lib/data/repo.ts`): una interfaz, dos implementaciones. `SupabaseRepo` usa el cliente con la sesión del usuario, así que **toda consulta pasa por la RLS**. El `service_role` solo se usa en servidor para enviar push, para el cron y para borrar una cuenta.

## Estructura

```
app/
  page.tsx, Welcome.tsx        bienvenida (papel que se despliega la primera vez)
  entrar/                      login con código de un solo uso
  sin-acceso/                  cuenta sin espacio
  (app)/layout.tsx             exige sesión + espacio; shell, Realtime, toasts
  (app)/inicio                 tablero
  (app)/escribir               editor
  (app)/notica/[id]            lectura, reacciones, favoritos
  (app)/noticas                recibidas, enviadas, sobres, borradores, archivo
  (app)/guardadas              «Cositas que quiero guardar»
  (app)/recuerdos              recuerdos + cajita de planes
  (app)/perfil                 nombre, lectura, avisos, instalar, exportar, borrar
  api/export                   descarga de datos personales (JSON)
  api/cron/deliver             avisos de sorpresas (CRON_SECRET)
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
| `space_members.user_id` único | Cada persona pertenece a un solo espacio. Simplifica `my_space_id()` y toda la RLS. |
| Trigger de capacidad (máx. 2) con `FOR UPDATE` | Evita carreras al invitar. |
| `notes.delivered_at` lo calcula un trigger | El cliente no puede adelantar una entrega. Si `scheduled_at` es futuro, la nota queda sellada hasta entonces. |
| `notes.paper_style`, `envelope_title`, `music_url`, `author_archived_at`, `notified_at` | Estilo de papel, sobres «Abre cuando…», canción, archivo personal y control de avisos. |
| Tabla `note_reads` (no en el brief) | Distinguir nuevas de abiertas **solo para quien recibe**. El remitente no puede leerla: no hay confirmaciones de lectura. |
| `note_reactions` única por (nota, persona) | Una reacción por persona, cambiable. Solo quien recibe reacciona. Sin contadores. |
| Tabla `nudges` («Pensé en ti») | Límite de uno cada 10 min; sin estadísticas en la interfaz. |
| `memories` con `note_id`, `anecdote`, `song_url`, `photo_path` | Un recuerdo puede nacer de una notica. |
| `push_subscriptions` con `p256dh`/`auth` separados | Validación por columna. |
| `notification_preferences.thinking_of_you` en `false` | «Pensé en ti» es opt-in. |
| Funciones `sealed_notes()` y `export_my_data()` | Ver sobres sin contenido; exportación respetando RLS. |

Restricciones: longitudes máximas, `https://` en enlaces, autor ≠ destinatario, contenido obligatorio al enviar, título obligatorio en sobres. Índices para recibidas, enviadas, favoritos, adjuntos y avisos pendientes.

## Notas programadas

1. El autor elige un preajuste («Para cuando despiertes» 6:30, «Para mañana» 9:00, «Para cuando termine tu día» 21:00) o fecha y hora. Todo en hora de Colombia (UTC−5 fijo, sin horario de verano).
2. El trigger fija `delivered_at`.
3. La política `notes_select` solo deja leer al destinatario si `delivered_at <= now()`. Antes de eso la nota **no existe** para él (tampoco por Realtime, Storage ni la exportación).
4. `sealed_notes()` devuelve solo id, autor, tipo, color y hora para dibujar el sobre.
5. El cliente programa un refresco a esa hora; el cron `/api/cron/deliver` envía el aviso push.

## Tiempo real

`LiveUpdates` se suscribe con Supabase Realtime a inserciones y cambios en `notes` (filtrado por destinatario), `note_reactions` y `nudges`. Realtime aplica la RLS. Al recibir un evento refresca la vista del servidor. En la vista previa, consulta una marca de versión cada 2 s.

## PWA

Manifest, iconos (192, 512, maskable, Apple), service worker y página sin conexión. El service worker **solo** guarda en caché `/_next/static` (archivos con hash), iconos y `offline.html`. Nunca páginas ni API. Los borradores sin enviar viven en `localStorage` del dispositivo y se borran al enviar o al cerrar sesión.

## Decisiones

Ver `docs/DECISIONS.md`.
