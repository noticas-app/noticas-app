-- =====================================================================
-- Noticas — efectos al abrir.
--
-- Quien escribe elige qué pasa la primera vez que la otra persona abre la
-- notica: nada, confeti, escarcha o pétalos. Como el papel y la estampilla,
-- después de entregada no cambia.
--
-- De paso, «Descargar mis datos» deja de traer el texto, el enlace y la
-- firma de lo recibido que todavía no se ha abierto.
--
-- Ejecutar ANTES de publicar la versión de la app que la usa: la app lee
-- `notes.opening_effect`. La versión anterior sigue funcionando.
-- =====================================================================

alter table public.notes
  add column opening_effect text not null default 'ninguno'
    constraint notes_opening_effect_check check (opening_effect in ('ninguno', 'confeti', 'escarcha', 'petalos'));
-- El insert y el select son permisos de tabla; el update es por columna.
grant update (opening_effect) on public.notes to authenticated;

-- ---------------------------------------------------------------------
-- notes_before_write: se redefine completa sobre la versión de la migración
-- de edición y lecturas; lo nuevo es `opening_effect` en lo que no cambia
-- después de entregada.
-- ---------------------------------------------------------------------
create or replace function public.notes_before_write() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  -- Ojo: dentro de SECURITY DEFINER current_user es el dueño de la
  -- función, así que el rol se lee de los claims del JWT.
  is_service boolean := coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '') = 'service_role';
  -- Ya llegó a quien la recibe (antes de eso nadie más la ve).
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
      -- La marca de «editada» solo la pone la base, y solo cuando el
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

  -- Ya entregada, solo el texto y la canción (y archivarla, que es
  -- cosa del autor). El papel, la tinta, la estampilla, el efecto, el tipo, el título
  -- del sobre y la respuesta quedan como llegaron. scheduled_at no se
  -- compara: más abajo vuelve siempre a su valor.
  if tg_op = 'UPDATE' and was_delivered and not is_service then
    if new.paper_color is distinct from old.paper_color
       or new.paper_style is distinct from old.paper_style
       or new.ink is distinct from old.ink
       or new.stamp is distinct from old.stamp
       or new.opening_effect is distinct from old.opening_effect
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
-- export_my_data: igual que antes, salvo que lo recibido y sin abrir sale
-- sin texto, enlace ni firma (se puede volver a descargar después de abrirlo).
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
    'notification_preferences', (select to_jsonb(np) from public.notification_preferences np where np.user_id = auth.uid())
  )
$$;

revoke execute on function public.export_my_data(uuid) from public, anon, authenticated;
grant execute on function public.export_my_data(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
