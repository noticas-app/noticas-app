-- =====================================================================
-- Noticas — registro abierto, varios espacios por persona e invitaciones.
--
-- Hasta ahora cada persona pertenecía a un único espacio y la RLS se
-- apoyaba en my_space_id() / my_partner_id(). Ahora toda autorización
-- comprueba la membresía del espacio de CADA fila, y ningún dato puede
-- enlazarse ni moverse de un espacio a otro.
--
-- La app ya desplegada sigue funcionando después de aplicar este archivo:
-- no llama a my_space_id() ni a my_partner_id() directamente, y
-- sealed_notes() / export_my_data() siguen aceptando llamadas sin
-- argumentos.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Espacios: tipo y marca de "ya fueron dos"
-- ---------------------------------------------------------------------
-- Solo hay parejas por ahora; la columna permite agregar grupos después.
create type public.space_kind as enum ('pareja');

alter table public.spaces
  add column kind public.space_kind not null default 'pareja',
  -- Se fija cuando entra la segunda persona. Un espacio que ya fue de dos
  -- no admite invitaciones nuevas: quien llegara vería recuerdos, planes y
  -- fotos de la persona que se fue.
  add column paired_at timestamptz;

update public.spaces s set paired_at = now()
where (select count(*) from public.space_members m where m.space_id = s.id) >= 2;

-- Una reacción avisa una sola vez por notica, aunque se quite y se ponga.
-- Solo el servidor (service_role) la escribe.
alter table public.notes add column reaction_notified_at timestamptz;

alter table public.space_members drop constraint space_members_user_id_key;
create index space_members_user_idx on public.space_members (user_id);

-- Capacidad según el tipo. El FOR UPDATE sobre el espacio pone en fila las
-- altas simultáneas: la segunda cuenta después de que la primera confirme.
create or replace function public.enforce_space_capacity() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_kind public.space_kind;
  v_count integer;
begin
  select s.kind into v_kind from public.spaces s where s.id = new.space_id for update;
  select count(*) into v_count from public.space_members m where m.space_id = new.space_id;
  if v_kind = 'pareja' then
    if v_count >= 2 then
      raise exception 'Este espacio ya tiene dos integrantes' using errcode = 'check_violation';
    end if;
    if v_count = 1 then
      update public.spaces s set paired_at = coalesce(s.paired_at, now()) where s.id = new.space_id;
    end if;
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------
-- Ayudas de autorización. Solo responden sobre quien hace la consulta.
-- ---------------------------------------------------------------------
create function public.my_space_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.space_id from public.space_members m where m.user_id = auth.uid()
$$;

create function public.shares_space_with(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.space_members mine
    join public.space_members theirs on theirs.space_id = mine.space_id
    where mine.user_id = auth.uid() and theirs.user_id = p_user
  )
$$;

revoke execute on function public.my_space_ids(), public.shares_space_with(uuid) from public, anon, authenticated;
grant execute on function public.my_space_ids(), public.shares_space_with(uuid) to authenticated, service_role;

-- is_member() solo lo usan los triggers. Con registro abierto no conviene que
-- cualquiera pueda preguntar si otra persona pertenece a un espacio.
revoke execute on function public.is_member(uuid, uuid) from authenticated;

-- ---------------------------------------------------------------------
-- Políticas: se reemplazan todas las que dependían del espacio único.
-- ---------------------------------------------------------------------
drop policy profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or public.shares_space_with(id));

drop policy spaces_select on public.spaces;
drop policy spaces_update on public.spaces;
create policy spaces_select on public.spaces for select to authenticated
  using (id in (select public.my_space_ids()));
create policy spaces_update on public.spaces for update to authenticated
  using (id in (select public.my_space_ids())) with check (id in (select public.my_space_ids()));

drop policy space_members_select on public.space_members;
create policy space_members_select on public.space_members for select to authenticated
  using (space_id in (select public.my_space_ids()));

