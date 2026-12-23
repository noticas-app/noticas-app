-- =====================================================================
-- Noticas — «Compromisos»: los acuerdos de las dos personas.
--
-- Una persona propone (título y detalle opcional). Mientras está pendiente,
-- quien lo propuso lo puede cambiar o retirar y la otra persona puede firmarlo
-- o pedir un cambio. Cuando la otra persona firma queda SELLADO: desde la app
-- nadie lo puede cambiar ni borrar.
--
-- Cómo se hace cumplir en la base:
--  * authenticated solo tiene SELECT sobre la tabla. No hay insert, update ni
--    delete directos: todo pasa por las funciones de abajo, que comprueban
--    quién llama, la pareja y la pausa.
--  * Un trigger impide cambiar o borrar una fila firmada, también al service
--    role. Solo pasan las cascadas de la propia base: borrar el espacio, o
--    dejar sin autor/firmante cuando se borra una cuenta.
--  * La fecha de firma y los nombres los pone el servidor.
--  * Firmar exige el número de versión que se leyó: si el texto cambió, falla.
--  * Editar exige además haber visto el último pedido de cambio.
--  * La tabla no se puede vaciar (TRUNCATE).
--
-- Solo aditiva: una tabla nueva, índices, políticas, permisos y funciones.
-- No cambia ni borra ninguna tabla, fila ni política que ya exista. Solo se
-- redefine export_my_data (para que «Descargar mis datos» traiga los
-- compromisos propios); el resto de esa función queda igual.
--
-- Ejecutar ANTES de publicar la versión de la app que la usa. La versión
-- anterior sigue funcionando: no conoce la tabla ni las funciones nuevas.
--
-- Va entera en una transacción: o queda todo aplicado, o nada.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- La tabla.
--
-- Borrar una cuenta: un compromiso firmado se queda para la otra persona (como
-- los recuerdos y los planes), sin el enlace a la cuenta y con los dos nombres
-- que tenía al firmarse. Un pendiente propuesto por esa cuenta se borra.
-- Borrar el espacio se lo lleva todo.
-- ---------------------------------------------------------------------
create table public.commitments (
  id             uuid primary key default gen_random_uuid(),
  space_id       uuid not null references public.spaces (id) on delete cascade,
  proposed_by    uuid references public.profiles (id) on delete set null,
  signed_by      uuid references public.profiles (id) on delete set null,
  title          text not null
    constraint commitments_title_check check (char_length(title) between 1 and 80 and title ~ '[^[:space:]]'),
  detail         text
    constraint commitments_detail_check check (detail is null or char_length(detail) between 1 and 1000),
  change_request text
    constraint commitments_change_request_check check (change_request is null or char_length(change_request) between 1 and 280),
  -- Sube con cada cambio del texto. Se firma una versión concreta.
  revision       integer not null default 1,
  -- Sube con cada pedido de cambio: quien edita indica cuál fue el último que vio.
  request_revision integer not null default 0,
  signed_at      timestamptz,
  -- Los nombres tal como estaban al firmar.
  proposer_name  text,
  signer_name    text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint commitments_seal_check check (
    (signed_at is null and signed_by is null and proposer_name is null and signer_name is null)
    or (signed_at is not null and proposer_name is not null and signer_name is not null and change_request is null)
  ),
  -- Nadie firma lo que propuso.
  constraint commitments_two_people_check check (signed_by is null or signed_by is distinct from proposed_by)
);

create index commitments_space_idx on public.commitments (space_id, created_at desc, id);
-- Para que borrar una cuenta no recorra la tabla entera.
create index commitments_proposed_by_idx on public.commitments (proposed_by);
create index commitments_signed_by_idx on public.commitments (signed_by);

