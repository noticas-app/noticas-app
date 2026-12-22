-- =====================================================================
-- Avisos: un mensaje emergente, una sola vez, para una persona concreta.
--
-- El contenido no vive en el repositorio: la fila la inserta a mano quien
-- administra el proyecto (SQL Editor; ver docs/SETUP_SUPABASE.md). La app
-- solo la lee y la marca como vista.
--
-- Solo aditiva: una tabla nueva, su índice, políticas y permisos. No cambia
-- ni borra nada de lo que ya exista. La app funciona igual sin ella (si la
-- tabla no está, simplemente no hay aviso).
-- =====================================================================

create table public.announcements (
  id         uuid primary key default gen_random_uuid(),
  -- Se va con la cuenta.
  user_id    uuid not null references public.profiles (id) on delete cascade,
  title      text not null
    constraint announcements_title_check check (char_length(title) between 1 and 80),
  body       text not null
    constraint announcements_body_check check (char_length(body) between 1 and 500),
  -- Solo una ruta interna de la app: nunca otra web (ni «//otro.sitio»).
  link_path  text
    constraint announcements_link_path_check check (link_path is null or (link_path ~ '^/[a-z0-9/-]{0,60}$' and link_path !~ '^//')),
  link_label text
    constraint announcements_link_label_check check (link_label is null or char_length(link_label) between 1 and 40),
  created_at timestamptz not null default now(),
  -- null hasta que la persona lo cierra o sigue el enlace.
  seen_at    timestamptz
);

-- Lo único que se consulta: el pendiente más nuevo de una persona.
create index announcements_unseen_idx on public.announcements (user_id, created_at desc) where seen_at is null;

-- Cada quien ve y marca solo lo suyo. Crear y borrar queda para el panel
-- (service_role): desde la app no hay forma.
alter table public.announcements enable row level security;

create policy announcements_select on public.announcements for select to authenticated
  using (user_id = auth.uid());
create policy announcements_update on public.announcements for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

revoke all on public.announcements from public, anon, authenticated;
grant select on public.announcements to authenticated;
grant update (seen_at) on public.announcements to authenticated;
grant select, insert, update, delete on public.announcements to service_role;

notify pgrst, 'reload schema';
