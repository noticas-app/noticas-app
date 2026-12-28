-- =====================================================================
-- Noticas — «Nuestra playlist»: reactions, one short comment, the heard signal
-- and pending news.
--
-- For every song in the playlist (dedication or note song):
--   * one reaction and one comment of up to 140 characters per person;
--   * when the other person taps play, whoever added the song sees that it
--     was heard;
--   * what is new from the other person counts as pending until the playlist
--     is visited.
--
-- Visibility rule (same as space_playlist()): both people of the space see a
-- dedication; a note song is visible only once the note has been delivered and
-- the viewer wrote it or has opened it.
--
-- Additive only: new tables, indexes, policies, grants and functions. No
-- existing table, row or policy is changed or removed. The only redefinition is
-- export_my_data (so that the data download includes the new data); the rest of
-- that function is unchanged.
--
-- Run BEFORE publishing the app version that uses it. The previous version
-- keeps working: it does not know about the new tables or functions.
--
-- It runs in a single transaction: either everything is applied or nothing is.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- Tables. Every row goes away with its song (dedication or note), with the
-- account of whoever wrote it and with the space.
--
-- `music_url` keeps the link the row refers to: a note's link can change after
-- delivery, and what was said about the previous song must not show up on the
-- new one.
-- ---------------------------------------------------------------------
create table public.song_feedback (
  id            uuid primary key default gen_random_uuid(),
  space_id      uuid not null references public.spaces (id) on delete cascade,
  user_id       uuid not null references public.profiles (id) on delete cascade,
  dedication_id uuid references public.dedications (id) on delete cascade,
  note_id       uuid references public.notes (id) on delete cascade,
  music_url     text not null
    constraint song_feedback_music_url_check check (char_length(music_url) <= 500),
  reaction      public.reaction_kind,
  reacted_at    timestamptz,
  comment       text
    constraint song_feedback_comment_check check (comment is null or (char_length(comment) between 1 and 140 and comment ~ '[^[:space:]]')),
  commented_at  timestamptz,
  constraint song_feedback_one_song_check check (num_nonnulls(dedication_id, note_id) = 1),
  constraint song_feedback_not_empty_check check (reaction is not null or comment is not null),
  constraint song_feedback_times_check check ((reaction is null) = (reacted_at is null) and (comment is null) = (commented_at is null)),
  -- One row per person and song (nulls do not collide with each other).
  constraint song_feedback_dedication_user_key unique (dedication_id, user_id),
  constraint song_feedback_note_user_key unique (note_id, user_id)
);
create index song_feedback_space_idx on public.song_feedback (space_id);
create index song_feedback_user_idx on public.song_feedback (user_id);

-- Listens are stored apart: listening is not reacting, and each person can only
-- read their own. Whoever added the song finds out through heard_songs().
create table public.song_listens (
  id            uuid primary key default gen_random_uuid(),
  space_id      uuid not null references public.spaces (id) on delete cascade,
  user_id       uuid not null references public.profiles (id) on delete cascade,
  dedication_id uuid references public.dedications (id) on delete cascade,
  note_id       uuid references public.notes (id) on delete cascade,
  music_url     text not null
    constraint song_listens_music_url_check check (char_length(music_url) <= 500),
  heard_at      timestamptz not null default now(),
  constraint song_listens_one_song_check check (num_nonnulls(dedication_id, note_id) = 1),
  constraint song_listens_dedication_user_key unique (dedication_id, user_id),
  constraint song_listens_note_user_key unique (note_id, user_id)
);
create index song_listens_space_idx on public.song_listens (space_id);
create index song_listens_user_idx on public.song_listens (user_id);

-- How far each person has seen the playlist of a space.
create table public.playlist_visits (
  space_id uuid not null references public.spaces (id) on delete cascade,
  user_id  uuid not null references public.profiles (id) on delete cascade,
  seen_at  timestamptz not null default now(),
  primary key (space_id, user_id)
);
create index playlist_visits_user_idx on public.playlist_visits (user_id);

-- When this feature arrived: anything older is never pending.
create table public.playlist_news_baseline (
  only_one boolean primary key default true
    constraint playlist_news_baseline_one_row_check check (only_one),
  since    timestamptz not null default now()
);
insert into public.playlist_news_baseline default values;

-- Nothing is created or changed while paused (the name starts with "a_" so it
-- runs before other triggers). The functions below check it too, because a
-- delete does not fire this trigger.
create trigger a_paused_guard before insert or update on public.song_feedback
  for each row execute function public.guard_paused_space();
create trigger a_paused_guard before insert or update on public.song_listens
  for each row execute function public.guard_paused_space();