-- ---------------------------------------------------------------------
-- Lo firmado no se toca.
--
-- pg_trigger_depth() > 1 solo pasa cuando la orden viene de una cascada de la
-- base (borrar el espacio o una cuenta). Una orden directa, de quien sea,
-- llega con profundidad 1.
-- ---------------------------------------------------------------------
create function public.commitments_keep_sealed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.signed_at is not null then
    if pg_trigger_depth() > 1 then
      if tg_op = 'DELETE' then
        return old;
      end if;
      -- Solo se permite soltar el enlace a una cuenta borrada.
      if (new.proposed_by is null or new.proposed_by = old.proposed_by)
         and (new.signed_by is null or new.signed_by = old.signed_by)
         and to_jsonb(new) - 'proposed_by' - 'signed_by' = to_jsonb(old) - 'proposed_by' - 'signed_by' then
        return new;
      end if;
    end if;
    raise exception 'Este compromiso ya está firmado: no se puede cambiar ni borrar.' using errcode = 'P0001';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end $$;

-- Un pendiente cuyo autor ya no existe no lo puede firmar nadie: se borra.
create function public.commitments_drop_orphan() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.commitments c where c.id = new.id;
  return null;
end $$;

-- TRUNCATE no dispara los triggers por fila: se rechaza aparte, venga de donde
-- venga (también si llega en cascada desde otra tabla).
create function public.commitments_no_truncate() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  raise exception 'Los compromisos no se pueden vaciar.' using errcode = 'P0001';
end $$;

revoke execute on function public.commitments_keep_sealed(), public.commitments_drop_orphan(), public.commitments_no_truncate()
  from public, anon, authenticated;

-- En pausa no se crea ni se cambia nada (el nombre empieza por «a_» para que
-- corra antes que los demás triggers).
create trigger a_paused_guard before insert or update on public.commitments
  for each row execute function public.guard_paused_space();
create trigger commitments_keep_sealed before update or delete on public.commitments
  for each row execute function public.commitments_keep_sealed();
create trigger commitments_drop_orphan after update on public.commitments
  for each row when (old.proposed_by is not null and new.proposed_by is null and new.signed_at is null)
  execute function public.commitments_drop_orphan();
create trigger commitments_no_truncate before truncate on public.commitments
  for each statement execute function public.commitments_no_truncate();

-- ---------------------------------------------------------------------
-- RLS: los leen las personas del espacio. No hay políticas de escritura
-- porque authenticated no tiene permiso de escribir.
-- ---------------------------------------------------------------------
alter table public.commitments enable row level security;

create policy commitments_select on public.commitments for select to authenticated
  using (space_id in (select public.my_space_ids()));

-- Supabase da todos los permisos por defecto: se quitan (TRUNCATE incluido) y
-- se vuelve a dar solo lo necesario.
revoke all on public.commitments from public, anon, authenticated, service_role;
grant select on public.commitments to authenticated;
grant select, insert, update, delete on public.commitments to service_role;

