-- =====================================================================
-- Noticas — esquema inicial
-- Un espacio privado para dos personas. Toda la autorización vive aquí
-- (RLS + triggers); el frontend nunca es la única barrera.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- Tipos
-- ---------------------------------------------------------------------
create type public.paper_color   as enum ('crema', 'rosa', 'mantequilla', 'salvia', 'azul', 'lavanda');
create type public.paper_style   as enum ('postit', 'carta', 'tarjeta');
create type public.note_kind     as enum ('notica', 'del_dia', 'abre_cuando');
create type public.note_status   as enum ('draft', 'sent');
create type public.reaction_kind as enum ('corazon', 'abrazo', 'sonrisa', 'beso', 'ternura');
create type public.attachment_kind as enum ('photo', 'drawing');
create type public.plan_status   as enum ('pendiente', 'hecho');

-- ---------------------------------------------------------------------
-- Perfiles y espacio compartido
-- ---------------------------------------------------------------------
create table public.profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 40),
  avatar_url   text check (avatar_url is null or char_length(avatar_url) <= 500),
  timezone     text not null default 'America/Bogota' check (char_length(timezone) <= 64),
  handwriting  boolean not null default true,   -- preferencia de lectura: letra manuscrita o de imprenta
  created_at   timestamptz not null default now()
);

create table public.spaces (
  id         uuid primary key default gen_random_uuid(),
  name       text not null default 'Nuestro rinconcito' check (char_length(btrim(name)) between 1 and 60),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.space_members (
  id        uuid primary key default gen_random_uuid(),
  space_id  uuid not null references public.spaces (id) on delete cascade,
  user_id   uuid not null references public.profiles (id) on delete cascade,
  joined_at timestamptz not null default now(),
  unique (space_id, user_id),
  -- Decisión: cada persona pertenece a un único espacio. Simplifica la
  -- autorización (my_space_id()) y refleja el propósito del producto.
  unique (user_id)
);
create index space_members_space_idx on public.space_members (space_id);

-- Máximo dos integrantes por espacio (con bloqueo para evitar carreras).
create function public.enforce_space_capacity() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.spaces where id = new.space_id for update;
  if (select count(*) from public.space_members where space_id = new.space_id) >= 2 then
    raise exception 'Este espacio ya tiene dos integrantes' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger space_members_capacity before insert on public.space_members
  for each row execute function public.enforce_space_capacity();

-- Helpers de autorización. SECURITY DEFINER para no recursar sobre RLS;
-- solo devuelven datos del propio usuario.
create function public.my_space_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select space_id from public.space_members where user_id = auth.uid()
$$;

create function public.my_partner_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select m.user_id
  from public.space_members m
  where m.space_id = (select space_id from public.space_members where user_id = auth.uid())
    and m.user_id <> auth.uid()
$$;

create function public.is_member(p_space uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.space_members where space_id = p_space and user_id = p_user)
$$;

-- Perfil automático al aceptar una invitación (auth.users).
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''), split_part(new.email, '@', 1))
  )
  on conflict (id) do nothing;
  insert into public.notification_preferences (user_id) values (new.id) on conflict do nothing;
  return new;
end $$;

-- ---------------------------------------------------------------------
-- Notas
-- ---------------------------------------------------------------------
create table public.notes (
  id                 uuid primary key default gen_random_uuid(),
  space_id           uuid not null references public.spaces (id) on delete cascade,
  author_id          uuid not null references public.profiles (id) on delete cascade,
  recipient_id       uuid not null references public.profiles (id) on delete cascade,
  content            text not null default '' check (char_length(content) <= 4000),
  paper_color        public.paper_color not null default 'mantequilla',
  paper_style        public.paper_style not null default 'postit',
  note_kind          public.note_kind  not null default 'notica',
  envelope_title     text check (envelope_title is null or char_length(btrim(envelope_title)) between 1 and 80),
  music_url          text check (music_url is null or (music_url ~ '^https://' and char_length(music_url) <= 500)),
  status             public.note_status not null default 'draft',
  scheduled_at       timestamptz,
  delivered_at       timestamptz,          -- lo calcula el trigger; nunca el cliente
  author_archived_at timestamptz,
  notified_at        timestamptz,          -- solo service_role (cron de notificaciones)
  parent_note_id     uuid references public.notes (id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint notes_distinct_people check (author_id <> recipient_id),
  constraint notes_sent_has_delivery check (status = 'draft' or delivered_at is not null),
  constraint notes_sent_has_content check (status = 'draft' or char_length(btrim(content)) > 0),
  constraint notes_open_when_title check (status = 'draft' or note_kind <> 'abre_cuando' or envelope_title is not null)
);
create index notes_recipient_idx on public.notes (recipient_id, delivered_at desc) where status = 'sent';
create index notes_author_idx    on public.notes (author_id, created_at desc);
create index notes_space_idx     on public.notes (space_id);
create index notes_parent_idx    on public.notes (parent_note_id);
create index notes_pending_push_idx on public.notes (delivered_at) where status = 'sent' and notified_at is null;

create function public.notes_before_write() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  -- Ojo: dentro de SECURITY DEFINER current_user es el dueño de la
  -- función, así que el rol se lee de los claims del JWT.
  is_service boolean := coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '') = 'service_role';
