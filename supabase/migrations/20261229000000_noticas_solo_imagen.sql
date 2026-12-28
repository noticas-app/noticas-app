-- =====================================================================
-- Noticas — a sent note may be just an image.
--
-- Rule before: a sent note has text.
-- Rule now:    a sent note has text or at least one image.
--
-- A check constraint cannot look at note_attachments, so the rule moves from
-- `notes_sent_has_content` to a trigger on both tables. It holds for every
-- write: sending, clearing the text and removing the image. An image counts
-- only if its file is in Storage: an attachment row on its own is not one.
--
-- No row, column, policy or existing grant changes. Run BEFORE publishing the
-- app version that uses it; the previous version keeps working.
--
-- It runs in a single transaction: either everything is applied or nothing is.
-- =====================================================================

begin;

-- SECURITY DEFINER: the rule must see every attachment and file, whoever
-- writes. Reading storage.objects works through noticas_objects_functions.
create function public.require_note_content() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_note public.notes%rowtype;
begin
  if tg_table_name = 'notes' then
    v_note := new;
  else
    -- Locking the note queues removals and text edits, so two of them cannot
    -- each count on what the other one is taking away.
    select * into v_note from public.notes n where n.id = old.note_id for no key update;
    -- The note itself is being deleted: nothing left to protect.
    if not found then
      return null;
    end if;
  end if;

  if v_note.status = 'sent' and char_length(btrim(v_note.content)) = 0
     and not exists (
       select 1 from public.note_attachments a
       join storage.objects o on o.bucket_id = 'noticas' and o.name = a.storage_path
       where a.note_id = v_note.id
     ) then
    raise exception 'Una notica enviada necesita un texto o una imagen.' using errcode = 'P0001';
  end if;
  return null;
end $$;
revoke execute on function public.require_note_content() from public, anon, authenticated;

create trigger notes_require_content after insert or update of status, content on public.notes
  for each row execute function public.require_note_content();
create trigger note_attachments_require_content after update or delete on public.note_attachments
  for each row execute function public.require_note_content();

alter table public.notes drop constraint notes_sent_has_content;

commit;
