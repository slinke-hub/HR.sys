-- Let each signed-in user explicitly enable email notifications.
-- Emails continue to use the address on the user's authenticated account.
BEGIN;

ALTER TABLE public.user_notification_preferences
    ADD COLUMN IF NOT EXISTS email_enabled boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.user_notification_preferences.email_enabled IS
    'User opt-in for task, request, and comment notification emails sent to their authenticated account email.';

COMMIT;
