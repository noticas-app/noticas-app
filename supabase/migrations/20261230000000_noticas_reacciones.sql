-- =====================================================================
-- Noticas — six new reactions for notes.
--
-- Adds «me encanta», «me gusta», «me divierte», «me entristece», «me enoja»
-- and «me 😈» to public.reaction_kind.
--
-- Additive only: no row is updated or deleted and nothing is dropped. The five
-- earlier values stay: reactions already stored on notes keep showing, and
-- playlist songs still use them. Which set each place accepts is decided by the
-- app's validation, not by the database.
--
-- Run BEFORE publishing the app version that uses it; the previous version
-- keeps working while nobody has used a new reaction.
--
-- It runs in a single transaction: either everything is applied or nothing is.
-- PostgreSQL does not allow using a new enum value before the transaction that
-- adds it commits, so nothing here does.
-- =====================================================================

begin;

alter type public.reaction_kind add value if not exists 'me_encanta';
alter type public.reaction_kind add value if not exists 'me_gusta';
alter type public.reaction_kind add value if not exists 'me_divierte';
alter type public.reaction_kind add value if not exists 'me_entristece';
alter type public.reaction_kind add value if not exists 'me_enoja';
alter type public.reaction_kind add value if not exists 'me_diablito';

commit;
