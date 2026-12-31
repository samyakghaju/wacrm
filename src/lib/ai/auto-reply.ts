import { tagWaitingForDate } from '@/lib/contacts/batch-date'
import { supabaseAdmin } from './admin-client'
import { loadAiConfig } from './config'
import { buildConversationContext } from './context'
import { retrieveKnowledge } from './knowledge'
import { generateReply } from './generate'
import { buildSystemPrompt } from './defaults'
import { closingReply, GREETING_REPLY, smallTalk, wordlessReply } from './handoff'
import { logAiUsage } from './usage'
import { withoutTeamPromises } from './no-team'
import { isOfficeHours } from './office-hours'
import { latestUserMessage } from './query'
import { splitReply } from './split-reply'
import { paymentQrUrl } from './payment-qr'
import {
  engineSendMedia,
  engineSendText,
  loadAccountMetaCredentials,
} from '@/lib/flows/meta-send'
import { sendTypingIndicator } from '@/lib/whatsapp/meta-api'
import { checkRateLimit, RATE_LIMITS } from '@/lib/rate-limit'
import { getT } from '@/lib/i18n/translate'
import { sendPush } from '@/lib/push/send'
import { AiError, type ChatMessage, type GenerateResult } from './types'

const t = getT('Handoff')

/** Trouble that is often over a few seconds later. */
const PASSING = new Set(['timeout', 'network_error', 'rate_limited', 'overloaded', 'empty_response'])
const RETRY_AFTER_MS = [5_000, 10_000]
/** Between the parts of one answer, so WhatsApp shows them in order. */
const NEXT_PART_AFTER_MS = 1_000

/** The highest limit the settings allow means "keep answering". A far-off stop remains,
 *  so two bots cannot talk to each other for ever. */
const TOP_SETTING = 20
const KEEP_ANSWERING = 200

/** The model's answer, or no text at all if the provider stays down. */
async function answerOrNothing(args: Parameters<typeof generateReply>[0]): Promise<GenerateResult> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await generateReply(args)
    } catch (err) {
      console.error(`[ai auto-reply] no answer, attempt ${attempt}:`, err)
      const wait = RETRY_AFTER_MS[attempt - 1]
      const again = wait !== undefined && err instanceof AiError && PASSING.has(err.code) &&
        // A hello has a ready answer; do not make them wait for it.
        !smallTalk(latestUserMessage(args.messages))
      if (!again) return { text: '', handoff: false, usage: null }
      await new Promise((resolve) => setTimeout(resolve, wait))
    }
  }
}

interface DispatchArgs {
  /** Tenancy key — drives config, contact, and whatsapp_config lookups. */
  accountId: string
  conversationId: string
  contactId: string
  /** The account's WhatsApp config owner, used for the outbound send's
   *  audit columns (mirrors how the flow runner passes it through). */
  configOwnerUserId: string
  /** Meta's wamid of the customer message we're replying to. When set,
   *  a typing indicator (which also marks it read) is shown while the
   *  reply is generated. Optional so older callers keep working. */
  inboundMessageId?: string
  /** Set when the message has no words: a voice note, or a photo or other file. */
  wordless?: 'voice' | 'file'
  /** Answering later: what we sent since (a welcome, a filler line) was no answer. */
  late?: boolean
}

/**
 * AI auto-reply for a freshly-arrived inbound message.
 *
 * Invoked from the WhatsApp webhook's `after()` block, only when no
 * deterministic flow consumed the message (flows win). Mirrors the flow
 * runner's contract: it owns its try/catch and NEVER throws — a failing
 * or slow LLM call must not affect the webhook's 200 to Meta.
 *
 * Eligibility gates (any → silent no-op):
 *   - it is office hours, unless someone asked for this answer (`late`)
 *   - AI off / auto-reply disabled for the account
 *   - a human agent is assigned (they own the thread)
 *   - auto-reply was disabled for this conversation (prior handoff)
 *   - the per-conversation reply cap is reached
 *   - there's nothing to reply to
 *
 * The 24h WhatsApp session window is inherently open here — we're
 * reacting to a customer message that just landed — so no separate
 * window check is needed.
 */
