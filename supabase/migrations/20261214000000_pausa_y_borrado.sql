-- =====================================================================
-- Noticas — pausar y ocultar un espacio, borrarlo entre los dos y borrar la
-- cuenta con plazo.
--
-- Reglas:
--  * Pausa: cada integrante puede tener la suya y solo quita la suya. Mientras
--    haya alguna (o la cuenta de alguien esté por borrarse) no se crea, envía,
--    cambia ni borra nada en el espacio; todo se sigue leyendo.
--  * Borrar un espacio de dos exige a las dos personas. Siempre hay 7 días
--    para arrepentirse.
--  * La purga la hace el servidor, nunca antes de la fecha.
-- =====================================================================

create table public.space_pauses (
  space_id   uuid not null references public.spaces (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (space_id, user_id)
);
create index space_pauses_user_idx on public.space_pauses (user_id);

-- Espacios en pausa que alguien sacó de su propia lista.
create table public.space_hidden (
  space_id   uuid not null references public.spaces (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (space_id, user_id)
);
create index space_hidden_user_idx on public.space_hidden (user_id);

-- purge_after nulo: falta que la otra persona apruebe. Las dos columnas de
-- personas quedan nulas si esa cuenta se borra; el consentimiento de quien
-- sigue se mantiene.
create table public.space_deletions (
  space_id     uuid primary key references public.spaces (id) on delete cascade,
  requested_by uuid references public.profiles (id) on delete set null,
  requested_at timestamptz not null default now(),
  approved_by  uuid references public.profiles (id) on delete set null,
  purge_after  timestamptz
);
create index space_deletions_due_idx on public.space_deletions (purge_after) where purge_after is not null;

create table public.account_deletions (
  user_id      uuid primary key references public.profiles (id) on delete cascade,
  requested_at timestamptz not null default now(),
  purge_after  timestamptz not null
);
create index account_deletions_due_idx on public.account_deletions (purge_after);

-- Carpetas de Storage por borrar. Se anotan en la misma transacción que borra
-- las filas, así un fallo al borrar archivos se reintenta. Solo el servidor.
create table public.storage_purges (
  prefix     text primary key,
  created_at timestamptz not null default now()
);

alter table public.space_pauses      enable row level security;
alter table public.space_hidden      enable row level security;
alter table public.space_deletions   enable row level security;
alter table public.account_deletions enable row level security;
alter table public.storage_purges    enable row level security;

-- Se lee con RLS; solo se escribe a través de las funciones de abajo.
revoke all on public.space_pauses, public.space_hidden, public.space_deletions,
  public.account_deletions, public.storage_purges from public, anon, authenticated;
grant select on public.space_pauses, public.space_hidden, public.space_deletions,
  public.account_deletions to authenticated;
grant select, insert, update, delete on public.space_pauses, public.space_hidden, public.space_deletions,
  public.account_deletions, public.storage_purges to service_role;

create policy space_pauses_select on public.space_pauses for select to authenticated
  using (space_id in (select public.my_space_ids()));
create policy space_hidden_select on public.space_hidden for select to authenticated
  using (user_id = auth.uid());
create policy space_deletions_select on public.space_deletions for select to authenticated
  using (space_id in (select public.my_space_ids()));
create policy account_deletions_select on public.account_deletions for select to authenticated
  using (user_id = auth.uid() or public.shares_space_with(user_id));

-- ---------------------------------------------------------------------
-- ¿Está en pausa?
-- ---------------------------------------------------------------------
create function public.space_is_paused(p_space uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.space_pauses p where p.space_id = p_space)
      or exists (select 1 from public.space_members m
                 join public.account_deletions a on a.user_id = m.user_id
                 where m.space_id = p_space)
$$;

create function public.my_paused_space_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select s from public.my_space_ids() as s where public.space_is_paused(s)
$$;

-- Crear y cambiar. Un trigger (y no solo la RLS) porque debe volver a mirar
-- después de esperar a una pausa que se esté confirmando.
create function public.guard_paused_space() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_space uuid;
begin
  -- Escrituras del servidor y cascadas internas no son un envío de nadie.
  if auth.uid() is null or pg_trigger_depth() > 1 or coalesce(current_setting('noticas.hold', true), '') = 'on' then
    return new;
  end if;
  if tg_table_name in ('note_reactions', 'note_attachments') then
    select n.space_id into v_space from public.notes n where n.id = new.note_id;
  else
    v_space := new.space_id;
  end if;
  -- Hace fila con pause_space().
  perform 1 from public.spaces s where s.id = v_space for share;
  if public.space_is_paused(v_space) then
    raise exception 'Este espacio está en pausa: por ahora no se puede enviar ni cambiar nada.' using errcode = 'P0001';
  end if;
  return new;
end $$;

-- El nombre empieza por «a_» para que corra antes que los demás triggers.
create trigger a_paused_guard before insert or update on public.notes
  for each row execute function public.guard_paused_space();
create trigger a_paused_guard before insert or update on public.memories
  for each row execute function public.guard_paused_space();
create trigger a_paused_guard before insert or update on public.plans
  for each row execute function public.guard_paused_space();
create trigger a_paused_guard before insert or update on public.nudges
  for each row execute function public.guard_paused_space();
create trigger a_paused_guard before insert or update on public.vouchers
  for each row execute function public.guard_paused_space();
create trigger a_paused_guard before insert or update on public.note_reactions
  for each row execute function public.guard_paused_space();
create trigger a_paused_guard before insert or update on public.note_attachments
  for each row execute function public.guard_paused_space();

-- Borrar: políticas restrictivas (se suman a las que ya existen).
create policy notes_paused_delete on public.notes as restrictive for delete to authenticated
  using (space_id not in (select public.my_paused_space_ids()));
create policy memories_paused_delete on public.memories as restrictive for delete to authenticated
  using (space_id not in (select public.my_paused_space_ids()));
create policy plans_paused_delete on public.plans as restrictive for delete to authenticated
  using (space_id not in (select public.my_paused_space_ids()));
create policy vouchers_paused_delete on public.vouchers as restrictive for delete to authenticated
  using (space_id not in (select public.my_paused_space_ids()));
create policy note_attachments_paused_delete on public.note_attachments as restrictive for delete to authenticated
  using (not exists (select 1 from public.notes n
                     where n.id = note_id and n.space_id in (select public.my_paused_space_ids())));
create policy note_reactions_paused_delete on public.note_reactions as restrictive for delete to authenticated
  using (not exists (select 1 from public.notes n
                     where n.id = note_id and n.space_id in (select public.my_paused_space_ids())));
create policy spaces_paused_update on public.spaces as restrictive for update to authenticated
  using (id not in (select public.my_paused_space_ids()));
create policy noticas_objects_paused_insert on storage.objects as restrictive for insert to authenticated
  with check (bucket_id <> 'noticas'
    or (storage.foldername(name))[2] not in (select s::text from public.my_paused_space_ids() as s));
create policy noticas_objects_paused_delete on storage.objects as restrictive for delete to authenticated
  using (bucket_id <> 'noticas'
    or (storage.foldername(name))[2] not in (select s::text from public.my_paused_space_ids() as s));

-- Invitaciones y altas: ni en pausa, ni con el borrado pedido, ni desde una
-- cuenta que está por borrarse.
create function public.guard_space_entry() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'space_members' then
    if exists (select 1 from public.account_deletions a where a.user_id = new.user_id) then
      raise exception 'Tu cuenta está por borrarse. Cancélalo antes de crear o unirte a un espacio.' using errcode = 'P0001';
    end if;
  end if;
  if public.space_is_paused(new.space_id) then
    raise exception 'Este espacio está en pausa y no admite invitaciones.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.space_deletions d where d.space_id = new.space_id) then
    raise exception 'Este espacio tiene un borrado pendiente y no admite invitaciones.' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger space_invitations_entry before insert on public.space_invitations
  for each row execute function public.guard_space_entry();
-- Después de space_members_capacity (orden alfabético), que bloquea el espacio.
create trigger space_members_entry before insert on public.space_members
  for each row execute function public.guard_space_entry();

create or replace function public.preview_invitation(p_code text)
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
        or exists (select 1 from public.spaces s where s.id = v_invite.space_id and s.paired_at is not null)
        or public.space_is_paused(v_invite.space_id)
        or exists (select 1 from public.space_deletions d where d.space_id = v_invite.space_id) then
    return query select 'invalid'::text, null::text, null::uuid;
  else
    return query select 'ok'::text, p.display_name, null::uuid
    from public.profiles p where p.id = v_invite.created_by;
  end if;
end $$;

-- Cualquier borrado de un espacio deja anotadas sus carpetas.
create function public.queue_space_files() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.storage_purges (prefix)
  values ('notes/' || old.id::text), ('memories/' || old.id::text)
  on conflict (prefix) do nothing;
  return old;
end $$;
create trigger spaces_queue_files before delete on public.spaces
  for each row execute function public.queue_space_files();

-- ---------------------------------------------------------------------
-- Pausar, volver, ocultar
-- ---------------------------------------------------------------------
-- Lo programado que todavía no llega vuelve a los borradores de su autor, con
-- la fecha que eligió. Así nada se entrega durante la pausa ni de sorpresa al
-- volver: quien lo escribió decide si lo envía.
create function public.hold_scheduled_notes(p_space uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform set_config('noticas.hold', 'on', true);
  update public.notes n set status = 'draft'
  where n.space_id = p_space and n.status = 'sent' and n.delivered_at > now();
  perform set_config('noticas.hold', 'off', true);
end $$;

create function public.pause_space(p_space uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null or not public.is_member(p_space, v_user) then
    raise exception 'No haces parte de ese espacio.' using errcode = 'P0001';
  end if;
  perform 1 from public.spaces s where s.id = p_space for update;
  perform public.hold_scheduled_notes(p_space);
  insert into public.space_pauses (space_id, user_id) values (p_space, v_user) on conflict do nothing;
end $$;

-- Quita únicamente la pausa propia. Devuelve si el espacio sigue en pausa.
create function public.resume_space(p_space uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_paused boolean;
begin
  if v_user is null or not public.is_member(p_space, v_user) then
    raise exception 'No haces parte de ese espacio.' using errcode = 'P0001';
  end if;
  perform 1 from public.spaces s where s.id = p_space for update;
  delete from public.space_pauses p where p.space_id = p_space and p.user_id = v_user;
  v_paused := public.space_is_paused(p_space);
  -- Un espacio que volvió a la vida reaparece en todas las listas.
  if not v_paused then
    delete from public.space_hidden h where h.space_id = p_space;
  end if;
  return v_paused;
end $$;

create function public.hide_space(p_space uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null or not public.is_member(p_space, v_user) then
    raise exception 'No haces parte de ese espacio.' using errcode = 'P0001';
  end if;
  perform 1 from public.spaces s where s.id = p_space for update;
  if not public.space_is_paused(p_space) then
    raise exception 'Solo se puede ocultar un espacio en pausa.' using errcode = 'P0001';
  end if;
  insert into public.space_hidden (space_id, user_id) values (p_space, v_user) on conflict do nothing;
end $$;

create function public.unhide_space(p_space uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.space_hidden h where h.space_id = p_space and h.user_id = auth.uid()
$$;

-- ---------------------------------------------------------------------
-- Borrar un espacio
-- ---------------------------------------------------------------------
-- Con dos personas solo deja el pedido. Con una, fija la fecha. Devuelve la
-- fecha de borrado, o null si falta la aprobación.
create function public.request_space_deletion(p_space uuid) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_alone boolean;
begin
  if v_user is null or not public.is_member(p_space, v_user) then
    raise exception 'No haces parte de ese espacio.' using errcode = 'P0001';
  end if;
  perform 1 from public.spaces s where s.id = p_space for update;
  v_alone := (select count(*) from public.space_members m where m.space_id = p_space) = 1;
  update public.space_invitations i set revoked_at = now()
  where i.space_id = p_space and i.accepted_at is null and i.revoked_at is null;
  insert into public.space_deletions as d (space_id, requested_by, approved_by, purge_after)
  values (p_space, v_user, case when v_alone then v_user end, case when v_alone then now() + interval '7 days' end)
  on conflict (space_id) do update
    set requested_by = excluded.requested_by, requested_at = now(),
        approved_by = excluded.approved_by, purge_after = excluded.purge_after
    -- Una fecha ya fijada no se mueve.
    where d.purge_after is null and (v_alone or d.requested_by is null);
  return (select x.purge_after from public.space_deletions x where x.space_id = p_space);
end $$;

create function public.approve_space_deletion(p_space uuid) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_after timestamptz;
begin
  if v_user is null or not public.is_member(p_space, v_user) then
    raise exception 'No haces parte de ese espacio.' using errcode = 'P0001';
  end if;
  perform 1 from public.spaces s where s.id = p_space for update;
  update public.space_deletions d set approved_by = v_user, purge_after = now() + interval '7 days'
  where d.space_id = p_space and d.purge_after is null and d.requested_by <> v_user
  returning d.purge_after into v_after;
  if v_after is null then
    raise exception 'No hay un pedido de la otra persona por aprobar.' using errcode = 'P0001';
  end if;
  return v_after;
end $$;

-- Cualquiera de los dos. Hace fila con la purga: gana quien confirme primero.
create function public.cancel_space_deletion(p_space uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null or not public.is_member(p_space, v_user) then
    raise exception 'No haces parte de ese espacio.' using errcode = 'P0001';
  end if;
  perform 1 from public.spaces s where s.id = p_space for update;
  delete from public.space_deletions d where d.space_id = p_space;
  if not found then
    raise exception 'No hay ningún borrado pendiente.' using errcode = 'P0001';
  end if;
end $$;

-- Solo el servidor. Vuelve a comprobar todo bajo bloqueo.
create function public.purge_due_space(p_space uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_deletion public.space_deletions%rowtype;
begin
  perform 1 from public.spaces s where s.id = p_space for update;
  select d.* into v_deletion from public.space_deletions d where d.space_id = p_space for update;
  if v_deletion.space_id is null or v_deletion.purge_after is null or v_deletion.purge_after > now() then
    return false;
  end if;
  -- Todas las personas que siguen en el espacio deben haber consentido.
  if exists (select 1 from public.space_members m
             where m.space_id = p_space
               and m.user_id is distinct from v_deletion.requested_by
               and m.user_id is distinct from v_deletion.approved_by) then
    return false;
  end if;
  delete from public.spaces s where s.id = p_space;
  return true;
end $$;

-- ---------------------------------------------------------------------
-- Borrar la cuenta
-- ---------------------------------------------------------------------
create function public.schedule_account_deletion() returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_space uuid;
begin
  if v_user is null then
    raise exception 'Tu sesión expiró. Vuelve a entrar.' using errcode = 'P0001';
  end if;
  perform 1 from public.profiles p where p.id = v_user for no key update;
  for v_space in select m.space_id from public.space_members m where m.user_id = v_user order by m.space_id loop
    perform 1 from public.spaces s where s.id = v_space for update;
    perform public.hold_scheduled_notes(v_space);
  end loop;
  -- Pedirlo otra vez no corre la fecha.
  insert into public.account_deletions (user_id, purge_after)
  values (v_user, now() + interval '7 days') on conflict (user_id) do nothing;
  return (select a.purge_after from public.account_deletions a where a.user_id = v_user);
end $$;

create function public.cancel_account_deletion() returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
begin
  delete from public.account_deletions a where a.user_id = v_user;
  if not found then
    return false;
  end if;
  delete from public.space_hidden h
  where h.space_id in (select m.space_id from public.space_members m where m.user_id = v_user)
    and not public.space_is_paused(h.space_id);
  return true;
end $$;

-- Solo el servidor. Borra la cuenta y todo lo que cuelga de ella en una sola
-- transacción; una cancelación confirmada antes siempre gana.
create function public.purge_due_account(p_user uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_after timestamptz;
  v_spaces uuid[];
begin
  select a.purge_after into v_after from public.account_deletions a where a.user_id = p_user for update;
  if v_after is null or v_after > now() then
    return false;
  end if;
  v_spaces := array(select m.space_id from public.space_members m where m.user_id = p_user);
  perform 1 from public.spaces s where s.id = any (v_spaces) order by s.id for update;
  -- Fotos y dibujos de las notas que se van: las que escribió y las que recibió.
  insert into public.storage_purges (prefix)
  select 'notes/' || n.space_id::text || '/' || n.id::text from public.notes n
  where (n.author_id = p_user or n.recipient_id = p_user)
    and exists (select 1 from public.note_attachments a where a.note_id = n.id)
  on conflict (prefix) do nothing;
  delete from auth.users u where u.id = p_user;
  -- Un espacio sin nadie ya no lo puede leer ninguna persona.
  delete from public.spaces s
  where s.id = any (v_spaces) and not exists (select 1 from public.space_members m where m.space_id = s.id);
  return true;
end $$;

-- Los avisos de sorpresas se saltan los espacios en pausa.
create or replace function public.due_scheduled_notes(p_limit integer default 200)
returns table (id uuid, recipient_id uuid, space_id uuid)
language sql stable security definer set search_path = '' as $$
  select q.id, q.recipient_id, q.space_id
  from (
    select n.id, n.recipient_id, n.space_id, n.delivered_at,
           row_number() over (partition by n.author_id order by n.delivered_at, n.id) as turn
    from public.notes n
    where n.status = 'sent' and n.notified_at is null and n.scheduled_at is not null
      and n.delivered_at <= now() and n.delivered_at >= now() - interval '2 days'
      and not public.space_is_paused(n.space_id)
  ) q
  order by q.turn, q.delivered_at, q.id
  limit least(greatest(p_limit, 1), 500)
$$;

revoke execute on function
  public.space_is_paused(uuid), public.my_paused_space_ids(), public.guard_paused_space(), public.guard_space_entry(),
  public.queue_space_files(), public.hold_scheduled_notes(uuid), public.pause_space(uuid), public.resume_space(uuid),
  public.hide_space(uuid), public.unhide_space(uuid), public.request_space_deletion(uuid),
  public.approve_space_deletion(uuid), public.cancel_space_deletion(uuid), public.purge_due_space(uuid),
  public.schedule_account_deletion(), public.cancel_account_deletion(), public.purge_due_account(uuid)
  from public, anon, authenticated;
grant execute on function
  public.my_paused_space_ids(), public.pause_space(uuid), public.resume_space(uuid), public.hide_space(uuid),
  public.unhide_space(uuid), public.request_space_deletion(uuid), public.approve_space_deletion(uuid),
  public.cancel_space_deletion(uuid), public.schedule_account_deletion(), public.cancel_account_deletion()
  to authenticated, service_role;
grant execute on function
  public.space_is_paused(uuid), public.purge_due_space(uuid), public.purge_due_account(uuid)
  to service_role;

notify pgrst, 'reload schema';