-- ---------------------------------------------------------------------
-- Comprobaciones comunes (solo las llaman las funciones de abajo).
-- ---------------------------------------------------------------------
-- Ser del espacio, que no esté en pausa y, si hace falta, que sean dos. El
-- bloqueo compartido hace fila con pause_space() y con la purga.
create function public.commitment_space_open(p_space uuid, p_needs_partner boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null or not public.is_member(p_space, v_user) then
    raise exception 'No haces parte de ese espacio.' using errcode = 'P0001';
  end if;
  perform 1 from public.spaces s where s.id = p_space for share;
  if public.space_is_paused(p_space) then
    raise exception 'Este espacio está en pausa: por ahora no se puede enviar ni cambiar nada.' using errcode = 'P0001';
  end if;
  if p_needs_partner and (select count(*) from public.space_members m where m.space_id = p_space) < 2 then
    raise exception 'Para esto hace falta que la otra persona esté en el espacio.' using errcode = 'P0001';
  end if;
end $$;

-- Deja la fila bloqueada y la devuelve. Uno ajeno responde igual que uno que
-- no existe.
create function public.lock_commitment(p_id uuid, p_needs_partner boolean) returns public.commitments
language plpgsql security definer set search_path = '' as $$
declare
  v_space uuid;
  v_row public.commitments%rowtype;
begin
  select c.space_id into v_space from public.commitments c
  where c.id = p_id and c.space_id in (select public.my_space_ids());
  if v_space is null then
    raise exception 'Ese compromiso ya no existe.' using errcode = 'P0001';
  end if;
  perform public.commitment_space_open(v_space, p_needs_partner);
  select c.* into v_row from public.commitments c where c.id = p_id for update;
  if v_row.id is null then
    raise exception 'Ese compromiso ya no existe.' using errcode = 'P0001';
  end if;
  return v_row;
end $$;

revoke execute on function public.commitment_space_open(uuid, boolean), public.lock_commitment(uuid, boolean)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Proponer, cambiar, retirar, pedir un cambio y firmar.
-- ---------------------------------------------------------------------
-- Topes, como en el resto: 30 por hora por persona y 500 por espacio.
create function public.propose_commitment(p_space uuid, p_title text, p_detail text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_id uuid;
begin
  perform public.commitment_space_open(p_space, true);
  perform pg_advisory_xact_lock(hashtextextended('noticas:commitments:' || p_space::text, 0));
  if (select count(*) from public.commitments c where c.proposed_by = v_user and c.created_at > now() - interval '1 hour') >= 30 then
    raise exception 'Demasiados compromisos seguidos. Intenta en un rato.' using errcode = 'P0001';
  end if;
  if (select count(*) from public.commitments c where c.space_id = p_space) >= 500 then
    raise exception 'Este espacio llegó al máximo de 500 compromisos.' using errcode = 'P0001';
  end if;
  insert into public.commitments (space_id, proposed_by, title, detail)
  values (p_space, v_user, btrim(p_title), nullif(btrim(p_detail), ''))
  returning id into v_id;
  return v_id;
end $$;

-- Cambiar el texto sube la versión y atiende el pedido de cambio. Quien edita
-- dice qué versión y qué pedido vio: así no pisa un texto más nuevo ni borra un
-- pedido que no llegó a leer.
create function public.edit_commitment(p_id uuid, p_revision integer, p_request_revision integer, p_title text, p_detail text default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_row public.commitments := public.lock_commitment(p_id, true);
  v_revision integer;
begin
  if v_row.signed_at is not null then
    raise exception 'Este compromiso ya está firmado: no se puede cambiar ni borrar.' using errcode = 'P0001';
  end if;
  if v_row.proposed_by is distinct from auth.uid() then
    raise exception 'Solo quien lo propuso puede cambiarlo.' using errcode = 'P0001';
  end if;
  if v_row.revision is distinct from p_revision then
    raise exception 'El texto cambió mientras lo editabas. Revisa la nueva versión antes de guardar.' using errcode = 'P0001';
  end if;
  if v_row.request_revision is distinct from p_request_revision then
    raise exception 'Te pidieron un cambio mientras editabas. Léelo antes de guardar.' using errcode = 'P0001';
  end if;
  update public.commitments c
  set title = btrim(p_title), detail = nullif(btrim(p_detail), ''), change_request = null,
      revision = c.revision + 1, updated_at = now()
  where c.id = p_id
  returning c.revision into v_revision;
  return v_revision;
end $$;

create function public.withdraw_commitment(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_row public.commitments := public.lock_commitment(p_id, false);
begin
  if v_row.signed_at is not null then
    raise exception 'Este compromiso ya está firmado: no se puede cambiar ni borrar.' using errcode = 'P0001';
  end if;
  if v_row.proposed_by is distinct from auth.uid() then
    raise exception 'Solo quien lo propuso puede retirarlo.' using errcode = 'P0001';
  end if;
  delete from public.commitments c where c.id = p_id;
end $$;

create function public.request_commitment_change(p_id uuid, p_revision integer, p_message text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_row public.commitments := public.lock_commitment(p_id, true);
begin
  if v_row.signed_at is not null then
    raise exception 'Este compromiso ya está firmado: no se puede cambiar ni borrar.' using errcode = 'P0001';
  end if;
  if v_row.proposed_by = auth.uid() then
    raise exception 'El cambio lo pide la otra persona: tú puedes editarlo.' using errcode = 'P0001';
  end if;
  if v_row.revision is distinct from p_revision then
    raise exception 'El texto cambió mientras lo leías. Revisa la nueva versión.' using errcode = 'P0001';
  end if;
  update public.commitments c
  set change_request = btrim(p_message), request_revision = c.request_revision + 1, updated_at = now()
  where c.id = p_id;
end $$;

-- Firma la otra persona, sobre la versión que leyó. Repetir la misma firma
-- (un doble toque) no cambia nada y devuelve la misma fecha.
create function public.sign_commitment(p_id uuid, p_revision integer) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  v_row public.commitments := public.lock_commitment(p_id, true);
  v_user uuid := auth.uid();
  v_at timestamptz;
begin
  if v_row.signed_at is not null then
    if v_row.signed_by = v_user and v_row.revision = p_revision then
      return v_row.signed_at;
    end if;
    raise exception 'Este compromiso ya está firmado: no se puede cambiar ni borrar.' using errcode = 'P0001';
  end if;
  if v_row.proposed_by = v_user then
    raise exception 'La firma es de la otra persona: tú lo propusiste.' using errcode = 'P0001';
  end if;
  if v_row.revision is distinct from p_revision then
    raise exception 'El texto cambió mientras lo leías. Revisa la nueva versión antes de firmar.' using errcode = 'P0001';
  end if;
  update public.commitments c
  set signed_by = v_user, signed_at = now(), change_request = null, updated_at = now(),
      proposer_name = (select p.display_name from public.profiles p where p.id = c.proposed_by),
      signer_name = (select p.display_name from public.profiles p where p.id = v_user)
  where c.id = p_id
  returning c.signed_at into v_at;
  return v_at;
end $$;

revoke execute on function
  public.propose_commitment(uuid, text, text), public.edit_commitment(uuid, integer, integer, text, text),
  public.withdraw_commitment(uuid), public.request_commitment_change(uuid, integer, text),
  public.sign_commitment(uuid, integer)
  from public, anon, authenticated;
grant execute on function
  public.propose_commitment(uuid, text, text), public.edit_commitment(uuid, integer, integer, text, text),
  public.withdraw_commitment(uuid), public.request_commitment_change(uuid, integer, text),
  public.sign_commitment(uuid, integer)
  to authenticated, service_role;

-- ---------------------------------------------------------------------
-- export_my_data: igual que antes (incluida la omisión de lo recibido sin
-- abrir) y con los compromisos que quien descarga propuso o firmó.
-- ---------------------------------------------------------------------
create or replace function public.export_my_data(p_space uuid default null) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'exported_at', now(),
    'space_id', p_space,
    'profile', (select to_jsonb(p) from public.profiles p where p.id = auth.uid()),
    'notes_written', coalesce((select jsonb_agg(to_jsonb(n) - 'notified_at' - 'reaction_notified_at' order by n.created_at) from public.notes n
      where n.author_id = auth.uid() and (p_space is null or n.space_id = p_space)), '[]'::jsonb),
    'notes_received', coalesce((select jsonb_agg(
        to_jsonb(n) - 'notified_at' - 'reaction_notified_at' - 'author_archived_at'
          - (case when exists (select 1 from public.note_reads nr where nr.note_id = n.id and nr.user_id = auth.uid())
                  then '{}'::text[] else array['content', 'music_url', 'signature_path'] end)
        order by n.delivered_at) from public.notes n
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
    'dedications', coalesce((select jsonb_agg(to_jsonb(d) order by d.created_at) from public.dedications d
      where d.author_id = auth.uid() and (p_space is null or d.space_id = p_space)), '[]'::jsonb),
    'commitments', coalesce((select jsonb_agg(to_jsonb(c) order by c.created_at) from public.commitments c
      where (c.proposed_by = auth.uid() or c.signed_by = auth.uid()) and (p_space is null or c.space_id = p_space)), '[]'::jsonb),
    'notification_preferences', (select to_jsonb(np) from public.notification_preferences np where np.user_id = auth.uid())
  )
$$;
revoke execute on function public.export_my_data(uuid) from public, anon, authenticated;
grant execute on function public.export_my_data(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';

commit;