-- Notas
drop policy notes_select on public.notes;
drop policy notes_insert on public.notes;
drop policy notes_update on public.notes;
drop policy notes_delete on public.notes;
create policy notes_select on public.notes for select to authenticated
  using (
    space_id in (select public.my_space_ids())
    and (author_id = auth.uid()
         or (recipient_id = auth.uid() and status = 'sent' and delivered_at <= now()))
  );
create policy notes_insert on public.notes for insert to authenticated
  with check (author_id = auth.uid() and space_id in (select public.my_space_ids()));
create policy notes_update on public.notes for update to authenticated
  using (author_id = auth.uid() and space_id in (select public.my_space_ids()))
  with check (author_id = auth.uid() and space_id in (select public.my_space_ids()));
create policy notes_delete on public.notes for delete to authenticated
  using (author_id = auth.uid() and space_id in (select public.my_space_ids()));

-- Recuerdos. Se comprueba además que la notica enlazada sea del mismo espacio
-- y que la foto la haya subido quien crea el recuerdo: así nadie puede
-- apuntar a la foto de la otra persona para luego borrarla.
drop policy memories_select on public.memories;
drop policy memories_insert on public.memories;
drop policy memories_update on public.memories;
drop policy memories_delete on public.memories;
create policy memories_select on public.memories for select to authenticated
  using (space_id in (select public.my_space_ids()));
create policy memories_insert on public.memories for insert to authenticated
  with check (
    space_id in (select public.my_space_ids())
    and created_by = auth.uid()
    and (note_id is null or exists (
      select 1 from public.notes n where n.id = memories.note_id and n.space_id = memories.space_id))
    and (photo_path is null or (
      photo_path like 'memories/' || space_id::text || '/%'
      and exists (
        select 1 from storage.objects o
        where o.bucket_id = 'noticas' and o.name = memories.photo_path
          and coalesce(o.owner_id, o.owner::text) = auth.uid()::text)))
  );
create policy memories_update on public.memories for update to authenticated
  using (created_by = auth.uid() and space_id in (select public.my_space_ids()))
  with check (
    space_id in (select public.my_space_ids())
    and created_by = auth.uid()
    and (note_id is null or exists (
      select 1 from public.notes n where n.id = memories.note_id and n.space_id = memories.space_id))
    and (photo_path is null or (
      photo_path like 'memories/' || space_id::text || '/%'
      and exists (
        select 1 from storage.objects o
        where o.bucket_id = 'noticas' and o.name = memories.photo_path
          and coalesce(o.owner_id, o.owner::text) = auth.uid()::text)))
  );
create policy memories_delete on public.memories for delete to authenticated
  using (created_by = auth.uid() and space_id in (select public.my_space_ids()));
-- Un recuerdo no cambia de espacio ni de autor.
revoke update on public.memories from authenticated;
grant update (note_id, title, description, anecdote, memory_date, song_url, photo_path, updated_at)
  on public.memories to authenticated;

-- Planes
drop policy plans_select on public.plans;
drop policy plans_insert on public.plans;
drop policy plans_update on public.plans;
drop policy plans_delete on public.plans;
create policy plans_select on public.plans for select to authenticated
  using (space_id in (select public.my_space_ids()));
create policy plans_insert on public.plans for insert to authenticated
  with check (space_id in (select public.my_space_ids()) and created_by = auth.uid());
create policy plans_update on public.plans for update to authenticated
  using (space_id in (select public.my_space_ids())) with check (space_id in (select public.my_space_ids()));
create policy plans_delete on public.plans for delete to authenticated
  using (created_by = auth.uid() and space_id in (select public.my_space_ids()));

-- «Pensé en ti». Que el destinatario sea de ese mismo espacio lo exige el
-- trigger nudges_before_insert.
drop policy nudges_select on public.nudges;
drop policy nudges_insert on public.nudges;
create policy nudges_select on public.nudges for select to authenticated
  using ((to_user = auth.uid() or from_user = auth.uid()) and space_id in (select public.my_space_ids()));
create policy nudges_insert on public.nudges for insert to authenticated
  with check (from_user = auth.uid() and space_id in (select public.my_space_ids()));

