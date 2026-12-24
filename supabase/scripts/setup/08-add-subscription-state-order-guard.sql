-- supabase/scripts/setup/08-add-subscription-state-order-guard.sql
-- Adds the column the Stripe webhook uses to stop an older event overwriting newer
-- subscription state when two webhooks for the same subscription run at once (issue #49).
--
-- /api/stripe/webhook stamps each subscription write with the Stripe event's created time
-- and only writes when the stored stamp is empty or not newer. Existing rows start empty,
-- so the next webhook for each subscription writes as before and sets the stamp.
--
-- Required before deploying the webhook change: without this column every subscription
-- webhook write fails and Stripe keeps retrying. Safe to re-run. RLS is unchanged.

ALTER TABLE public.subscriptions ADD COLUMN IF NOT EXISTS stripe_state_at TIMESTAMPTZ;

COMMENT ON COLUMN public.subscriptions.stripe_state_at IS
  'Created time of the Stripe event behind the last webhook write; older events are not applied';
