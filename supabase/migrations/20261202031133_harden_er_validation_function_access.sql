-- Harden ER score validation helpers without changing the athlete submission flow.
-- The arrow validator may still be called by database constraints, but its
-- object resolution is pinned to trusted system objects.
alter function public.is_valid_er_submission_arrows(jsonb, integer)
  set search_path = '';

-- This SECURITY DEFINER routine is invoked by a BEFORE INSERT/UPDATE trigger,
-- not as a client-facing RPC. Keep the trigger attached while removing direct
-- execution privileges from API roles.
alter function public.validate_er_match_end_submission()
  set search_path = '';

revoke execute on function public.validate_er_match_end_submission()
  from public, anon, authenticated, service_role;
