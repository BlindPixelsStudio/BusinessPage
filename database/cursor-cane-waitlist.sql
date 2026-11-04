CREATE TABLE IF NOT EXISTS public.cursor_cane_waitlist (
  email text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.cursor_cane_waitlist
  ADD COLUMN IF NOT EXISTS unsubscribe_token uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
  ADD COLUMN IF NOT EXISTS receipt_sent_at timestamptz,
  ADD COLUMN IF NOT EXISTS unsubscribed_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS cursor_cane_waitlist_inbox_unique
ON public.cursor_cane_waitlist ((
  CASE
    WHEN lower(split_part(btrim(email), '@', 2)) IN ('gmail.com', 'googlemail.com')
      THEN replace(split_part(split_part(lower(btrim(email)), '@', 1), '+', 1), '.', '') || '@gmail.com'
    ELSE lower(btrim(email))
  END
));

ALTER TABLE public.cursor_cane_waitlist ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.cursor_cane_waitlist FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.cursor_cane_waitlist TO service_role;
