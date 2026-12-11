-- =====================================================================
-- Noticas — fase 2: papelería (cuaderno, tintas, estampillas, firma) y
-- vales de cariño.
-- =====================================================================

-- Hoja de cuaderno como cuarto tipo de papel. (El valor nuevo no se usa
-- en esta misma migración, así que puede ir dentro de la transacción.)
alter type public.paper_style add value if not exists 'cuaderno';

create type public.ink_color  as enum ('grafito', 'azul', 'sepia', 'bosque');
create type public.stamp_kind as enum ('ninguna', 'cafe', 'hoja', 'luna', 'sol', 'pajaro', 'montana');

-- ---------------------------------------------------------------------
-- Firma dibujada a mano: un único trazo SVG (solo comandos M, L, Q y
-- números), en un lienzo de 300 × 100. Nunca se interpreta como HTML.
-- ---------------------------------------------------------------------
alter table public.profiles
  add column signature_path text
  check (signature_path is null or (char_length(signature_path) between 4 and 8000
                                    and signature_path ~ '^[MLQ0-9 .,-]+$'));
grant update (signature_path) on public.profiles to authenticated;

alter table public.notes
  add column ink            public.ink_color  not null default 'grafito',
  add column stamp          public.stamp_kind not null default 'ninguna',
  add column signed         boolean           not null default true,
  -- Copia de la firma en el momento de enviar: si alguien cambia su firma
  -- después, las notas ya enviadas conservan la de ese día.
  add column signature_path text;
grant update (ink, stamp, signed) on public.notes to authenticated;

-- La copia de la firma la pone siempre la base de datos; lo que mande el
-- cliente en esa columna se ignora. (Se ejecuta después de
-- notes_before_write por orden alfabético.)
create function public.notes_snapshot_signature() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'sent' and new.signed then
    if tg_op = 'INSERT' or old.status = 'draft' then
      new.signature_path := (select p.signature_path from public.profiles p where p.id = new.author_id);
    else
      new.signature_path := old.signature_path;
    end if;
  else
    new.signature_path := null;
  end if;
  return new;
end $$;
create trigger notes_snapshot_signature before insert or update on public.notes
  for each row execute function public.notes_snapshot_signature();

-- ---------------------------------------------------------------------
-- Vales de cariño: pequeños detalles que una persona le regala a la otra
-- ("un café, yo invito"). Quien lo recibe decide cuándo usarlo.
-- ---------------------------------------------------------------------
create type public.voucher_status as enum ('guardado', 'usado');

create table public.vouchers (
  id           uuid primary key default gen_random_uuid(),
  space_id     uuid not null references public.spaces (id) on delete cascade,
  author_id    uuid not null references public.profiles (id) on delete cascade,
  recipient_id uuid not null references public.profiles (id) on delete cascade,
  title        text not null check (char_length(btrim(title)) between 1 and 60),
  detail       text check (detail is null or char_length(detail) <= 240),
  paper_color  public.paper_color not null default 'mantequilla',
  stamp        public.stamp_kind  not null default 'cafe',
  status       public.voucher_status not null default 'guardado',
  used_at      timestamptz,
  created_at   timestamptz not null default now(),
  check (author_id <> recipient_id)
);
create index vouchers_recipient_idx on public.vouchers (recipient_id, created_at desc);
create index vouchers_author_idx on public.vouchers (author_id, created_at desc);

create function public.vouchers_before_write() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if (select count(*) from public.vouchers v
        where v.author_id = new.author_id and v.created_at > now() - interval '1 hour') >= 20 then
      raise exception 'Demasiados vales seguidos. Intenta en un rato.' using errcode = 'check_violation';
    end if;
    if not (public.is_member(new.space_id, new.author_id) and public.is_member(new.space_id, new.recipient_id)) then
      raise exception 'Solo puedes regalarle vales a la persona de tu espacio' using errcode = 'check_violation';
    end if;
    new.status := 'guardado';
    new.used_at := null;
    new.created_at := now();
  else
    if old.status = 'usado' then
      raise exception 'Este vale ya se usó' using errcode = 'check_violation';
    end if;
    new.used_at := case when new.status = 'usado' then now() else null end;
  end if;
  return new;
end $$;
create trigger vouchers_before_write before insert or update on public.vouchers
  for each row execute function public.vouchers_before_write();

alter table public.vouchers enable row level security;

create policy vouchers_select on public.vouchers for select to authenticated
  using (author_id = auth.uid() or recipient_id = auth.uid());
create policy vouchers_insert on public.vouchers for insert to authenticated
  with check (author_id = auth.uid() and recipient_id = public.my_partner_id() and space_id = public.my_space_id());
-- Solo quien lo recibe puede usarlo, y solo puede cambiar el estado.
create policy vouchers_update on public.vouchers for update to authenticated
  using (recipient_id = auth.uid()) with check (recipient_id = auth.uid());
-- Quien lo regaló puede retirarlo mientras no se haya usado.
create policy vouchers_delete on public.vouchers for delete to authenticated
  using (author_id = auth.uid() and status = 'guardado');
revoke update on public.vouchers from authenticated;
grant update (status) on public.vouchers to authenticated;
revoke all on public.vouchers from anon;

-- Exportación: ahora incluye vales.
create or replace function public.export_my_data() returns jsonb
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
    'vouchers', coalesce((select jsonb_agg(to_jsonb(v)) from public.vouchers v where v.author_id = auth.uid() or v.recipient_id = auth.uid()), '[]'::jsonb),
    'notification_preferences', (select to_jsonb(np) from public.notification_preferences np where np.user_id = auth.uid())
  )
$$;
revoke execute on function public.export_my_data() from anon, public;
grant execute on function public.export_my_data() to authenticated;
revoke execute on function public.notes_snapshot_signature(), public.vouchers_before_write() from anon, public;

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.vouchers;
  end if;
end $$;
