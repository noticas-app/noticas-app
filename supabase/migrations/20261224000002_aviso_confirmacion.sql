-- =====================================================================
-- Avisos en dos pasos: una pregunta de confirmación y un cierre.
--
-- Si un aviso trae `confirm_question`, la ventana no se puede cerrar sin
-- contestar: se lee, se confirma y entonces se muestra el cierre. Los avisos
-- sin estas columnas se comportan como siempre.
--
-- Solo aditiva: tres columnas que aceptan nulo en `announcements`, con sus
-- topes. No cambia filas, políticas ni permisos: desde la app se sigue pudiendo
-- escribir únicamente `seen_at`. El texto se escribe a mano en SQL Editor (ver
-- docs/SETUP_SUPABASE.md), nunca en el repositorio.
--
-- Ejecutar ANTES de publicar la versión de la app que la usa: sin estas
-- columnas esa versión no muestra ningún aviso.
-- =====================================================================

begin;

alter table public.announcements
  add column confirm_question text
    constraint announcements_confirm_question_check check (confirm_question is null or char_length(confirm_question) between 1 and 200),
  add column closing_title text
    constraint announcements_closing_title_check check (closing_title is null or char_length(closing_title) between 1 and 80),
  add column closing_body text
    constraint announcements_closing_body_check check (closing_body is null or char_length(closing_body) between 1 and 500);

notify pgrst, 'reload schema';

commit;
