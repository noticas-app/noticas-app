-- =====================================================================
-- Noticas — permisos explícitos para los roles de la API.
-- Los proyectos Supabase sin exposición automática de tablas no conceden
-- privilegios a authenticated ni a service_role. La RLS sigue decidiendo
-- qué filas ve cada quien; esto solo abre las operaciones necesarias.
-- anon no recibe nada. Los update por columna ya se concedieron en las
-- migraciones anteriores. Cada tabla nueva debe declarar aquí sus permisos
-- en su propia migración.
-- =====================================================================

grant usage on schema public to authenticated, service_role;

-- service_role: solo lo usa el servidor (script de alta, avisos push).
grant select, insert, update, delete on all tables in schema public to service_role;
grant execute on all functions in schema public to service_role;

-- authenticated: lo mínimo por tabla.
grant select on public.profiles, public.spaces, public.space_members to authenticated;

grant select, insert, delete on
  public.notes, public.note_attachments, public.note_reactions,
  public.favorites, public.plans, public.vouchers
  to authenticated;

grant select, insert on public.nudges to authenticated;

grant select, insert, update, delete on
  public.note_reads, public.memories, public.push_subscriptions
  to authenticated;

grant select, insert, update on public.notification_preferences to authenticated;