-- Vales. Que ambos sean del mismo espacio lo exige vouchers_before_write.
drop policy vouchers_select on public.vouchers;
drop policy vouchers_insert on public.vouchers;
drop policy vouchers_update on public.vouchers;
drop policy vouchers_delete on public.vouchers;
create policy vouchers_select on public.vouchers for select to authenticated
  using ((author_id = auth.uid() or recipient_id = auth.uid()) and space_id in (select public.my_space_ids()));
create policy vouchers_insert on public.vouchers for insert to authenticated
  with check (author_id = auth.uid() and space_id in (select public.my_space_ids()));
create policy vouchers_update on public.vouchers for update to authenticated
  using (recipient_id = auth.uid() and space_id in (select public.my_space_ids()))
  with check (recipient_id = auth.uid() and space_id in (select public.my_space_ids()));
create policy vouchers_delete on public.vouchers for delete to authenticated
  using (author_id = auth.uid() and status = 'guardado' and space_id in (select public.my_space_ids()));

-- Storage. Tope de archivos por persona, referenciados o no.
-- La política cubre la subida normal; el trigger es el tope firme, porque el
-- servicio de Storage comprueba la política y después inserta como
-- administrador (y dos subidas a la vez pasarían las dos).
-- Las funciones corren como el rol que aplica esta migración y necesitan ver
-- todo el bucket, también lo que la persona ya no puede ver.
create policy noticas_objects_functions on storage.objects for select to current_user
  using (bucket_id = 'noticas');

create function public.my_upload_count() returns bigint
language sql stable security definer set search_path = '' as $$
  select count(*) from storage.objects o
  where o.bucket_id = 'noticas' and coalesce(o.owner_id, o.owner::text) = auth.uid()::text
$$;
revoke execute on function public.my_upload_count() from public, anon, authenticated;
grant execute on function public.my_upload_count() to authenticated, service_role;

create function public.enforce_upload_quota() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_owner text := coalesce(new.owner_id, new.owner::text);
begin
  if new.bucket_id <> 'noticas' or v_owner is null then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('noticas:uploads:' || v_owner, 0));
  if not exists (select 1 from storage.objects o where o.bucket_id = new.bucket_id and o.name = new.name)
     and (select count(*) from storage.objects o
          where o.bucket_id = 'noticas' and coalesce(o.owner_id, o.owner::text) = v_owner) >= 300 then
    raise exception 'Llegaste al máximo de 300 imágenes.' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke execute on function public.enforce_upload_quota() from public, anon, authenticated;
create trigger noticas_upload_quota before insert on storage.objects
  for each row execute function public.enforce_upload_quota();

drop policy noticas_objects_select on storage.objects;
drop policy noticas_objects_insert on storage.objects;
drop policy noticas_objects_delete on storage.objects;
create policy noticas_objects_select on storage.objects for select to authenticated
  using (
    bucket_id = 'noticas' and (
      ((storage.foldername(name))[1] = 'notes'
        and exists (select 1 from public.notes n
                    where n.id::text = (storage.foldername(name))[3]
                      and n.space_id::text = (storage.foldername(name))[2]))
      or ((storage.foldername(name))[1] = 'memories'
        and (storage.foldername(name))[2] in (select s::text from public.my_space_ids() as s))
      -- Lo propio sin referencia (para poder limpiarlo), solo en espacios propios.
      or (coalesce(owner_id, owner::text) = auth.uid()::text
        and (storage.foldername(name))[2] in (select s::text from public.my_space_ids() as s))
    )
  );
create policy noticas_objects_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'noticas' and public.my_upload_count() < 300 and (
      ((storage.foldername(name))[1] = 'notes'
        and exists (select 1 from public.notes n
                    where n.id::text = (storage.foldername(name))[3]
                      and n.space_id::text = (storage.foldername(name))[2]
                      and n.author_id = auth.uid()))
      or ((storage.foldername(name))[1] = 'memories'
        and (storage.foldername(name))[2] in (select s::text from public.my_space_ids() as s))
    )
  );