begin
  new.updated_at := now();

  if tg_op = 'INSERT' then
    if not is_service then
      new.notified_at := null;
      -- Rate limit: 30 notas por minuto por autor.
      if (select count(*) from public.notes
          where author_id = new.author_id and created_at > now() - interval '1 minute') >= 30 then
        raise exception 'Demasiadas noticas seguidas. Respira y vuelve a intentarlo.' using errcode = 'P0001';
      end if;
    end if;
  else
    -- Campos inmutables tras la creación.
    if new.author_id <> old.author_id or new.space_id <> old.space_id or new.created_at <> old.created_at then
      raise exception 'No se puede cambiar el autor ni el espacio de una notica' using errcode = 'check_violation';
    end if;
    if old.status = 'sent' and new.status = 'draft' then
      raise exception 'Una notica enviada no vuelve a ser borrador' using errcode = 'check_violation';
    end if;
    if old.status = 'sent' and new.recipient_id <> old.recipient_id then
      raise exception 'No se puede cambiar el destinatario de una notica enviada' using errcode = 'check_violation';
    end if;
    if not is_service then
      new.notified_at := old.notified_at;
    end if;
  end if;

  -- Autor y destinatario deben ser integrantes del mismo espacio.
  if not public.is_member(new.space_id, new.author_id) or not public.is_member(new.space_id, new.recipient_id) then
    raise exception 'Autor y destinatario deben compartir el espacio' using errcode = 'check_violation';
  end if;

  -- Entrega: se calcula en el servidor. Las notas programadas quedan
  -- selladas hasta delivered_at y la RLS lo respeta.
  if new.status = 'draft' then
    new.delivered_at := null;
  elsif tg_op = 'INSERT' or old.status = 'draft' then
    new.delivered_at := case when new.scheduled_at is not null and new.scheduled_at > now()
                             then new.scheduled_at else now() end;
  elsif old.delivered_at > now() then
    -- Aún sellada: el autor puede reprogramarla.
    new.delivered_at := case when new.scheduled_at is not null and new.scheduled_at > now()
                             then new.scheduled_at else now() end;
  else
    -- Ya entregada: la fecha de entrega no cambia.
    new.delivered_at := old.delivered_at;
    new.scheduled_at := old.scheduled_at;
  end if;

  return new;
end $$;
create trigger notes_before_write before insert or update on public.notes
  for each row execute function public.notes_before_write();