export async function dispatchInboundToAiReply(
  args: DispatchArgs,
): Promise<void> {
  const {
    accountId,
    conversationId,
    contactId,
    configOwnerUserId,
    inboundMessageId,
  } = args

  if (!args.late && isOfficeHours()) return

  try {
    const db = supabaseAdmin()

    const config = await loadAiConfig(db, accountId)
    if (!config || !config.autoReplyEnabled) return

    // Deterministic, user-configured responders win over the LLM — the
    // caller already excludes messages a Flow consumed. Message-level
    // automations (`new_message_received` / `keyword_match`) are
    // dispatched independently for this same inbound and may send their
    // own reply, so if the account has any active one we stand down to
    // avoid double-texting the customer. (Relationship triggers like
    // `first_inbound_message` don't count — they're not per-message
    // auto-responders.)
    const { data: autoResponders } = await db
      .from('automations')
      .select('id')
      .eq('account_id', accountId)
      .eq('is_active', true)
      .in('trigger_type', ['new_message_received', 'keyword_match'])
      .limit(1)
    if (autoResponders && autoResponders.length > 0) return

    const { data: conv, error: convErr } = await db
      .from('conversations')
      .select('assigned_agent_id, ai_autoreply_disabled, ai_reply_count')
      .eq('id', conversationId)
      .maybeSingle()
    if (convErr || !conv) return
    if (conv.assigned_agent_id) return // a human owns this thread
    if (conv.ai_autoreply_disabled) return // handed off / turned off here
    // Cheap early-out; the authoritative cap check is the atomic claim
    // below (this read can race a concurrent inbound).
    const maxReplies =
      config.autoReplyMaxPerConversation >= TOP_SETTING ? KEEP_ANSWERING : config.autoReplyMaxPerConversation
    if (conv.ai_reply_count >= maxReplies) return

    const messages = await buildConversationContext(db, conversationId)
    if (args.late) while (messages.at(-1)?.role === 'assistant') messages.pop()

    // Atomically claim a reply slot: the cap check + increment happen in
    // one UPDATE, so concurrent inbounds can never overshoot the cap. If
    // another inbound just took the last slot, `claimed` is false and we
    // skip the send. (We consume a slot slightly before the send lands —
    // fail-safe: under-reply rather than over-reply.)
    const claimAndSend = async (text: string): Promise<boolean> => {
      const { data: claimed, error } = await db.rpc('claim_ai_reply_slot', {
        conversation_id: conversationId,
        max_replies: maxReplies,
      })
      // A real error here (vs. losing the cap race) is almost always a
      // deploy issue — e.g. `claim_ai_reply_slot` not EXECUTE-able by the
      // service role, or the migration not applied. Log it loudly: a
      // silent return makes "auto-reply never fires" undiagnosable.
      if (error) console.error('[ai auto-reply] claim_ai_reply_slot failed:', error)
      if (claimed !== true) return false
      for (const [i, part] of splitReply(text).entries()) {
        if (i) await new Promise((resolve) => setTimeout(resolve, NEXT_PART_AFTER_MS))
        await engineSendText({
          accountId,
          userId: configOwnerUserId,
          conversationId,
          contactId,
          text: part,
          aiGenerated: true,
        })
      }
      // Answered, so no longer unread. A newer message counts itself again.
      const { error: readErr } = await db.from('conversations').update({ unread_count: 0 }).eq('id', conversationId)
      if (readErr) console.error('[ai auto-reply] clearing the unread count failed:', readErr.message)
      return true
    }

    if (args.wordless) {
      if (inboundMessageId && (await hasNewerInbound(db, conversationId, inboundMessageId))) return
      const ask = wordlessReply(args.wordless, messages)
      // Five photos in a row need one answer.
      if (messages.at(-1)?.content !== ask) await claimAndSend(ask)
      // It may be a payment screenshot, which only a person can check.
      if (args.wordless === 'file') {
        await askForPerson(db, config.handoffAgentId, { accountId, conversationId, contactId, messages })
      }
      return
    }

    if (messages.length === 0) return

    // Only "ok" or "thanks" since our last message: close once, then stay silent.
    const closing = closingReply(messages)
    if (closing === '') return
    if (closing) {
      if (inboundMessageId && (await hasNewerInbound(db, conversationId, inboundMessageId))) return
      await claimAndSend(closing)
      return
    }

    // Account-wide throttle on the shared BYO key. The per-conversation
    // cap bounds one thread; this bounds a burst across many threads (a
    // marketing blast landing 200 replies at once) so we never run the
    // owner's key past the provider's rate limit. Over the limit → skip
    // the auto-reply; the inbound still sits in the inbox for a human.
    const acctLimit = checkRateLimit(
      `ai-autoreply:${accountId}`,
      RATE_LIMITS.aiAutoReplyAccount,
    )
    if (!acctLimit.success) {
      console.warn(
        `[ai auto-reply] account ${accountId} hit the per-account rate limit — skipping this inbound.`,
      )
      return
    }

    // Every gate has passed — we're committed to attempting a reply, so
    // show the customer "typing…" (and mark their message read) while the
    // retrieval + LLM round trips run. Meta clears the indicator after
    // 25 s or when our reply lands, whichever is first, so there's
    // nothing to undo on the handoff / no-text path. Strictly
    // best-effort: a failed indicator must never cost us the reply.
    if (inboundMessageId) {
      await showTypingIndicator(db, accountId, inboundMessageId)
    }

    // Ground the reply in the account's knowledge base (best-effort).
    const knowledge = await retrieveKnowledge(
      db,
      accountId,
      config,
      latestUserMessage(messages),
    )

    const systemPrompt = buildSystemPrompt({
      userPrompt: config.systemPrompt,
      mode: 'auto_reply',
      knowledge,
    })

    const { text: answer, handoff, usage, waitsForDate, sendsQr, model } = await answerOrNothing({
      config,
      systemPrompt,
      messages,
    })

    // Record token spend on the account's BYO key. Fire-and-forget so it
    // never adds latency to the customer-facing send: `logAiUsage`
    // swallows its own errors, so the floating promise can't reject.
    // Logged regardless of handoff — the provider call happened either
    // way.
    void logAiUsage(db, {
      accountId,
      conversationId,
      mode: 'auto_reply',
      provider: config.provider,
      model: model ?? config.model,
      usage,
    })
    const text = withoutTeamPromises(answer)

    if (waitsForDate) {
      try {
        await tagWaitingForDate(db, { accountId, userId: configOwnerUserId, contactIds: [contactId] })
      } catch (err) {
        console.error('[ai auto-reply] saving the batch-date request failed:', err)
      }
    }

    // The model answers everything itself; a handoff only alerts the staff, and never
    // for a hello or a thank-you. With no answer at all the staff are alerted too.
    const talk = handoff || !text ? smallTalk(latestUserMessage(messages)) : null
    if (talk === 'thanks') return
    let needsPerson = (handoff || !text) && !talk
    const reply = text || (talk ? GREETING_REPLY : '')

    if (
      inboundMessageId &&
      (await hasNewerInbound(db, conversationId, inboundMessageId))
    ) {
      return
    }

    if (!reply) {
      await askForPerson(db, config.handoffAgentId, { accountId, conversationId, contactId, messages })
      return
    }

    if (!(await claimAndSend(reply))) return
    if (sendsQr) {
      try {
        await engineSendMedia({
          accountId, userId: configOwnerUserId, conversationId, contactId,
          kind: 'image', link: paymentQrUrl(), aiGenerated: true,
        })
      } catch (err) {
        // They were just told about a QR they did not get, and they want to pay.
        console.error('[ai auto-reply] sending the payment QR failed:', err)
        needsPerson = true
      }
    }
    if (needsPerson) {
      await askForPerson(db, config.handoffAgentId, { accountId, conversationId, contactId, messages })
    }
  } catch (err) {
    console.error('[ai auto-reply] dispatch failed:', err)
  }
}