-- ---------------------------------------------------------------------
-- RLS and grants. authenticated can only read: every write goes through the
-- functions below, which check the caller, song visibility and the pause.
-- ---------------------------------------------------------------------
alter table public.song_feedback enable row level security;
alter table public.song_listens enable row level security;
alter table public.playlist_visits enable row level security;
alter table public.playlist_news_baseline enable row level security;

-- The subqueries also go through the RLS of dedications and notes.
create policy song_feedback_select on public.song_feedback for select to authenticated
  using (
    space_id in (select public.my_space_ids())
    and (
      exists (select 1 from public.dedications d
              where d.id = song_feedback.dedication_id and d.space_id = song_feedback.space_id)
      or exists (select 1 from public.notes n
                 where n.id = song_feedback.note_id and n.space_id = song_feedback.space_id
                   and n.music_url = song_feedback.music_url
                   and n.status = 'sent' and n.delivered_at <= now()
                   and (n.author_id = auth.uid()
                        or (n.recipient_id = auth.uid()
                            and exists (select 1 from public.note_reads r where r.note_id = n.id and r.user_id = auth.uid()))))
    )
  );
create policy song_listens_select on public.song_listens for select to authenticated
  using (user_id = auth.uid() and space_id in (select public.my_space_ids()));
create policy playlist_visits_select on public.playlist_visits for select to authenticated
  using (user_id = auth.uid() and space_id in (select public.my_space_ids()));
create policy playlist_news_baseline_select on public.playlist_news_baseline for select to authenticated
  using (true);

-- Supabase grants everything by default: revoke it all (TRUNCATE included) and
-- grant back only what is needed.
revoke all on public.song_feedback, public.song_listens, public.playlist_visits, public.playlist_news_baseline
  from public, anon, authenticated, service_role;
grant select on public.song_feedback, public.song_listens, public.playlist_visits, public.playlist_news_baseline
  to authenticated;
grant select, insert, update, delete on public.song_feedback, public.song_listens, public.playlist_visits, public.playlist_news_baseline
  to service_role;

-- ---------------------------------------------------------------------
-- The song, only if the caller can see it in that space (no rows otherwise).
-- Internal: used by the functions that write.
-- ---------------------------------------------------------------------
create function public.song_for_viewer(p_space uuid, p_source text, p_song uuid)
returns table (author_id uuid, music_url text)
language sql stable security definer set search_path = '' as $$
  select d.author_id, d.music_url
  from public.dedications d
  where p_source = 'dedication' and d.id = p_song and d.space_id = p_space
    and p_space in (select public.my_space_ids())
  union all
  select n.author_id, n.music_url
  from public.notes n
  where p_source = 'note' and n.id = p_song and n.space_id = p_space
    and p_space in (select public.my_space_ids())
    and n.status = 'sent' and n.delivered_at <= now()
    and n.music_url ~* '^https://((www\.|m\.|music\.)?youtube\.com|youtu\.be|open\.spotify\.com)/'
    and (n.author_id = auth.uid()
         or (n.recipient_id = auth.uid()
             and exists (select 1 from public.note_reads r where r.note_id = n.id and r.user_id = auth.uid())))
$$;

-- Stores the reaction or the comment (p_field) without overwriting the other. A
-- null value removes it, and with neither left the row is deleted. Timestamps
-- are set by the database and only move when something changes. Internal.
create function public.write_song_feedback(p_space uuid, p_source text, p_song uuid, p_field text, p_value text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_dedication uuid := case when p_source = 'dedication' then p_song end;
  v_note uuid := case when p_source = 'note' then p_song end;
  v_url text;
  v_row public.song_feedback%rowtype;
  v_reaction public.reaction_kind;
  v_reacted timestamptz;
  v_comment text;
  v_commented timestamptz;
begin
  select s.music_url into v_url from public.song_for_viewer(p_space, p_source, p_song) s;
  if v_url is null then
    raise exception 'Esa canción ya no está en la playlist.' using errcode = 'P0001';
  end if;
  -- Queues behind pause_space().
  perform 1 from public.spaces s where s.id = p_space for share;
  if public.space_is_paused(p_space) then
    raise exception 'Este espacio está en pausa: por ahora no se puede enviar ni cambiar nada.' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('noticas:song_feedback:' || v_user::text || ':' || p_song::text, 0));
  select f.* into v_row from public.song_feedback f
  where f.user_id = v_user and (f.dedication_id = v_dedication or f.note_id = v_note);
  -- Feedback about a link the note no longer has is not carried over.
  if v_row.id is not null and v_row.music_url = v_url then
    v_reaction := v_row.reaction;
    v_reacted := v_row.reacted_at;
    v_comment := v_row.comment;
    v_commented := v_row.commented_at;
  end if;

  if p_field = 'reaction' then
    if v_reaction is distinct from p_value::public.reaction_kind then
      v_reaction := p_value::public.reaction_kind;
      v_reacted := case when p_value is null then null else now() end;
    end if;
  elsif v_comment is distinct from p_value then
    v_comment := p_value;
    v_commented := case when p_value is null then null else now() end;
  end if;

  if v_reaction is null and v_comment is null then
    delete from public.song_feedback f where f.id = v_row.id;
  elsif v_row.id is null then
    insert into public.song_feedback (space_id, user_id, dedication_id, note_id, music_url, reaction, reacted_at, comment, commented_at)
    values (p_space, v_user, v_dedication, v_note, v_url, v_reaction, v_reacted, v_comment, v_commented);
  else
    update public.song_feedback f
    set music_url = v_url, reaction = v_reaction, reacted_at = v_reacted, comment = v_comment, commented_at = v_commented
    where f.id = v_row.id;
  end if;