-- Lectura privada: solo para quien recibe. El remitente no puede consultar
-- la tabla. (Desde 20261215000000 puede ver un visto discreto, únicamente a
-- través de note_read_status() y si las dos personas lo permiten.)
create table public.note_reads (
  note_id uuid not null references public.notes (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (note_id, user_id)
);
create index note_reads_user_idx on public.note_reads (user_id);

create table public.note_attachments (
  id              uuid primary key default gen_random_uuid(),
  note_id         uuid not null references public.notes (id) on delete cascade,
  storage_path    text not null unique check (char_length(storage_path) <= 300),
  attachment_type public.attachment_kind not null,
  created_at      timestamptz not null default now()
);
create index note_attachments_note_idx on public.note_attachments (note_id);

create table public.note_reactions (
  id            uuid primary key default gen_random_uuid(),
  note_id       uuid not null references public.notes (id) on delete cascade,
  user_id       uuid not null references public.profiles (id) on delete cascade,
  reaction_type public.reaction_kind not null,
  created_at    timestamptz not null default now(),
  unique (note_id, user_id)   -- una reacción por persona; se puede cambiar
);
create index note_reactions_user_idx on public.note_reactions (user_id);

create table public.favorites (
  id         uuid primary key default gen_random_uuid(),
  note_id    uuid not null references public.notes (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (note_id, user_id)
);
create index favorites_user_idx on public.favorites (user_id, created_at desc);

-- ---------------------------------------------------------------------
-- Recuerdos, planes y "Pensé en ti"
-- ---------------------------------------------------------------------
create table public.memories (
  id          uuid primary key default gen_random_uuid(),
  space_id    uuid not null references public.spaces (id) on delete cascade,
  created_by  uuid references public.profiles (id) on delete set null,
  note_id     uuid references public.notes (id) on delete set null,
  title       text not null check (char_length(btrim(title)) between 1 and 80),
  description text check (description is null or char_length(description) <= 2000),
  anecdote    text check (anecdote is null or char_length(anecdote) <= 2000),
  memory_date date,
  song_url    text check (song_url is null or (song_url ~ '^https://' and char_length(song_url) <= 500)),
  photo_path  text check (photo_path is null or char_length(photo_path) <= 300),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index memories_space_idx on public.memories (space_id, created_at desc);

create table public.plans (
  id          uuid primary key default gen_random_uuid(),
  space_id    uuid not null references public.spaces (id) on delete cascade,
  created_by  uuid references public.profiles (id) on delete set null,
  description text not null check (char_length(btrim(description)) between 1 and 200),
  status      public.plan_status not null default 'pendiente',
  done_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index plans_space_idx on public.plans (space_id, created_at desc);

create table public.nudges (
  id         uuid primary key default gen_random_uuid(),
  space_id   uuid not null references public.spaces (id) on delete cascade,
  from_user  uuid not null references public.profiles (id) on delete cascade,
  to_user    uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  check (from_user <> to_user)
);
create index nudges_to_idx on public.nudges (to_user, created_at desc);

create function public.nudges_before_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_member(new.space_id, new.from_user) or not public.is_member(new.space_id, new.to_user) then
    raise exception 'No compartes este espacio' using errcode = 'check_violation';
  end if;
  -- Discreto por diseño: como mucho uno cada 10 minutos.
  if exists (select 1 from public.nudges where from_user = new.from_user and created_at > now() - interval '10 minutes') then
    raise exception 'Ya le dejaste saber que pensaste en él/ella hace un ratico' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger nudges_before_insert before insert on public.nudges
  for each row execute function public.nudges_before_insert();

-- ---------------------------------------------------------------------
-- Notificaciones
-- ---------------------------------------------------------------------
create table public.push_subscriptions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  endpoint   text not null unique check (endpoint ~ '^https://' and char_length(endpoint) <= 1000),
  p256dh     text not null check (char_length(p256dh) <= 200),
  auth       text not null check (char_length(auth) <= 100),
  created_at timestamptz not null default now()
);
create index push_subscriptions_user_idx on public.push_subscriptions (user_id);

create table public.notification_preferences (
  user_id          uuid primary key references public.profiles (id) on delete cascade,
  new_notes        boolean not null default true,
  reactions        boolean not null default true,
  surprises        boolean not null default true,
  thinking_of_you  boolean not null default false,  -- opt-in explícito
  updated_at       timestamptz not null default now()
);

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Notas selladas: el destinatario ve que existe un sobre y cuándo abre,
-- pero nunca su contenido antes de tiempo.
create function public.sealed_notes()
returns table (id uuid, author_id uuid, note_kind public.note_kind, paper_color public.paper_color, delivered_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select n.id, n.author_id, n.note_kind, n.paper_color, n.delivered_at
  from public.notes n
  where n.recipient_id = auth.uid() and n.status = 'sent' and n.delivered_at > now()
  order by n.delivered_at asc
$$;

-- Exportación de datos personales (respeta RLS: security invoker).
create function public.export_my_data() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'exported_at', now(),
    'profile', (select to_jsonb(p) from public.profiles p where p.id = auth.uid()),
    'notes_written', coalesce((select jsonb_agg(to_jsonb(n) - 'notified_at' order by n.created_at) from public.notes n where n.author_id = auth.uid()), '[]'::jsonb),
    'notes_received', coalesce((select jsonb_agg(to_jsonb(n) - 'notified_at' - 'author_archived_at' order by n.delivered_at) from public.notes n where n.recipient_id = auth.uid()), '[]'::jsonb),
    'favorites', coalesce((select jsonb_agg(to_jsonb(f)) from public.favorites f where f.user_id = auth.uid()), '[]'::jsonb),
    'reactions', coalesce((select jsonb_agg(to_jsonb(r)) from public.note_reactions r where r.user_id = auth.uid()), '[]'::jsonb),
    'memories', coalesce((select jsonb_agg(to_jsonb(m)) from public.memories m where m.created_by = auth.uid()), '[]'::jsonb),
    'plans', coalesce((select jsonb_agg(to_jsonb(pl)) from public.plans pl where pl.created_by = auth.uid()), '[]'::jsonb),
    'notification_preferences', (select to_jsonb(np) from public.notification_preferences np where np.user_id = auth.uid())
  )
$$;

-- ---------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------
alter table public.profiles                 enable row level security;
alter table public.spaces                   enable row level security;
alter table public.space_members            enable row level security;
alter table public.notes                    enable row level security;
alter table public.note_reads               enable row level security;
alter table public.note_attachments         enable row level security;
alter table public.note_reactions           enable row level security;
alter table public.favorites                enable row level security;
alter table public.memories                 enable row level security;
alter table public.plans                    enable row level security;
alter table public.nudges                   enable row level security;
alter table public.push_subscriptions       enable row level security;
alter table public.notification_preferences enable row level security;

-- Nadie anónimo toca nada.
revoke all on all tables in schema public from anon;
revoke execute on all functions in schema public from anon, public;
grant execute on function public.my_space_id(), public.my_partner_id(), public.is_member(uuid, uuid),
  public.sealed_notes(), public.export_my_data() to authenticated;

-- profiles
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or id = public.my_partner_id());
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());
revoke insert, delete on public.profiles from authenticated;
revoke update on public.profiles from authenticated;
grant update (display_name, avatar_url, timezone, handwriting) on public.profiles to authenticated;

-- spaces / members: solo lectura para integrantes; la gestión es por invitación (service_role).
create policy spaces_select on public.spaces for select to authenticated
  using (id = public.my_space_id());
create policy spaces_update on public.spaces for update to authenticated
  using (id = public.my_space_id()) with check (id = public.my_space_id());
revoke insert, delete on public.spaces from authenticated;
revoke update on public.spaces from authenticated;
grant update (name) on public.spaces to authenticated;

create policy space_members_select on public.space_members for select to authenticated
  using (space_id = public.my_space_id());
revoke insert, update, delete on public.space_members from authenticated;

-- notes
create policy notes_select on public.notes for select to authenticated
  using (
    author_id = auth.uid()
    or (recipient_id = auth.uid() and status = 'sent' and delivered_at <= now())
  );
create policy notes_insert on public.notes for insert to authenticated
  with check (author_id = auth.uid() and space_id = public.my_space_id());
create policy notes_update on public.notes for update to authenticated
  using (author_id = auth.uid()) with check (author_id = auth.uid());
create policy notes_delete on public.notes for delete to authenticated
  using (author_id = auth.uid());
revoke update on public.notes from authenticated;
grant update (recipient_id, content, paper_color, paper_style, note_kind, envelope_title, music_url,
              status, scheduled_at, author_archived_at, parent_note_id) on public.notes to authenticated;

-- note_reads: privadas de quien lee.
create policy note_reads_all on public.note_reads for all to authenticated
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and exists (select 1 from public.notes n where n.id = note_id and n.recipient_id = auth.uid()
                and n.status = 'sent' and n.delivered_at <= now())
  );

