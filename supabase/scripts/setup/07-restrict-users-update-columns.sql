-- supabase/scripts/setup/07-restrict-users-update-columns.sql
-- Limits which public.users columns a signed-in user can update (issue #39).
-- The "Users can update their own data" policy has no column restriction, so a user
-- could set public.users.email to any address. /api/email/send reads that column, so
-- their welcome, billing and cancellation emails would go there.
--
-- Users keep UPDATE on the columns the client writes on login reactivation
-- (contexts/AuthContext.tsx). All other writes go through the service role.
--
-- Safe to re-run.

REVOKE UPDATE ON public.users FROM anon, authenticated;
GRANT UPDATE (is_deleted, deleted_at, reactivated_at, updated_at) ON public.users TO authenticated;

-- Undo any email a user already changed: reset it to their auth.users address.
UPDATE public.users AS u
SET email = a.email,
    updated_at = timezone('utc'::text, now())
FROM auth.users AS a
WHERE a.id = u.id
  AND u.email IS DISTINCT FROM a.email;
