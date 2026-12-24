-- =====================================================================
-- Noticas — «Nosotros»: apartados nuevos en la ficha (miedos y límites,
-- cuando discutimos, mi historia, día a día y de ti).
--
-- Solo redefine is_valid_card_fields, la función que usa el `check` de
-- profile_cards.fields: suma 14 claves largas (300 caracteres) a las que ya
-- se aceptaban. Las claves y reglas anteriores quedan iguales, así que las
-- fichas guardadas siguen siendo válidas.
--
-- No toca datos, tablas, políticas ni permisos: `create or replace` conserva
-- el dueño y los permisos que la función ya tiene.
--
-- Va DESPUÉS de 20261224000001_nosotros.sql y ANTES de publicar la versión de
-- la app que la usa. La versión anterior sigue funcionando.
--
-- Va entera en una transacción: o queda todo aplicado, o nada.
-- =====================================================================

begin;

create or replace function public.is_valid_card_fields(p_fields jsonb) returns boolean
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
        'allergies', 'calms_me', 'dream_trip', 'goal', 'with_you',
        'fears', 'dislikes', 'makes_me_sad', 'stresses_me', 'never_do',
        'when_angry', 'need_when_angry',
        'important_people', 'childhood_memory', 'proud_of',
        'sleep_schedule', 'wake_me',
        'like_about_you', 'favorite_memory_with_you'
      ]) then jsonb_typeof(e.value) <> 'string'
           or char_length(e.value #>> '{}') > 300 or (e.value #>> '{}') !~ '[^[:space:]]'
      else true
    end
  ) end
$$;

commit;