-- note_attachments: visibles si la nota es visible (la RLS de notes aplica dentro del EXISTS).
create policy note_attachments_select on public.note_attachments for select to authenticated
  using (exists (select 1 from public.notes n where n.id = note_id));
create policy note_attachments_insert on public.note_attachments for insert to authenticated
  with check (exists (
    select 1 from public.notes n
    where n.id = note_id and n.author_id = auth.uid()
      and storage_path like 'notes/' || n.space_id::text || '/' || n.id::text || '/%'
  ));
create policy note_attachments_delete on public.note_attachments for delete to authenticated
  using (exists (select 1 from public.notes n where n.id = note_id and n.author_id = auth.uid()));
revoke update on public.note_attachments from authenticated;

-- note_reactions: ambos las ven; solo quien recibe reacciona.
create policy note_reactions_select on public.note_reactions for select to authenticated
  using (exists (select 1 from public.notes n where n.id = note_id));
create policy note_reactions_insert on public.note_reactions for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (select 1 from public.notes n where n.id = note_id and n.recipient_id = auth.uid()
                and n.status = 'sent' and n.delivered_at <= now())
  );
create policy note_reactions_update on public.note_reactions for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy note_reactions_delete on public.note_reactions for delete to authenticated
  using (user_id = auth.uid());
revoke update on public.note_reactions from authenticated;
grant update (reaction_type) on public.note_reactions to authenticated;