create policy noticas_objects_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'noticas' and (
      ((storage.foldername(name))[1] = 'notes'
        and exists (select 1 from public.notes n
                    where n.id::text = (storage.foldername(name))[3]
                      and n.space_id::text = (storage.foldername(name))[2]
                      and n.author_id = auth.uid()))
      or ((storage.foldername(name))[1] = 'memories'
        and (storage.foldername(name))[2] in (select s::text from public.my_space_ids() as s)
        and coalesce(owner_id, owner::text) = auth.uid()::text
        and exists (select 1 from public.memories m where m.photo_path = name and m.created_by = auth.uid()))
      -- Subidas propias que ningún recuerdo ni notica usa. Exige ser parte del
      -- espacio de la ruta: así la RLS no oculta la referencia que las protege.
      or (coalesce(owner_id, owner::text) = auth.uid()::text
        and (storage.foldername(name))[2] in (select s::text from public.my_space_ids() as s)
        and not exists (select 1 from public.memories m where m.photo_path = objects.name)
        and not exists (select 1 from public.note_attachments a where a.storage_path = objects.name))
    )
  );

drop function public.my_space_id();
drop function public.my_partner_id();

-- ---------------------------------------------------------------------
-- Funciones de lectura, ahora acotadas a un espacio.
-- ---------------------------------------------------------------------
drop function public.sealed_notes();
create function public.sealed_notes(p_space uuid default null)
returns table (id uuid, author_id uuid, note_kind public.note_kind, paper_color public.paper_color, delivered_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select n.id, n.author_id, n.note_kind, n.paper_color, n.delivered_at
  from public.notes n
  where n.recipient_id = auth.uid() and n.status = 'sent' and n.delivered_at > now()
    and n.space_id in (select public.my_space_ids())
    and (p_space is null or n.space_id = p_space)
  order by n.delivered_at asc
$$;

drop function public.export_my_data();
create function public.export_my_data(p_space uuid default null) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'exported_at', now(),
    'space_id', p_space,
    'profile', (select to_jsonb(p) from public.profiles p where p.id = auth.uid()),
    'notes_written', coalesce((select jsonb_agg(to_jsonb(n) - 'notified_at' - 'reaction_notified_at' order by n.created_at) from public.notes n
      where n.author_id = auth.uid() and (p_space is null or n.space_id = p_space)), '[]'::jsonb),
    'notes_received', coalesce((select jsonb_agg(to_jsonb(n) - 'notified_at' - 'reaction_notified_at' - 'author_archived_at' order by n.delivered_at) from public.notes n
      where n.recipient_id = auth.uid() and (p_space is null or n.space_id = p_space)), '[]'::jsonb),
    'favorites', coalesce((select jsonb_agg(to_jsonb(f)) from public.favorites f
      where f.user_id = auth.uid()
        and (p_space is null or exists (select 1 from public.notes n where n.id = f.note_id and n.space_id = p_space))), '[]'::jsonb),
    'reactions', coalesce((select jsonb_agg(to_jsonb(r)) from public.note_reactions r
      where r.user_id = auth.uid()
        and (p_space is null or exists (select 1 from public.notes n where n.id = r.note_id and n.space_id = p_space))), '[]'::jsonb),
    'memories', coalesce((select jsonb_agg(to_jsonb(m)) from public.memories m
      where m.created_by = auth.uid() and (p_space is null or m.space_id = p_space)), '[]'::jsonb),
    'plans', coalesce((select jsonb_agg(to_jsonb(pl)) from public.plans pl
      where pl.created_by = auth.uid() and (p_space is null or pl.space_id = p_space)), '[]'::jsonb),
    'vouchers', coalesce((select jsonb_agg(to_jsonb(v)) from public.vouchers v
      where (v.author_id = auth.uid() or v.recipient_id = auth.uid()) and (p_space is null or v.space_id = p_space)), '[]'::jsonb),
    'notification_preferences', (select to_jsonb(np) from public.notification_preferences np where np.user_id = auth.uid())
  )
