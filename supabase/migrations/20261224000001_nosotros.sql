-- =====================================================================
-- Noticas — «Nosotros»: una ficha por persona, para no tener que adivinar.
--
-- Cada quien llena la suya, de a poco y todo opcional; la otra persona del
-- espacio la lee. La ficha es de una persona EN un espacio: cuelga de su
-- membresía, así que si la membresía desaparece (la cuenta se borra o el
-- espacio se borra), la ficha se va con ella.
--
-- Solo aditiva: una tabla nueva, políticas, permisos y funciones. No cambia ni
-- borra ninguna tabla, fila ni política que ya exista. Solo se redefine
-- export_my_data (para que «Descargar mis datos» traiga la ficha propia); el
-- resto de esa función queda igual.
--
-- Va DESPUÉS de 20261224000000_compromisos.sql y ANTES de publicar la versión
-- de la app que la usa. La versión anterior sigue funcionando.
--
-- Va entera en una transacción: o queda todo aplicado, o nada.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- Qué se puede guardar. Las claves son fijas (las de lib/card.ts): 80
-- caracteres las cortas y 300 las que piden contar algo. Lo inventado por la
-- persona: hasta 10 pares de nombre (40) y valor (200).
-- ---------------------------------------------------------------------
create function public.is_valid_card_fields(p_fields jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(p_fields) is distinct from 'object' then false else not exists (
    select 1 from jsonb_each(p_fields) e
    where case
      when e.key = any (array[
        'nickname', 'zodiac', 'birthplace',
        'food', 'fruit', 'juice', 'drink', 'dessert', 'ice_cream', 'candy', 'restaurant',
        'color', 'flower', 'song', 'artist', 'movie', 'series', 'book', 'animal', 'favorite_plan',
        'shirt_size', 'pants_size', 'shoe_size', 'ring_size', 'perfume'
      ]) then jsonb_typeof(e.value) <> 'string'
           or char_length(e.value #>> '{}') > 80 or (e.value #>> '{}') !~ '[^[:space:]]'
      when e.key = any (array[
        'disliked_food', 'wishlist', 'makes_me_happy', 'bothers_me', 'comfort_me', 'love_language',
        'allergies', 'calms_me', 'dream_trip', 'goal', 'with_you'
      ]) then jsonb_typeof(e.value) <> 'string'
           or char_length(e.value #>> '{}') > 300 or (e.value #>> '{}') !~ '[^[:space:]]'
      else true
    end
  ) end
$$;

create function public.is_valid_card_extras(p_extras jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select case
    when jsonb_typeof(p_extras) is distinct from 'array' then false
    when jsonb_array_length(p_extras) > 10 then false
    else not exists (
      select 1 from jsonb_array_elements(p_extras) e
      where case when jsonb_typeof(e) <> 'object' then true else
        e - 'label' - 'value' <> '{}'::jsonb
        or jsonb_typeof(e -> 'label') is distinct from 'string'
        or jsonb_typeof(e -> 'value') is distinct from 'string'
        or char_length(e ->> 'label') > 40 or (e ->> 'label') !~ '[^[:space:]]'
        or char_length(e ->> 'value') > 200 or (e ->> 'value') !~ '[^[:space:]]'
      end
    )
  end
$$;

revoke execute on function public.is_valid_card_fields(jsonb), public.is_valid_card_extras(jsonb)
  from public, anon, authenticated;
-- Las usan las restricciones de la tabla al escribir.
grant execute on function public.is_valid_card_fields(jsonb), public.is_valid_card_extras(jsonb)
  to authenticated, service_role;

create table public.profile_cards (
  space_id   uuid not null,
  user_id    uuid not null,
  birthday   date
    constraint profile_cards_birthday_check check (birthday is null or birthday >= date '1900-01-01'),
  fields     jsonb not null default '{}'::jsonb
    constraint profile_cards_fields_check check (public.is_valid_card_fields(fields)),
  extras     jsonb not null default '[]'::jsonb
    constraint profile_cards_extras_check check (public.is_valid_card_extras(extras)),
  updated_at timestamptz not null default now(),
  primary key (space_id, user_id),
  -- La ficha solo existe mientras la persona siga siendo parte del espacio.
  foreign key (space_id, user_id) references public.space_members (space_id, user_id) on delete cascade
);

-- La fecha de cambio la pone la base, una ficha no cambia de dueño ni de
-- espacio y el cumpleaños no puede ser futuro (en la hora de Bogotá).
create function public.profile_cards_before_write() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and (new.space_id <> old.space_id or new.user_id <> old.user_id) then
    raise exception 'Una ficha no cambia de persona ni de espacio.' using errcode = 'check_violation';
  end if;
  if new.birthday > (now() at time zone 'America/Bogota')::date then
    raise exception 'El cumpleaños no puede ser una fecha futura.' using errcode = 'P0001';
  end if;
  new.updated_at := now();
  return new;
end $$;
revoke execute on function public.profile_cards_before_write() from public, anon, authenticated;

-- En pausa no se crea ni se cambia nada (el nombre empieza por «a_» para que
-- corra antes que los demás triggers).
create trigger a_paused_guard before insert or update on public.profile_cards
  for each row execute function public.guard_paused_space();
create trigger profile_cards_before_write before insert or update on public.profile_cards
  for each row execute function public.profile_cards_before_write();

-- ---------------------------------------------------------------------
-- RLS: la leen las personas del espacio; cada quien crea y cambia solo la
-- suya. No hay borrado: vaciar un campo lo quita.
-- ---------------------------------------------------------------------
alter table public.profile_cards enable row level security;

create policy profile_cards_select on public.profile_cards for select to authenticated
  using (space_id in (select public.my_space_ids()));
create policy profile_cards_insert on public.profile_cards for insert to authenticated
  with check (user_id = auth.uid() and space_id in (select public.my_space_ids()));
create policy profile_cards_update on public.profile_cards for update to authenticated
  using (user_id = auth.uid() and space_id in (select public.my_space_ids()))
  with check (user_id = auth.uid() and space_id in (select public.my_space_ids()));

-- Supabase da todos los permisos por defecto: se quitan (TRUNCATE incluido) y
-- se vuelve a dar solo lo necesario.
revoke all on public.profile_cards from public, anon, authenticated, service_role;
grant select, insert, update on public.profile_cards to authenticated;
grant select, insert, update, delete on public.profile_cards to service_role;

-- ---------------------------------------------------------------------
-- Lo inventado se guarda como una lista. Para no pisar lo que se cambió desde
-- otro lado, se junta lo que hay (p_current) con lo que la persona cambió entre
-- lo que vio al abrir (p_base) y lo que envía (p_next).
-- ---------------------------------------------------------------------
create function public.merge_card_extras(p_current jsonb, p_base jsonb, p_next jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  v_merged jsonb;
begin
  select coalesce(jsonb_agg(m.item order by m.source, m.position), '[]'::jsonb) into v_merged
  from (
    -- Lo que envía, en su orden; fuera lo que ya quitaron en otro lado y aquí no se tocó.
    select 1 as source, n.position, n.item
    from jsonb_array_elements(p_next) with ordinality as n(item, position)
    where not (
      exists (select 1 from jsonb_array_elements(p_base) as b(item) where b.item = n.item)
      and not exists (select 1 from jsonb_array_elements(p_current) as c(item) where c.item = n.item)
    )
    union all
    -- Lo que se agregó en otro lado desde que se abrió.
    select 2, c.position, c.item
    from jsonb_array_elements(p_current) with ordinality as c(item, position)
    where not exists (select 1 from jsonb_array_elements(p_base) as b(item) where b.item = c.item)
      and not exists (select 1 from jsonb_array_elements(p_next) as n(item) where n.item = c.item)
  ) as m;
  if jsonb_array_length(v_merged) > 10 then
    raise exception 'Con lo que guardaste desde otro lado serían más de 10 datos tuyos. Quita alguno.' using errcode = 'P0001';
  end if;
  return v_merged;
end $$;
revoke execute on function public.merge_card_extras(jsonb, jsonb, jsonb) from public, anon, authenticated;
-- La llama save_profile_card con los permisos de quien guarda.
grant execute on function public.merge_card_extras(jsonb, jsonb, jsonb) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Guardar una parte de la ficha sin pisar el resto. p_fields trae solo lo que
-- se editó: un texto lo guarda, vacío lo quita; 'birthday' va como
-- 'aaaa-mm-dd'. p_extras nulo (SQL o JSON) deja lo inventado como estaba;
-- p_extras_base es la lista que la persona vio al abrir (sin ella no se quita
-- nada de lo guardado).
-- SECURITY INVOKER: mandan la RLS, los permisos y las restricciones de arriba.
-- ---------------------------------------------------------------------
create function public.save_profile_card(p_space uuid, p_fields jsonb default '{}'::jsonb, p_extras jsonb default null, p_extras_base jsonb default null)
returns void
language plpgsql security invoker set search_path = '' as $$
declare
  v_has_birthday boolean;
  v_birthday date;
  v_set jsonb;
  v_clear text[];
  v_extras jsonb := case when jsonb_typeof(p_extras) = 'null' then null else p_extras end;
  v_base jsonb := case when jsonb_typeof(p_extras_base) = 'array' then p_extras_base else '[]'::jsonb end;
begin
  if jsonb_typeof(p_fields) is distinct from 'object' or (v_extras is not null and jsonb_typeof(v_extras) <> 'array') then
    raise exception 'No pudimos leer lo que escribiste.' using errcode = 'P0001';
  end if;
  v_has_birthday := p_fields ? 'birthday';
  v_birthday := nullif(p_fields ->> 'birthday', '')::date;
  v_set := coalesce((select jsonb_object_agg(e.key, e.value) from jsonb_each(p_fields - 'birthday') e
                     where e.value <> '""'::jsonb and e.value <> 'null'::jsonb), '{}'::jsonb);
  v_clear := array(select e.key from jsonb_each(p_fields - 'birthday') e
                   where e.value = '""'::jsonb or e.value = 'null'::jsonb);
  insert into public.profile_cards as c (space_id, user_id, birthday, fields, extras)
  values (p_space, auth.uid(), v_birthday, v_set, coalesce(v_extras, '[]'::jsonb))
  on conflict (space_id, user_id) do update set
    birthday = case when v_has_birthday then excluded.birthday else c.birthday end,
    fields = (c.fields || excluded.fields) - v_clear,
    extras = case when v_extras is null then c.extras else public.merge_card_extras(c.extras, v_base, v_extras) end;
end $$;

revoke execute on function public.save_profile_card(uuid, jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.save_profile_card(uuid, jsonb, jsonb, jsonb) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- export_my_data: igual que antes (con los compromisos) y con la ficha de
-- quien descarga. La de la otra persona no entra.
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
    'profile_cards', coalesce((select jsonb_agg(to_jsonb(pc)) from public.profile_cards pc
      where pc.user_id = auth.uid() and (p_space is null or pc.space_id = p_space)), '[]'::jsonb),
    'notification_preferences', (select to_jsonb(np) from public.notification_preferences np where np.user_id = auth.uid())
  )
$$;
revoke execute on function public.export_my_data(uuid) from public, anon, authenticated;
grant execute on function public.export_my_data(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';

commit;
