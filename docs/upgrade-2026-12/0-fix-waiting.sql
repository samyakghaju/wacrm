-- Can be run NOW, before any of the others, and again later without harm.
-- A chat you, an automation or the AI already answered stops showing as waiting.
BEGIN;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='contacts' AND column_name='awaiting_reply_since')
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='conversations' AND column_name='last_reply_at') THEN
    RAISE EXCEPTION 'This database is missing earlier updates (059-061). Nothing was changed.';
  END IF;
END $$;

-- ===== 077_any_reply_ends_the_wait.sql =====
-- ============================================================
-- 077_any_reply_ends_the_wait
--
-- A chat whose last message is ours no longer counts as waiting for a
-- reply. Before, only a message typed by a person ended the wait (061), so
-- people answered by an automation, a flow or the AI stayed on "Reply now".
--
-- Bulk templates (reminders) are not answers and still do not end it.
-- Needs 059 and 061 only. Idempotent.
-- ============================================================

CREATE OR REPLACE FUNCTION is_reply(p_sender TEXT, p_content_type TEXT, p_status TEXT)
RETURNS BOOLEAN LANGUAGE sql IMMUTABLE AS $$
  SELECT COALESCE(p_status, '') <> 'failed'
    AND (p_sender = 'agent' OR (p_sender = 'bot' AND COALESCE(p_content_type, '') <> 'template'))
$$;

CREATE OR REPLACE FUNCTION public.track_conversation_message_times()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.sender_type = 'customer' THEN
      UPDATE conversations
      SET last_inbound_at = GREATEST(COALESCE(last_inbound_at, NEW.created_at), NEW.created_at)
      WHERE id = NEW.conversation_id;
    ELSIF is_reply(NEW.sender_type, NEW.content_type, NEW.status) THEN
      UPDATE conversations
      SET last_reply_at = GREATEST(COALESCE(last_reply_at, NEW.created_at), NEW.created_at)
      WHERE id = NEW.conversation_id;
    END IF;
  ELSIF NEW.status = 'failed'
    AND is_reply(OLD.sender_type, OLD.content_type, OLD.status) THEN
    UPDATE conversations
    SET last_reply_at = (
      SELECT max(m.created_at)
      FROM messages m
      WHERE m.conversation_id = NEW.conversation_id
        AND is_reply(m.sender_type, m.content_type, m.status)
    )
    WHERE id = NEW.conversation_id;
  END IF;
  RETURN NULL;
END;
$$;
ALTER FUNCTION public.track_conversation_message_times() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.track_conversation_message_times() FROM PUBLIC, anon, authenticated;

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
  IF NEW.sender_type <> 'customer' AND NOT is_reply(NEW.sender_type, NEW.content_type, NEW.status) THEN
    RETURN NEW;
  END IF;

  SELECT contact_id INTO v_contact_id FROM conversations WHERE id = NEW.conversation_id;
  IF v_contact_id IS NULL THEN RETURN NEW; END IF;

  IF NEW.sender_type <> 'customer' THEN
    PERFORM lead_contacted(v_contact_id, v_at);
  ELSE
    UPDATE contacts SET
      awaiting_reply_since = COALESCE(awaiting_reply_since, v_at),
      follow_up_step = 0,
      next_follow_up_at = CASE WHEN follow_up_agreed_at > v_at THEN follow_up_agreed_at END,
      -- Somebody given up on wrote again.
      lead_status = CASE lead_status WHEN 'lost' THEN 'contacted' ELSE lead_status END
    WHERE id = v_contact_id AND lead_status <> 'bought';
  END IF;

  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  -- Losing a message would be worse than a missed follow-up.
  RAISE WARNING 'Lead tracking failed for message %: %', NEW.id, SQLERRM;
  RETURN NEW;
END;
$$;
ALTER FUNCTION track_lead_on_message() OWNER TO postgres;
REVOKE ALL ON FUNCTION track_lead_on_message() FROM PUBLIC, anon, authenticated;

-- Put right the chats already stuck. They get their next follow-up tomorrow.
UPDATE conversations c SET last_reply_at = m.latest
FROM (
  SELECT conversation_id, max(created_at) AS latest FROM messages
  WHERE is_reply(sender_type, content_type, status) GROUP BY conversation_id
) m
WHERE m.conversation_id = c.id AND (c.last_reply_at IS NULL OR c.last_reply_at < m.latest);

SELECT count(*) AS leads_no_longer_waiting FROM (
  SELECT lead_contacted(ct.id, NOW()) FROM contacts ct
  WHERE ct.awaiting_reply_since IS NOT NULL
    AND EXISTS (SELECT 1 FROM conversations v WHERE v.contact_id = ct.id AND v.last_reply_at IS NOT NULL)
    AND NOT EXISTS (
      SELECT 1 FROM conversations v WHERE v.contact_id = ct.id
        AND v.last_inbound_at IS NOT NULL
        AND (v.last_reply_at IS NULL OR v.last_reply_at < v.last_inbound_at)
    )
) fixed;

COMMIT;