end $$;

create function public.set_song_reaction(p_space uuid, p_source text, p_song uuid, p_reaction text default null)
returns void
language sql security definer set search_path = '' as $$
  select public.write_song_feedback(p_space, p_source, p_song, 'reaction', nullif(p_reaction, ''))
$$;

create function public.set_song_comment(p_space uuid, p_source text, p_song uuid, p_comment text default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_comment text := nullif(btrim(p_comment, E' \t\r\n'), '');
begin
  if char_length(v_comment) > 140 then
    raise exception 'El comentario puede tener hasta 140 caracteres.' using errcode = 'P0001';
  end if;
  perform public.write_song_feedback(p_space, p_source, p_song, 'comment', v_comment);
end $$;

-- Someone tapped play. It only counts if the song is the other person's and is
-- visible; nothing is recorded while paused. It never fails for that reason:
-- it returns whether it recorded.
create function public.mark_song_heard(p_space uuid, p_source text, p_song uuid)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_dedication uuid := case when p_source = 'dedication' then p_song end;
  v_note uuid := case when p_source = 'note' then p_song end;
  v_author uuid;
  v_url text;
begin
  select s.author_id, s.music_url into v_author, v_url from public.song_for_viewer(p_space, p_source, p_song) s;
  if v_url is null or v_author = v_user then
    return false;
  end if;
  perform 1 from public.spaces s where s.id = p_space for share;
  if public.space_is_paused(p_space) then
    return false;
  end if;
  insert into public.song_listens (space_id, user_id, dedication_id, note_id, music_url)
  values (p_space, v_user, v_dedication, v_note, v_url)
  on conflict do nothing;
  if found then
    return true;
  end if;
  -- The note's link changed: this is the first listen of the new one.
  update public.song_listens l set music_url = v_url, heard_at = now()
  where l.user_id = v_user and (l.dedication_id = v_dedication or l.note_id = v_note) and l.music_url <> v_url;
  return found;
end $$;

-- ---------------------------------------------------------------------
-- Of these songs, which ones the caller added and the other person has heard.
-- Note songs follow the read receipt rule (note_read_status): both people must
-- share them, because listening reveals that the note was opened.
-- ---------------------------------------------------------------------
create function public.heard_songs(p_space uuid, p_songs uuid[])
returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct h.song), '{}'::uuid[])
  from (
    select d.id as song
    from public.song_listens l
    join public.dedications d on d.id = l.dedication_id
    where d.space_id = p_space and d.id = any (p_songs[1:1000])
      and d.author_id = auth.uid() and l.user_id <> auth.uid()
    union all
    select n.id
    from public.song_listens l
    join public.notes n on n.id = l.note_id and l.user_id = n.recipient_id and l.music_url = n.music_url
    join public.note_reads r on r.note_id = n.id and r.user_id = n.recipient_id
    join public.profiles reader on reader.id = n.recipient_id
    join public.profiles me on me.id = auth.uid()
    where n.space_id = p_space and n.id = any (p_songs[1:1000])
      and n.author_id = auth.uid()
      and n.status = 'sent' and n.delivered_at <= now()
      and r.shared and reader.share_reads and me.share_reads
  ) h
  where p_space in (select public.my_space_ids())
$$;

-- Feedback and listens for the songs about to be shown, in one query and one
-- value (no API row cap). SECURITY INVOKER: the RLS of song_feedback decides
-- what is read.
create function public.song_responses(p_space uuid, p_songs uuid[])
returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'feedback', coalesce((select jsonb_agg(jsonb_build_object(
        'source', case when f.dedication_id is null then 'note' else 'dedication' end,
        'song_id', coalesce(f.dedication_id, f.note_id),
        'user_id', f.user_id, 'reaction', f.reaction, 'comment', f.comment))
      from public.song_feedback f
      where f.space_id = p_space and (f.dedication_id = any (p_songs[1:1000]) or f.note_id = any (p_songs[1:1000]))), '[]'::jsonb),
    'heard', to_jsonb(public.heard_songs(p_space, p_songs))
  )