-- favorites: privados.
create policy favorites_select on public.favorites for select to authenticated
  using (user_id = auth.uid());
create policy favorites_insert on public.favorites for insert to authenticated
  with check (user_id = auth.uid() and exists (select 1 from public.notes n where n.id = note_id));
create policy favorites_delete on public.favorites for delete to authenticated
  using (user_id = auth.uid());
revoke update on public.favorites from authenticated;

-- memories: compartidos dentro del espacio; edita y borra quien lo creó.
create policy memories_select on public.memories for select to authenticated
  using (space_id = public.my_space_id());
create policy memories_insert on public.memories for insert to authenticated
  with check (space_id = public.my_space_id() and created_by = auth.uid()
              and (note_id is null or exists (select 1 from public.notes n where n.id = note_id))
              and (photo_path is null or photo_path like 'memories/' || space_id::text || '/%'));
create policy memories_update on public.memories for update to authenticated
  using (created_by = auth.uid())
  with check (created_by = auth.uid() and space_id = public.my_space_id()
              and (photo_path is null or photo_path like 'memories/' || space_id::text || '/%'));
create policy memories_delete on public.memories for delete to authenticated
  using (created_by = auth.uid());

-- plans: ambos pueden marcar un plan como hecho; borra quien lo propuso.
create policy plans_select on public.plans for select to authenticated
  using (space_id = public.my_space_id());
create policy plans_insert on public.plans for insert to authenticated
  with check (space_id = public.my_space_id() and created_by = auth.uid());
create policy plans_update on public.plans for update to authenticated
  using (space_id = public.my_space_id()) with check (space_id = public.my_space_id());
create policy plans_delete on public.plans for delete to authenticated
  using (created_by = auth.uid());
revoke update on public.plans from authenticated;
grant update (description, status, done_at) on public.plans to authenticated;

-- nudges: sin historial para estadísticas; cada quien ve los suyos.
create policy nudges_select on public.nudges for select to authenticated
  using (to_user = auth.uid() or from_user = auth.uid());
create policy nudges_insert on public.nudges for insert to authenticated
  with check (from_user = auth.uid() and to_user = public.my_partner_id() and space_id = public.my_space_id());
revoke update, delete on public.nudges from authenticated;

-- push_subscriptions y preferencias: solo el propio usuario.
create policy push_subscriptions_all on public.push_subscriptions for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy notification_preferences_select on public.notification_preferences for select to authenticated
  using (user_id = auth.uid());
create policy notification_preferences_insert on public.notification_preferences for insert to authenticated
  with check (user_id = auth.uid());
create policy notification_preferences_update on public.notification_preferences for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ---------------------------------------------------------------------
-- Storage: bucket privado, rutas notes/<space>/<note>/<archivo> y
-- memories/<space>/<archivo>. Solo URLs firmadas con expiración.
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('noticas', 'noticas', false, 8388608, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy noticas_objects_select on storage.objects for select to authenticated
  using (
    bucket_id = 'noticas' and (
      ((storage.foldername(name))[1] = 'notes'
        and exists (select 1 from public.notes n where n.id::text = (storage.foldername(name))[3]))
      or ((storage.foldername(name))[1] = 'memories'
        and (storage.foldername(name))[2] = public.my_space_id()::text)
    )
  );
create policy noticas_objects_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'noticas' and (
      ((storage.foldername(name))[1] = 'notes'
        and exists (select 1 from public.notes n
                    where n.id::text = (storage.foldername(name))[3]
                      and n.space_id::text = (storage.foldername(name))[2]
                      and n.author_id = auth.uid()))
      or ((storage.foldername(name))[1] = 'memories'
        and (storage.foldername(name))[2] = public.my_space_id()::text)
    )
  );
create policy noticas_objects_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'noticas' and (
      ((storage.foldername(name))[1] = 'notes'
        and exists (select 1 from public.notes n
                    where n.id::text = (storage.foldername(name))[3] and n.author_id = auth.uid()))
      or ((storage.foldername(name))[1] = 'memories'
        and (storage.foldername(name))[2] = public.my_space_id()::text
        and exists (select 1 from public.memories m where m.photo_path = name and m.created_by = auth.uid()))
    )
  );

-- ---------------------------------------------------------------------
-- Realtime (solo si existe la publicación de Supabase). Realtime aplica
-- la misma RLS: una nota sellada no se emite al destinatario.
-- ---------------------------------------------------------------------
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.notes, public.note_reactions, public.nudges;
  end if;
end $$;
