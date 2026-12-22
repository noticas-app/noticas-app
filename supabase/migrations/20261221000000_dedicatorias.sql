-- =====================================================================
-- Noticas — «Nuestra playlist»: canciones dedicadas.
--
-- Una dedicatoria es una canción de YouTube o Spotify con un mensaje corto
-- (hasta 140 caracteres) que una persona le deja a la otra sin escribir una
-- notica. La playlist del espacio junta las dedicatorias con las canciones de
-- las noticas que quien mira ya puede ver (space_playlist()).
--
-- Solo aditiva: una tabla nueva, índices, políticas, permisos y funciones.
-- No cambia ni borra ninguna fila ni columna que ya exista. Solo se redefine
-- export_my_data (para que «Descargar mis datos» traiga las dedicatorias
-- propias); el resto de esa función queda igual.
--
-- Ejecutar ANTES de publicar la versión de la app que la usa. La versión
-- anterior sigue funcionando: no conoce la tabla ni la función nuevas.
-- =====================================================================

-- ---------------------------------------------------------------------
-- La tabla. Sin update: una dedicatoria no se edita, se borra y se hace otra.
-- El autor se va con su cuenta (como sus noticas) y todo se va con el espacio.
-- ---------------------------------------------------------------------
create table public.dedications (
  id         uuid primary key default gen_random_uuid(),
  space_id   uuid not null references public.spaces (id) on delete cascade,
  author_id  uuid not null references public.profiles (id) on delete cascade,
  -- Solo YouTube y Spotify. La forma exacta (ids, tipos) la valida la app con
  -- parseSong() (lib/song.ts); aquí queda el filtro grueso: https, host de la
  -- lista, sin espacios y de tamaño acotado.
  music_url  text not null
    constraint dedications_music_url_check check (
      char_length(music_url) <= 500
      and music_url ~* '^https://((www\.|m\.|music\.)?youtube\.com|youtu\.be|open\.spotify\.com)/'
      and music_url !~ '[[:space:][:cntrl:]]'
    ),
  message    text
    constraint dedications_message_check check (message is null or char_length(message) between 1 and 140),
  created_at timestamptz not null default now()
);

-- La lista de un espacio, de la más nueva a la más vieja.
create index dedications_space_idx on public.dedications (space_id, created_at desc, id);
-- Para que borrar una cuenta (cascada por autor) no recorra la tabla entera.
create index dedications_author_idx on public.dedications (author_id);

-- Las canciones de las noticas de un espacio (space_playlist), sin recorrer
-- todas las noticas.
create index notes_music_idx on public.notes (space_id, delivered_at desc)
  where status = 'sent' and music_url is not null;

-- ---------------------------------------------------------------------
-- Triggers. La fecha la pone la base (un cliente no puede adelantar ni
-- atrasar una dedicatoria) y los topes valen para cualquier cuenta nueva.
--   * Hasta 30 canciones por hora por persona.
--   * Hasta 500 canciones dedicadas por espacio, como los recuerdos.
-- ---------------------------------------------------------------------
create function public.dedications_before_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  is_service boolean := coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '') = 'service_role';
begin
  if not public.is_member(new.space_id, new.author_id) then
    raise exception 'Solo puedes dedicar canciones en un espacio tuyo' using errcode = 'check_violation';
  end if;
  if not is_service then
    new.created_at := now();
  end if;
  -- Pone en fila las altas simultáneas del espacio para que el tope valga.
  perform pg_advisory_xact_lock(hashtextextended('noticas:dedications:' || new.space_id::text, 0));
  if (select count(*) from public.dedications d where d.author_id = new.author_id and d.created_at > now() - interval '1 hour') >= 30 then
    raise exception 'Demasiadas canciones seguidas. Intenta en un rato.' using errcode = 'P0001';
  end if;
  if (select count(*) from public.dedications d where d.space_id = new.space_id) >= 500 then
    raise exception 'Este espacio llegó al máximo de 500 canciones dedicadas.' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke execute on function public.dedications_before_insert() from public, anon, authenticated;
create trigger dedications_before_insert before insert on public.dedications
  for each row execute function public.dedications_before_insert();

-- En pausa no se crea nada (el nombre empieza por «a_» para que corra antes
-- que los demás triggers). Borrar queda bloqueado por la política restrictiva.
create trigger a_paused_guard before insert on public.dedications
  for each row execute function public.guard_paused_space();

-- ---------------------------------------------------------------------
-- RLS: la ven las dos personas del espacio; cada quien crea y borra las suyas.
-- ---------------------------------------------------------------------
alter table public.dedications enable row level security;