$$;

-- ---------------------------------------------------------------------
-- Pending: songs the other person dedicated, and their responses to the
-- caller's songs, newer than the last visit. Note songs do not count as new:
-- the unread note already counts.
-- `checked_at` is what gets passed to mark_playlist_seen().
-- ---------------------------------------------------------------------
create function public.playlist_news(p_space uuid)
returns jsonb
language sql stable security invoker set search_path = '' as $$
  with cut as (
    select greatest(b.since, (select v.seen_at from public.playlist_visits v where v.space_id = p_space and v.user_id = auth.uid())) as since
    from public.playlist_news_baseline b
  )
  select jsonb_build_object(
    'new_songs', (select count(*) from public.dedications d, cut
      where d.space_id = p_space and d.author_id <> auth.uid() and d.created_at > cut.since),
    'new_replies', (select count(*) from public.song_feedback f, cut
      where f.space_id = p_space and f.user_id <> auth.uid()
        and greatest(f.reacted_at, f.commented_at) > cut.since
        and (exists (select 1 from public.dedications d where d.id = f.dedication_id and d.author_id = auth.uid())
             or exists (select 1 from public.notes n where n.id = f.note_id and n.author_id = auth.uid()))),
    'checked_at', now()
  )
$$;

-- Visiting the playlist. It never moves backwards or into the future. It is read
-- state (like note_reads), so it is also allowed while paused.
create function public.mark_playlist_seen(p_space uuid, p_until timestamptz default null)
returns void
language sql security definer set search_path = '' as $$
  insert into public.playlist_visits as v (space_id, user_id, seen_at)
  select p_space, auth.uid(), least(coalesce(p_until, now()), now())
  where p_space in (select public.my_space_ids())
  on conflict (space_id, user_id) do update set seen_at = greatest(v.seen_at, excluded.seen_at)
$$;

-- The caller's own feedback, including rows about a link a note no longer has.
-- RLS hides those from everyone, so the other person never reads stale
-- feedback, but their author must still get them in the data download. A row
-- only exists for a song its author could see when writing it.
create function public.my_song_feedback(p_space uuid default null)
returns setof public.song_feedback
language sql stable security definer set search_path = '' as $$
  select f.* from public.song_feedback f
  where f.user_id = auth.uid() and f.space_id in (select public.my_space_ids())
    and (p_space is null or f.space_id = p_space)
$$;

revoke execute on function
  public.song_for_viewer(uuid, text, uuid), public.write_song_feedback(uuid, text, uuid, text, text),
  public.set_song_reaction(uuid, text, uuid, text), public.set_song_comment(uuid, text, uuid, text),
  public.mark_song_heard(uuid, text, uuid), public.heard_songs(uuid, uuid[]), public.song_responses(uuid, uuid[]),
  public.playlist_news(uuid), public.mark_playlist_seen(uuid, timestamptz), public.my_song_feedback(uuid)
  from public, anon, authenticated;
grant execute on function
  public.set_song_reaction(uuid, text, uuid, text), public.set_song_comment(uuid, text, uuid, text),
  public.mark_song_heard(uuid, text, uuid), public.heard_songs(uuid, uuid[]), public.song_responses(uuid, uuid[]),
  public.playlist_news(uuid), public.mark_playlist_seen(uuid, timestamptz), public.my_song_feedback(uuid)
  to authenticated, service_role;

-- ---------------------------------------------------------------------
-- export_my_data: same as before (still omitting what was received and not
-- opened), plus the caller's own reactions, comments, listens and visits.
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
    'song_feedback', coalesce((select jsonb_agg(to_jsonb(sf)) from public.my_song_feedback(p_space) sf), '[]'::jsonb),
    'song_listens', coalesce((select jsonb_agg(to_jsonb(sl) order by sl.heard_at) from public.song_listens sl
      where sl.user_id = auth.uid() and (p_space is null or sl.space_id = p_space)), '[]'::jsonb),
    'playlist_visits', coalesce((select jsonb_agg(to_jsonb(pv)) from public.playlist_visits pv
      where pv.user_id = auth.uid() and (p_space is null or pv.space_id = p_space)), '[]'::jsonb),
    'notification_preferences', (select to_jsonb(np) from public.notification_preferences np where np.user_id = auth.uid())
  )
$$;
revoke execute on function public.export_my_data(uuid) from public, anon, authenticated;
grant execute on function public.export_my_data(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';

commit;
