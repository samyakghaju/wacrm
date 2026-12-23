-- ============================================================
-- 061_lead_follow_ups
--
-- Turns every WhatsApp contact into a tracked lead: where it is in the
-- sale, which ad it came from, and when somebody should contact it next.
--
-- The rules live in a trigger on `messages` rather than in the app, so
-- they hold for every path that writes a message (webhook, inbox, API):
--
--   customer writes          -> waiting for a reply, starting now
--   a person replies         -> follow up 1, then 3, then 7 days after
--                               the customer went quiet, then stop
--   customer gave a date     -> that date wins over the 1/3/7 rule
--   marked bought or lost    -> never
--
-- Only sender_type = 'agent' counts as a reply. A bot's welcome message
-- must not make a lead look handled.
--
-- To change the calling days, hour or time zone, edit follow_up_slot().
--
-- Idempotent — safe to re-run.
-- ============================================================

ALTER TABLE contacts ADD COLUMN IF NOT EXISTS lead_status TEXT NOT NULL DEFAULT 'new';
ALTER TABLE contacts DROP CONSTRAINT IF EXISTS contacts_lead_status_check;
ALTER TABLE contacts ADD CONSTRAINT contacts_lead_status_check
  CHECK (lead_status IN ('new', 'contacted', 'interested', 'not_now', 'bought', 'lost'));

ALTER TABLE contacts ADD COLUMN IF NOT EXISTS awaiting_reply_since TIMESTAMPTZ;
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS next_follow_up_at    TIMESTAMPTZ;
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS follow_up_agreed_at  TIMESTAMPTZ;
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS follow_up_step       SMALLINT NOT NULL DEFAULT 0;
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS ad_source_id         TEXT;
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS ad_headline          TEXT;
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS ad_source_url        TEXT;
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS ad_clicked_at        TIMESTAMPTZ;

COMMENT ON COLUMN contacts.awaiting_reply_since IS
  'When the customer wrote and no person has answered yet. NULL once answered.';
COMMENT ON COLUMN contacts.follow_up_agreed_at IS
  'A date the customer gave. Outranks the automatic 1/3/7-day follow-ups.';
COMMENT ON COLUMN contacts.ad_source_id IS
  'Meta id of the first ad (or post) that brought this contact to WhatsApp.';

CREATE INDEX IF NOT EXISTS idx_contacts_awaiting_reply
  ON contacts(account_id, awaiting_reply_since) WHERE awaiting_reply_since IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_contacts_next_follow_up
  ON contacts(account_id, next_follow_up_at) WHERE next_follow_up_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_contacts_ad_source
  ON contacts(account_id, ad_source_id) WHERE ad_source_id IS NOT NULL;

-- 11:00 Nepal time, p_days after p_from. Saturday and Sunday move to Monday.
CREATE OR REPLACE FUNCTION follow_up_slot(p_from TIMESTAMPTZ, p_days INTEGER)
RETURNS TIMESTAMPTZ
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT (
    d + CASE EXTRACT(ISODOW FROM d) WHEN 6 THEN 2 WHEN 7 THEN 1 ELSE 0 END
      + TIME '11:00'
  ) AT TIME ZONE 'Asia/Kathmandu'
  FROM (SELECT (p_from AT TIME ZONE 'Asia/Kathmandu')::date + p_days AS d) s
$$;

-- A person contacted this lead. p_force: they said so themselves (a call),
-- so move to the next step even if the follow-up was not due yet. Without
-- it, a second message on the same day does not use up a step.
CREATE OR REPLACE FUNCTION lead_contacted(
  p_contact_id UUID, p_at TIMESTAMPTZ, p_force BOOLEAN DEFAULT FALSE
) RETURNS VOID
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  c contacts%ROWTYPE;
  v_step SMALLINT;
