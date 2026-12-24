-- Contact form messages (2026-12-24)
--
-- The contact/help/enterprise/careers/press forms previously could not send
-- anything (no support inbox, no Resend account or verified domain yet).
-- Submissions are now stored here and read from the admin dashboard inbox.
-- No email is sent; admins reply from their own email app.
--
-- IMPORTANT: apply manually in the Supabase SQL Editor (or `supabase db
-- push`). Until this runs, form submissions will fail with an honest error
-- in the UI rather than pretending to succeed.
--
-- Access model:
--   * Anyone (anon + authenticated) may INSERT a message.
--   * Only admins (public.has_role(auth.uid(), 'admin')) may SELECT,
--     UPDATE (status), or DELETE. Submitters cannot read anyone's
--     messages, including their own.
-- Length checks mirror the client-side validation and limit abuse.

CREATE TABLE IF NOT EXISTS public.contact_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  email text NOT NULL CHECK (
    char_length(email) BETWEEN 3 AND 254
    AND email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
  ),
  subject text CHECK (subject IS NULL OR char_length(subject) <= 200),
  message text NOT NULL CHECK (char_length(btrim(message)) BETWEEN 10 AND 5000),
  source text CHECK (source IS NULL OR char_length(source) <= 50),
  status text NOT NULL DEFAULT 'new'
    CHECK (status IN ('new', 'read', 'replied', 'archived')),
  user_id uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS contact_messages_created_at_idx
  ON public.contact_messages (created_at DESC);

CREATE INDEX IF NOT EXISTS contact_messages_status_idx
  ON public.contact_messages (status);

ALTER TABLE public.contact_messages ENABLE ROW LEVEL SECURITY;

-- Grants: INSERT for everyone; read/manage only for authenticated, with
-- RLS below restricting those to admins. Deliberately no SELECT grant
-- for anon.
GRANT INSERT ON public.contact_messages TO anon, authenticated;
GRANT SELECT, UPDATE, DELETE ON public.contact_messages TO authenticated;

DROP POLICY IF EXISTS "Anyone can submit a contact message" ON public.contact_messages;
CREATE POLICY "Anyone can submit a contact message"
  ON public.contact_messages
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (true);

DROP POLICY IF EXISTS "Admins can view contact messages" ON public.contact_messages;
CREATE POLICY "Admins can view contact messages"
  ON public.contact_messages
  FOR SELECT
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "Admins can update contact messages" ON public.contact_messages;
CREATE POLICY "Admins can update contact messages"
  ON public.contact_messages
  FOR UPDATE
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "Admins can delete contact messages" ON public.contact_messages;
CREATE POLICY "Admins can delete contact messages"
  ON public.contact_messages
  FOR DELETE
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));