/** Put the chat back under "Reply now" (our own answer just ended the wait) and
 *  alert the person chosen in the AI settings, or everyone. */
async function askForPerson(
  db: ReturnType<typeof supabaseAdmin>,
  agentId: string | null,
  args: { accountId: string; conversationId: string; contactId: string; messages: ChatMessage[] },
): Promise<void> {
  const { accountId, conversationId, contactId, messages } = args
  const [chat, contact] = await Promise.all([
    db.from('conversations').update({ last_reply_at: null }).eq('id', conversationId),
    db
      .from('contacts')
      .update({ awaiting_reply_since: new Date().toISOString() })
      .eq('id', contactId)
      .not('lead_status', 'in', '(bought,lost)'),
  ])
  const error = chat.error ?? contact.error
  if (error) console.error('[ai auto-reply] marking the chat for a person failed:', error.message)
  await sendPush(
    accountId,
    {
      title: t('needsPersonTitle'),
      body: latestUserMessage(messages).slice(0, 140),
      url: `/inbox?c=${conversationId}`,
      tag: `needs-person-${conversationId}`,
    },
    agentId ? [agentId] : undefined,
  )
}

async function hasNewerInbound(
  db: ReturnType<typeof supabaseAdmin>,
  conversationId: string,
  inboundMessageId: string,
): Promise<boolean> {
  const { data, error } = await db
    .from('messages')
    .select('message_id')
    .eq('conversation_id', conversationId)
    .eq('sender_type', 'customer')
    .order('created_at', { ascending: false })
    .limit(1)
  if (error || !data || data.length === 0) return false
  return data[0].message_id !== inboundMessageId
}

/**
 * Best-effort "typing…" for the inbound we're about to answer. Swallows
 * every failure (no WhatsApp config, bad token, Meta 4xx) with a warning
 * — the indicator is cosmetic, the reply is not.
 */
async function showTypingIndicator(
  db: ReturnType<typeof supabaseAdmin>,
  accountId: string,
  inboundMessageId: string,
): Promise<void> {
  try {
    const { phoneNumberId, accessToken } = await loadAccountMetaCredentials(
      db,
      accountId,
    )
    await sendTypingIndicator({
      phoneNumberId,
      accessToken,
      messageId: inboundMessageId,
    })
  } catch (err) {
    console.warn('[ai auto-reply] typing indicator failed (continuing):', err)
  }
}