BEGIN
  SELECT * INTO c FROM contacts WHERE id = p_contact_id FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;

  IF c.lead_status IN ('bought', 'lost') THEN
    UPDATE contacts SET awaiting_reply_since = NULL WHERE id = p_contact_id;
    RETURN;
  END IF;

  IF c.follow_up_agreed_at > p_at THEN
    UPDATE contacts SET
      awaiting_reply_since = NULL,
      next_follow_up_at = follow_up_agreed_at,
      lead_status = CASE lead_status WHEN 'new' THEN 'contacted' ELSE lead_status END
    WHERE id = p_contact_id;
    RETURN;
  END IF;

  IF NOT p_force AND (
    c.next_follow_up_at > p_at
    -- All follow-ups used and the customer has not written since.
    OR (c.next_follow_up_at IS NULL AND c.follow_up_step >= 3)
  ) THEN
    UPDATE contacts SET
      awaiting_reply_since = NULL,
      lead_status = CASE lead_status WHEN 'new' THEN 'contacted' ELSE lead_status END
    WHERE id = p_contact_id;
    RETURN;
  END IF;

  v_step := LEAST(c.follow_up_step + 1, 4);
  UPDATE contacts SET
    awaiting_reply_since = NULL,
    follow_up_agreed_at = NULL,
    follow_up_step = v_step,
    -- Gaps of 1, 2 and 4 days land on day 1, 3 and 7.
    next_follow_up_at = CASE v_step
      WHEN 1 THEN follow_up_slot(p_at, 1)
      WHEN 2 THEN follow_up_slot(p_at, 2)
      WHEN 3 THEN follow_up_slot(p_at, 4)
    END,
    lead_status = CASE lead_status WHEN 'new' THEN 'contacted' ELSE lead_status END
  WHERE id = p_contact_id;
END;
$$;

CREATE OR REPLACE FUNCTION track_lead_on_message()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_contact_id UUID;
  v_at TIMESTAMPTZ := COALESCE(NEW.created_at, NOW());
BEGIN
  IF NEW.sender_type NOT IN ('customer', 'agent') OR NEW.status = 'failed' THEN
    RETURN NEW;
  END IF;

  SELECT contact_id INTO v_contact_id FROM conversations WHERE id = NEW.conversation_id;
  IF v_contact_id IS NULL THEN RETURN NEW; END IF;

  IF NEW.sender_type = 'agent' THEN
    PERFORM lead_contacted(v_contact_id, v_at);
  ELSE
    -- Somebody marked lost who writes again is a lead again. Students
    -- (bought) stay out of the list; their chats are still in the inbox.
    UPDATE contacts SET
      awaiting_reply_since = COALESCE(awaiting_reply_since, v_at),
      follow_up_step = 0,
      next_follow_up_at = CASE WHEN follow_up_agreed_at > v_at THEN follow_up_agreed_at END,
      lead_status = CASE lead_status WHEN 'lost' THEN 'contacted' ELSE lead_status END
    WHERE id = v_contact_id AND lead_status <> 'bought';
  END IF;

  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  -- Never lose a message because its follow-up could not be worked out.
  RAISE WARNING 'Lead tracking failed for message %: %', NEW.id, SQLERRM;
  RETURN NEW;
END;
$$;

ALTER FUNCTION track_lead_on_message() OWNER TO postgres;

DROP TRIGGER IF EXISTS on_message_track_lead ON messages;
CREATE TRIGGER on_message_track_lead
  AFTER INSERT ON messages
  FOR EACH ROW EXECUTE FUNCTION track_lead_on_message();

-- What the buttons in the app call. SECURITY INVOKER: contacts' own RLS
-- decides who may change a lead (agents and up, same account).
CREATE OR REPLACE FUNCTION update_lead(
  p_contact_id UUID,
  p_status     TEXT DEFAULT NULL,
  p_date       DATE DEFAULT NULL,
  p_contacted  BOOLEAN DEFAULT FALSE
) RETURNS SETOF contacts
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_date TIMESTAMPTZ;
BEGIN
  IF p_status = 'not_now' AND p_date IS NULL THEN
    RAISE EXCEPTION 'A date is needed for not_now' USING ERRCODE = '22023';
  END IF;
  IF p_date < (NOW() AT TIME ZONE 'Asia/Kathmandu')::date THEN
    RAISE EXCEPTION 'The follow-up date is in the past' USING ERRCODE = '22023';
  END IF;
  -- The customer's own date is kept as it is, weekend or not.
  v_date := (p_date + TIME '11:00') AT TIME ZONE 'Asia/Kathmandu';

  IF p_contacted THEN
    PERFORM lead_contacted(p_contact_id, NOW(), TRUE);
  END IF;

  IF p_status IN ('bought', 'lost') THEN
    UPDATE contacts SET
      lead_status = p_status, awaiting_reply_since = NULL,
      next_follow_up_at = NULL, follow_up_agreed_at = NULL, follow_up_step = 0
    WHERE id = p_contact_id;
  ELSIF p_status IS NOT NULL OR p_date IS NOT NULL THEN
    UPDATE contacts SET
      lead_status = COALESCE(p_status, lead_status),
      follow_up_agreed_at = COALESCE(v_date, follow_up_agreed_at),
      -- Agreeing a date answers whatever they last wrote.
      awaiting_reply_since = CASE WHEN v_date IS NULL THEN awaiting_reply_since END,
      next_follow_up_at = CASE
        WHEN v_date IS NOT NULL THEN v_date
        WHEN p_status = 'interested' AND (follow_up_agreed_at IS NULL OR follow_up_agreed_at <= NOW())
          THEN follow_up_slot(NOW(), 1)
        -- Reopened from bought or lost.
        WHEN lead_status IN ('bought', 'lost') THEN follow_up_slot(NOW(), 1)
        ELSE next_follow_up_at
      END,
      follow_up_step = CASE
        WHEN v_date IS NOT NULL OR p_status = 'interested' THEN 0 ELSE follow_up_step
      END
    WHERE id = p_contact_id;
  END IF;

  RETURN QUERY SELECT * FROM contacts WHERE id = p_contact_id;