$$;

revoke execute on function public.sealed_notes(uuid), public.export_my_data(uuid) from public, anon, authenticated;
grant execute on function public.sealed_notes(uuid), public.export_my_data(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Triggers: enlaces entre espacios y límites de uso.
-- ---------------------------------------------------------------------
create or replace function public.notes_before_write() returns trigger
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
      new.reaction_notified_at := null;
      -- La fecha de creación la pone la base: si la enviara el cliente
      -- podría saltarse el límite.
      new.created_at := now();
      -- Rate limit: 30 notas por minuto por autor.
      perform pg_advisory_xact_lock(hashtextextended('noticas:notes:' || new.author_id::text, 0));
      if (select count(*) from public.notes n
          where n.author_id = new.author_id and n.created_at > now() - interval '1 minute') >= 30 then
        raise exception 'Demasiadas noticas seguidas. Respira y vuelve a intentarlo.' using errcode = 'P0001';
      end if;
    end if;
  else
    -- Campos inmutables tras la creación.
    if new.author_id <> old.author_id or new.space_id <> old.space_id or new.created_at <> old.created_at then
      raise exception 'No se puede cambiar el autor ni el espacio de una notica' using errcode = 'check_violation';
    end if;
    -- Única excepción: al pausar, lo programado que aún no llega vuelve a
    -- borradores (hold_scheduled_notes). Un cliente no puede fijar ese ajuste.
    if old.status = 'sent' and new.status = 'draft'
       and not (old.delivered_at > now() and coalesce(current_setting('noticas.hold', true), '') = 'on') then
      raise exception 'Una notica enviada no vuelve a ser borrador' using errcode = 'check_violation';
    end if;
    if old.status = 'sent' and new.recipient_id <> old.recipient_id then
      raise exception 'No se puede cambiar el destinatario de una notica enviada' using errcode = 'check_violation';
    end if;
    if not is_service then
      new.notified_at := old.notified_at;
      new.reaction_notified_at := old.reaction_notified_at;
    end if;
  end if;

  -- Autor y destinatario deben ser integrantes del mismo espacio.
  if not public.is_member(new.space_id, new.author_id) or not public.is_member(new.space_id, new.recipient_id) then
    raise exception 'Autor y destinatario deben compartir el espacio' using errcode = 'check_violation';
  end if;

  -- Una respuesta solo puede enlazar una notica del mismo espacio que el
  -- autor pueda ver.
  if new.parent_note_id is not null and (tg_op = 'INSERT' or new.parent_note_id is distinct from old.parent_note_id) then
    if not exists (
      select 1 from public.notes p
      where p.id = new.parent_note_id and p.space_id = new.space_id
        and (is_service or p.author_id = new.author_id
             or (p.recipient_id = new.author_id and p.status = 'sent' and p.delivered_at <= now()))
    ) then
      raise exception 'Esa notica no se puede responder desde este espacio' using errcode = 'check_violation';
    end if;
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

create or replace function public.nudges_before_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  is_service boolean := coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '') = 'service_role';
begin
  if not public.is_member(new.space_id, new.from_user) or not public.is_member(new.space_id, new.to_user) then
    raise exception 'No compartes este espacio' using errcode = 'check_violation';
  end if;
  if not is_service then
    new.created_at := now();
    perform pg_advisory_xact_lock(hashtextextended('noticas:nudges:' || new.from_user::text, 0));
  end if;
  -- Discreto por diseño: como mucho uno cada 10 minutos a la misma persona.
  if exists (select 1 from public.nudges n
             where n.from_user = new.from_user and n.to_user = new.to_user
               and n.created_at > now() - interval '10 minutes') then
    raise exception 'Ya le dejaste saber que pensaste en él/ella hace un ratico' using errcode = 'P0001';
  end if;
  return new;
end $$;

