-- =====================================================================
-- Noticas — editar una notica ya entregada y ver, con discreción, si la
-- otra persona la abrió.
--
-- 1. Editar. Quien escribió una notica puede cambiar su texto y su canción
--    después de entregada; nada más. La marca `edited_at` la pone solo la
--    base: el cliente no puede escribirla (no hay permiso de UPDATE sobre la
--    columna) y el trigger la recalcula de todos modos.
--
-- 2. Lecturas. Hasta ahora `note_reads` era privada de quien lee y el
--    remitente nunca supo si su notica se abrió. Esa promesa cambia: cada
--    persona decide si comparte cuándo lee (`profiles.share_reads`, activado
--    por defecto). `note_reads` sigue sin ser legible por el remitente:
--    lo único que se abre es la función `note_read_status`, que contesta solo
--    sobre noticas que escribió quien llama, solo con lo que leyó la otra
--    persona y solo si las dos comparten sus lecturas.
--
--    Lo que garantiza el interruptor: la otra persona no ve CUÁNDO lees. No
--    garantiza que no pueda notar que está apagado: `profiles_select` deja a
--    quien comparte espacio leer el perfil entero, `share_reads` incluido.
--    Y el permiso se mira en el momento de leer: cada lectura guarda en
--    `note_reads.shared` lo que valía el interruptor entonces, de modo que
--    volver a encenderlo no destapa lo que se leyó mientras estaba apagado.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Columnas nuevas
-- ---------------------------------------------------------------------
alter table public.notes add column edited_at timestamptz;

alter table public.profiles add column share_reads boolean not null default true;
-- Cada persona cambia solo la suya (profiles_update ya exige id = auth.uid()).
grant update (share_reads) on public.profiles to authenticated;

-- Si la lectura se puede mostrar, decidido al momento de leer. Las lecturas
-- que ya existían se hicieron cuando todo se compartía: quedan en true.
alter table public.note_reads add column shared boolean not null default true;

-- ---------------------------------------------------------------------
-- note_reads_before_write: el cliente no fija cuándo leyó ni si se comparte.
-- (markRead hace un upsert que no pisa nada, pero el permiso de la tabla
-- deja escribir cualquier columna, así que lo fija la base.)
--   * INSERT: read_at = now() y shared = lo que valga share_reads en ese
--     instante. Así no se puede falsear ni retrasar la hora de lectura.
--   * UPDATE: read_at y shared se quedan como estaban.
-- El service_role (tareas del servidor) queda fuera de estas reglas.
-- ---------------------------------------------------------------------
create function public.note_reads_before_write() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  -- Dentro de SECURITY DEFINER current_user es el dueño de la función: el
  -- rol se lee de los claims del JWT, igual que en notes_before_write.
  is_service boolean := coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '') = 'service_role';
begin
  if is_service then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.read_at := now();
    new.shared := coalesce((select p.share_reads from public.profiles p where p.id = new.user_id), true);
  else
    new.read_at := old.read_at;
    new.shared := old.shared;
  end if;
  return new;
end $$;

create trigger note_reads_before_write before insert or update on public.note_reads
  for each row execute function public.note_reads_before_write();
revoke execute on function public.note_reads_before_write() from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- notes_before_write: una notica entregada solo cambia de texto y canción.
-- Se redefine completa (create or replace) sobre la versión de la migración
-- de espacios; lo nuevo está marcado con «NUEVO».
-- ---------------------------------------------------------------------
create or replace function public.notes_before_write() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  -- Ojo: dentro de SECURITY DEFINER current_user es el dueño de la
  -- función, así que el rol se lee de los claims del JWT.
  is_service boolean := coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '') = 'service_role';
  -- NUEVO: ya llegó a quien la recibe (antes de eso nadie más la ve).
  was_delivered boolean := false;
begin
  new.updated_at := now();

  if tg_op = 'INSERT' then
    if not is_service then
      new.notified_at := null;
      new.reaction_notified_at := null;
      new.edited_at := null;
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
    was_delivered := old.status = 'sent' and old.delivered_at <= now();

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
      -- NUEVO: la marca de «editada» solo la pone la base, y solo cuando el
      -- texto o la canción cambian de verdad en una notica que ya llegó.
      -- Volver a guardar lo mismo no la mueve; editar un borrador o algo
      -- sellado tampoco: nadie lo había visto.
      new.edited_at := case
        when was_delivered and (new.content is distinct from old.content or new.music_url is distinct from old.music_url)
          then now()
        else old.edited_at
      end;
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

  -- NUEVO: ya entregada, solo el texto y la canción (y archivarla, que es
  -- cosa del autor). El papel, la tinta, la estampilla, el tipo, el título
  -- del sobre y la respuesta quedan como llegaron. scheduled_at no se
  -- compara: más abajo vuelve siempre a su valor.
  if tg_op = 'UPDATE' and was_delivered and not is_service then
    if new.paper_color is distinct from old.paper_color
       or new.paper_style is distinct from old.paper_style
       or new.ink is distinct from old.ink
       or new.stamp is distinct from old.stamp
       or new.signed is distinct from old.signed
       or new.note_kind is distinct from old.note_kind
       or new.envelope_title is distinct from old.envelope_title
       or new.parent_note_id is distinct from old.parent_note_id then
      raise exception 'Una notica ya entregada solo permite cambiar su texto y su canción.' using errcode = 'P0001';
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

-- ---------------------------------------------------------------------
-- Ver si la otra persona abrió una notica.
--
-- Devuelve (nota, cuándo la abrió) solo cuando se cumple todo:
--   * quien llama es el autor y sigue en el espacio de la notica;
--   * la notica ya fue entregada (una programada o un borrador no tiene
--     lecturas posibles);
--   * la lectura es de la otra persona (el destinatario), nunca la propia;
--   * esa lectura se hizo compartiendo (note_reads.shared, fijado al leer:
--     encender el interruptor después no destapa lecturas anteriores);
--   * el destinatario sigue compartiendo (profiles.share_reads), de modo
--     que apagarlo también oculta lo que se leyó antes;
--   * y quien llama también comparte las suyas: la regla es de dos vías,
--     quien apaga esto ni ve ni es visto.
-- Sin lectura visible no hay fila, sea porque no se abrió o porque no se
-- comparte. Ojo: eso no oculta el interruptor en sí, que la otra persona
-- puede leer en profiles. Se aceptan hasta 200 notas por llamada.
-- ---------------------------------------------------------------------
create function public.note_read_status(p_notes uuid[])
returns table (note_id uuid, read_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select r.note_id, r.read_at
  from public.notes n
  join public.note_reads r on r.note_id = n.id and r.user_id = n.recipient_id
  join public.profiles reader on reader.id = n.recipient_id
  join public.profiles me on me.id = auth.uid()
  where n.id = any (p_notes[1:200])
    and n.author_id = auth.uid()
    and n.space_id in (select public.my_space_ids())
    and n.status = 'sent' and n.delivered_at <= now()
    and r.shared and reader.share_reads and me.share_reads
$$;

revoke execute on function public.note_read_status(uuid[]) from public, anon, authenticated;
grant execute on function public.note_read_status(uuid[]) to authenticated, service_role;

notify pgrst, 'reload schema';