END;
$$;

CREATE OR REPLACE FUNCTION lead_ad_summary(p_account_id UUID)
RETURNS TABLE (ad_source_id TEXT, ad_headline TEXT, leads BIGINT, interested BIGINT, bought BIGINT)
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT c.ad_source_id, MAX(c.ad_headline), COUNT(*),
         COUNT(*) FILTER (WHERE c.lead_status = 'interested'),
         COUNT(*) FILTER (WHERE c.lead_status = 'bought')
  FROM contacts c
  WHERE c.account_id = p_account_id AND c.ad_source_id IS NOT NULL
  GROUP BY c.ad_source_id
  ORDER BY 5 DESC, 3 DESC
$$;

-- ============================================================
-- Alerts
-- ============================================================
ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_type_check
  CHECK (type IN ('conversation_assigned', 'follow_ups_due'));

-- One phone or browser that asked for alerts. Written only by the server.
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_account ON push_subscriptions(account_id);
ALTER TABLE push_subscriptions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON push_subscriptions FROM anon, authenticated;
GRANT ALL ON push_subscriptions TO service_role;

-- Adds today's "N people to contact" alert for every member who can act on
-- it, and returns who got one. A second run on the same day adds nothing.
CREATE OR REPLACE FUNCTION create_daily_follow_up_alerts()
RETURNS TABLE (account_id UUID, user_id UUID, due_count BIGINT)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  WITH today AS (
    SELECT date_trunc('day', NOW() AT TIME ZONE 'Asia/Kathmandu') AT TIME ZONE 'Asia/Kathmandu' AS starts
  ), due AS (
    SELECT c.account_id, COUNT(*) AS n
    FROM contacts c, today
    WHERE c.lead_status NOT IN ('bought', 'lost')
      AND (c.awaiting_reply_since IS NOT NULL
           OR c.next_follow_up_at < today.starts + INTERVAL '1 day')
    GROUP BY c.account_id
  ), added AS (
    INSERT INTO notifications (account_id, user_id, type, title, body)
    SELECT p.account_id, p.user_id, 'follow_ups_due', 'People to contact today', due.n::text
    FROM due
    JOIN profiles p ON p.account_id = due.account_id
      AND p.account_role IN ('owner', 'admin', 'agent')
    CROSS JOIN today
    WHERE NOT EXISTS (
      SELECT 1 FROM notifications x
      WHERE x.user_id = p.user_id AND x.account_id = p.account_id
        AND x.type = 'follow_ups_due' AND x.created_at >= today.starts
    )
    RETURNING notifications.account_id, notifications.user_id, notifications.body
  )
  SELECT added.account_id, added.user_id, added.body::bigint FROM added
$$;

ALTER FUNCTION create_daily_follow_up_alerts() OWNER TO postgres;

REVOKE ALL ON FUNCTION create_daily_follow_up_alerts() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION create_daily_follow_up_alerts() TO service_role;
REVOKE ALL ON FUNCTION track_lead_on_message() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION lead_contacted(UUID, TIMESTAMPTZ, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION lead_contacted(UUID, TIMESTAMPTZ, BOOLEAN) TO authenticated, service_role;
REVOKE ALL ON FUNCTION update_lead(UUID, TEXT, DATE, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION update_lead(UUID, TEXT, DATE, BOOLEAN) TO authenticated, service_role;
REVOKE ALL ON FUNCTION lead_ad_summary(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION lead_ad_summary(UUID) TO authenticated, service_role;