-- El nombre visible sale de los metadatos de Google cuando no viene el
-- nuestro, recortado a lo que admite profiles.display_name.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_name text;
begin
  select btrim(left(btrim(regexp_replace(c.value, '[[:cntrl:]]', ' ', 'g')), 40)) into v_name
  from unnest(array[
    new.raw_user_meta_data ->> 'display_name',
    new.raw_user_meta_data ->> 'full_name',
    new.raw_user_meta_data ->> 'name',
    split_part(coalesce(new.email, ''), '@', 1)
  ]) with ordinality as c(value, position)
  where btrim(regexp_replace(coalesce(c.value, ''), '[[:cntrl:]]', ' ', 'g')) <> ''
  order by c.position
  limit 1;

  insert into public.profiles (id, display_name)
  values (new.id, coalesce(v_name, 'Sin nombre'))
  on conflict (id) do nothing;
  insert into public.notification_preferences (user_id) values (new.id) on conflict do nothing;
  return new;
end $$;

-- ---------------------------------------------------------------------
-- Invitaciones. Solo se guarda el hash del código. La tabla no es
-- accesible para los usuarios: todo pasa por las funciones de abajo.
-- ---------------------------------------------------------------------
create table public.space_invitations (
  id          uuid primary key default gen_random_uuid(),
  space_id    uuid not null references public.spaces (id) on delete cascade,
  created_by  uuid not null references public.profiles (id) on delete cascade,
  code_hash   bytea not null unique,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  accepted_by uuid references public.profiles (id) on delete set null,
  accepted_at timestamptz,
  revoked_at  timestamptz
);
-- Como mucho una invitación pendiente por espacio.
create unique index space_invitations_pending_key on public.space_invitations (space_id)
  where accepted_at is null and revoked_at is null;
create index space_invitations_creator_idx on public.space_invitations (created_by, created_at desc);

alter table public.space_invitations enable row level security;
revoke all on public.space_invitations from public, anon, authenticated;
grant select, insert, update, delete on public.space_invitations to service_role;

-- Mayúsculas y sin espacios ni guiones; null si no tiene forma de código.
-- Alfabeto de 32 símbolos sin 0, 1, I ni O.
create function public.normalize_invite_code(p_code text) returns text
language sql immutable security invoker set search_path = '' as $$
  select case when c.value ~ '^[2-9A-HJ-NP-Z]{12}$' then c.value end
  from (select upper(regexp_replace(left(coalesce(p_code, ''), 64), '[[:space:]-]', '', 'g')) as value) as c
$$;

-- Crea un espacio con quien llama como primera persona.
create function public.create_space() returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_space uuid;
begin
  if v_user is null then
    raise exception 'Tu sesión expiró. Vuelve a entrar.' using errcode = 'P0001';
  end if;
  -- Pone en fila las peticiones de la misma persona para que el tope valga.
  perform 1 from public.profiles p where p.id = v_user for no key update;
  if (select count(*) from public.space_members m where m.user_id = v_user) >= 10 then
    raise exception 'Llegaste al máximo de 10 espacios.' using errcode = 'P0001';
  end if;
  insert into public.spaces (created_by) values (v_user) returning id into v_space;
  insert into public.space_members (space_id, user_id) values (v_space, v_user);
  return v_space;
end $$;