create policy dedications_select on public.dedications for select to authenticated
  using (space_id in (select public.my_space_ids()));
create policy dedications_insert on public.dedications for insert to authenticated
  with check (author_id = auth.uid() and space_id in (select public.my_space_ids()));
create policy dedications_delete on public.dedications for delete to authenticated
  using (author_id = auth.uid() and space_id in (select public.my_space_ids()));
-- En pausa no se borra (las políticas restrictivas se suman a las de arriba).
create policy dedications_paused_delete on public.dedications as restrictive for delete to authenticated
  using (space_id not in (select public.my_paused_space_ids()));

-- Permisos: Supabase no concede nada solo. anon no recibe nada y authenticated
-- solo lo que usa la app (no hay update).
revoke all on public.dedications from public, anon, authenticated;
grant select, insert, delete on public.dedications to authenticated;
grant select, insert, update, delete on public.dedications to service_role;

-- ---------------------------------------------------------------------
-- La playlist del espacio: dedicatorias + canciones de noticas, de la más
-- nueva a la más vieja. SECURITY INVOKER: la RLS de notes y dedications sigue
-- mandando; aquí se repiten las reglas de lo que todavía no se puede ver para
-- que no dependan de nada más.
--
-- De las noticas solo salen las que:
--   * ya se entregaron (status = 'sent' y delivered_at <= now()): ni borradores
--     ni programadas, ni siquiera para quien las escribió;
--   * llevan un enlace de YouTube o Spotify (el resto no es una canción);
--   * son de quien llama (las que escribió), o son para quien llama y ya las
--     abrió (existe su fila en note_reads). Una recibida sin abrir no sale.
-- Una notica borrada deja de existir, y con ella su canción.
--
-- El mensaje de una notica es el inicio de su texto (140 caracteres como mucho,
-- en una sola línea). Sin sesión no devuelve nada. Los «caracteres» son puntos
-- de código (char_length y left lo son en una base UTF8), igual que en
-- lib/playlist.ts: un emoji cuenta como uno y nunca se parte por la mitad.
--
-- p_limit va de 1 a 1000 (500 canciones dedicadas por espacio es el tope de
-- dedicatorias; la app pide hasta 500 y trae el doble para que un enlace que
-- no se pueda incrustar no se coma el cupo). Orden: created_at desc, id: el
-- mismo que usa lib/playlist.ts.
-- ---------------------------------------------------------------------
create function public.space_playlist(p_space uuid, p_limit integer default 100)
returns table (source text, id uuid, note_id uuid, author_id uuid, music_url text, message text, created_at timestamptz)
language sql stable security invoker set search_path = '' as $$
  select q.source, q.id, q.note_id, q.author_id, q.music_url, q.message, q.created_at
  from (
    select 'dedication'::text as source, d.id, null::uuid as note_id, d.author_id, d.music_url, d.message, d.created_at
    from public.dedications d
    where d.space_id = p_space
    union all
    select 'note'::text, n.id, n.id, n.author_id, n.music_url,
           nullif(case when char_length(c.line) > 140 then rtrim(left(c.line, 139)) || '…' else c.line end, ''),
           n.delivered_at
    from public.notes n
    cross join lateral (select btrim(regexp_replace(n.content, '[[:space:]]+', ' ', 'g')) as line) c
    where n.space_id = p_space
      and n.status = 'sent' and n.delivered_at <= now()
      and n.music_url ~* '^https://((www\.|m\.|music\.)?youtube\.com|youtu\.be|open\.spotify\.com)/'
      and (n.author_id = auth.uid()
           or (n.recipient_id = auth.uid()
               and exists (select 1 from public.note_reads r where r.note_id = n.id and r.user_id = auth.uid())))
  ) q
  where auth.uid() is not null
  order by q.created_at desc, q.id
  limit least(greatest(coalesce(p_limit, 100), 1), 1000)
$$;

revoke execute on function public.space_playlist(uuid, integer) from public, anon, authenticated;
grant execute on function public.space_playlist(uuid, integer) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- export_my_data: igual que antes (incluida la omisión de lo recibido sin
-- abrir) y con las dedicatorias que escribió quien descarga. Las de la otra
-- persona no entran, como los recuerdos y los planes.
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
    'notification_preferences', (select to_jsonb(np) from public.notification_preferences np where np.user_id = auth.uid())
  )
$$;

revoke execute on function public.export_my_data(uuid) from public, anon, authenticated;
grant execute on function public.export_my_data(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