-- Crea una invitación de un solo uso y anula la anterior. El código en claro
-- solo existe en esta respuesta.
create function public.create_invitation(p_space uuid)
returns table (code text, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_alphabet constant text := '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  v_bytes bytea;
  v_code text := '';
  v_expires timestamptz := now() + interval '7 days';
  v_paired timestamptz;
begin
  if v_user is null or not public.is_member(p_space, v_user) then
    raise exception 'No haces parte de ese espacio.' using errcode = 'P0001';
  end if;
  -- Mismo orden de bloqueos que accept_invitation: primero el espacio.
  select s.paired_at into v_paired from public.spaces s where s.id = p_space for update;
  if v_paired is not null or (select count(*) from public.space_members m where m.space_id = p_space) >= 2 then
    raise exception 'Este espacio ya no admite invitaciones. Puedes crear otro espacio.' using errcode = 'P0001';
  end if;
  if (select count(*) from public.space_invitations i
      where i.created_by = v_user and i.created_at > now() - interval '1 hour') >= 20 then
    raise exception 'Demasiadas invitaciones seguidas. Intenta en un rato.' using errcode = 'P0001';
  end if;

  update public.space_invitations i set revoked_at = now()
  where i.space_id = p_space and i.accepted_at is null and i.revoked_at is null;

  -- 12 símbolos de 5 bits = 60 bits. gen_random_uuid() usa el generador
  -- criptográfico del servidor; sha256 reparte sus bits de forma uniforme.
  v_bytes := sha256(uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid()));
  for i in 0..11 loop
    v_code := v_code || substr(v_alphabet, (get_byte(v_bytes, i) % 32) + 1, 1);
  end loop;

  insert into public.space_invitations (space_id, created_by, code_hash, expires_at)
  values (p_space, v_user, sha256(convert_to(v_code, 'UTF8')), v_expires);

  return query select v_code, v_expires;
end $$;

-- Lo justo para la pantalla de confirmación. No distingue entre inexistente,
-- vencida, usada o anulada.
--   status = 'ok'      → inviter_name
--   status = 'member'  → space_id (ya haces parte de ese espacio)
--   status = 'invalid'
create function public.preview_invitation(p_code text)
returns table (status text, inviter_name text, space_id uuid)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_invite public.space_invitations%rowtype;
begin
  if v_user is not null then
    select i.* into v_invite from public.space_invitations i
    where i.code_hash = sha256(convert_to(public.normalize_invite_code(p_code), 'UTF8'));
  end if;

  if v_invite.id is not null and public.is_member(v_invite.space_id, v_user) then
    return query select 'member'::text, null::text, v_invite.space_id;
  elsif v_invite.id is null or v_invite.revoked_at is not null or v_invite.accepted_at is not null
        or v_invite.expires_at <= now()
        or exists (select 1 from public.spaces s where s.id = v_invite.space_id and s.paired_at is not null) then
    return query select 'invalid'::text, null::text, null::uuid;
  else
    return query select 'ok'::text, p.display_name, null::uuid
    from public.profiles p where p.id = v_invite.created_by;
  end if;
end $$;

-- Une a quien llama al espacio. Atómica y de un solo uso.
create function public.accept_invitation(p_code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_hash bytea := sha256(convert_to(public.normalize_invite_code(p_code), 'UTF8'));
  v_invite public.space_invitations%rowtype;
  v_space uuid;
  v_paired timestamptz;
  v_invalid constant text := 'Esa invitación ya no sirve. Pide una nueva.';
begin
  if v_user is null then
    raise exception 'Tu sesión expiró. Vuelve a entrar.' using errcode = 'P0001';
  end if;
  select i.space_id into v_space from public.space_invitations i where i.code_hash = v_hash;
  if v_space is null then
    raise exception '%', v_invalid using errcode = 'P0001';
  end if;

  -- Orden de bloqueos: persona, espacio, invitación.
  perform 1 from public.profiles p where p.id = v_user for no key update;
  select s.paired_at into v_paired from public.spaces s where s.id = v_space for update;
  select i.* into v_invite from public.space_invitations i where i.code_hash = v_hash for update;

  if v_invite.id is not null and public.is_member(v_space, v_user) then
    raise exception 'Ya haces parte de este espacio.' using errcode = 'P0001';
  end if;
  if v_invite.id is null or v_invite.revoked_at is not null or v_invite.accepted_at is not null
     or v_invite.expires_at <= now() or v_paired is not null
     or (select count(*) from public.space_members m where m.space_id = v_space) >= 2 then
    raise exception '%', v_invalid using errcode = 'P0001';
  end if;
  if (select count(*) from public.space_members m where m.user_id = v_user) >= 10 then
    raise exception 'Llegaste al máximo de 10 espacios.' using errcode = 'P0001';
  end if;

  insert into public.space_members (space_id, user_id) values (v_space, v_user);
  update public.space_invitations i set accepted_by = v_user, accepted_at = now() where i.id = v_invite.id;
  return v_space;
end $$;

revoke execute on function
  public.normalize_invite_code(text), public.create_space(), public.create_invitation(uuid),
  public.preview_invitation(text), public.accept_invitation(text)
  from public, anon, authenticated;
grant execute on function
  public.create_space(), public.create_invitation(uuid),
  public.preview_invitation(text), public.accept_invitation(text)
  to authenticated, service_role;
grant execute on function public.normalize_invite_code(text) to service_role;

-- ---------------------------------------------------------------------
-- Topes para cualquier cuenta nueva.
-- ---------------------------------------------------------------------
create function public.enforce_space_quota() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('noticas:' || tg_table_name || ':' || new.space_id::text, 0));
  if tg_table_name = 'memories' then
    if (select count(*) from public.memories m where m.space_id = new.space_id) >= 500 then
      raise exception 'Este espacio llegó al máximo de 500 recuerdos.' using errcode = 'P0001';
    end if;
  elsif (select count(*) from public.plans p where p.space_id = new.space_id) >= 200 then
    raise exception 'La cajita llegó al máximo de 200 planes.' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke execute on function public.enforce_space_quota() from public, anon, authenticated;
create trigger memories_quota before insert on public.memories
  for each row execute function public.enforce_space_quota();
create trigger plans_quota before insert on public.plans
  for each row execute function public.enforce_space_quota();

-- ---------------------------------------------------------------------
-- Notificaciones push: solo servicios de push reales y un tope por persona.
-- ---------------------------------------------------------------------
-- NOT VALID: las filas que ya existan no frenan la migración (el servidor las
-- descarta antes de enviar). Toda fila nueva o modificada sí se comprueba.
-- La misma regla está en lib/push-endpoint.ts.
alter table public.push_subscriptions
  add constraint push_subscriptions_known_service check (
    endpoint ~ '^https://(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)/[!-~]*$'
  ) not valid;

-- Como mucho 10 dispositivos por persona: el más antiguo deja su lugar.
create function public.cap_push_subscriptions() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null then
    new.created_at := now();
  end if;
  perform pg_advisory_xact_lock(hashtextextended('noticas:push:' || new.user_id::text, 0));
  if not exists (select 1 from public.push_subscriptions p where p.endpoint = new.endpoint) then
    delete from public.push_subscriptions p where p.id in (
      select o.id from public.push_subscriptions o where o.user_id = new.user_id
      order by o.created_at desc, o.id offset 9);
  end if;
  return new;
end $$;
revoke execute on function public.cap_push_subscriptions() from public, anon, authenticated;
create trigger push_subscriptions_cap before insert on public.push_subscriptions
  for each row execute function public.cap_push_subscriptions();

-- ---------------------------------------------------------------------
-- Avisos de notas programadas. Primero la más antigua de cada autor, luego la
-- segunda de cada uno, y así: una cuenta con miles no deja sin aviso al resto.
-- ---------------------------------------------------------------------
create function public.due_scheduled_notes(p_limit integer default 200)
returns table (id uuid, recipient_id uuid, space_id uuid)
language sql stable security definer set search_path = '' as $$
  select q.id, q.recipient_id, q.space_id
  from (
    select n.id, n.recipient_id, n.space_id, n.delivered_at,
           row_number() over (partition by n.author_id order by n.delivered_at, n.id) as turn
    from public.notes n
    where n.status = 'sent' and n.notified_at is null and n.scheduled_at is not null
      and n.delivered_at <= now() and n.delivered_at >= now() - interval '2 days'
  ) q
  order by q.turn, q.delivered_at, q.id
  limit least(greatest(p_limit, 1), 500)
$$;
revoke execute on function public.due_scheduled_notes(integer) from public, anon, authenticated;
grant execute on function public.due_scheduled_notes(integer) to service_role;

-- Que la API vea las firmas nuevas de inmediato.
notify pgrst, 'reload schema';
