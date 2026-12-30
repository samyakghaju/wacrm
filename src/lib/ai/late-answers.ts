import { supabaseAdmin } from './admin-client'
import { dispatchInboundToAiReply } from './auto-reply'
import { waitingMessage, wordlessKind, type WaitingRow } from './waiting'

export const CONVERSATION = 'id, contact_id, last_inbound_at, last_reply_at'

export interface WaitingConversation {
  id: string
  contact_id: string
  last_inbound_at: string | null
  last_reply_at: string | null
}

/** Did an AI reply only pass this chat on to a person, who has not answered yet? */
export function passedOn(c: WaitingConversation): boolean {
  return !c.last_reply_at || (!!c.last_inbound_at && c.last_reply_at < c.last_inbound_at)
}

/** The message this chat still waits for an answer to, or null. */
export async function findWaiting(c: WaitingConversation, needsPerson: boolean): Promise<WaitingRow | null> {
  const { data, error } = await supabaseAdmin()
    .from('messages')
    .select('sender_type, content_type, content_text, ai_generated, message_id, created_at')
    .eq('conversation_id', c.id)
    .order('created_at', { ascending: false })
    .limit(20)
  if (error) throw error
  return waitingMessage(((data ?? []) as WaitingRow[]).reverse(), needsPerson, Date.now())
}

/** The person whose WhatsApp number the account sends from. */
export async function whatsappOwner(accountId: string): Promise<string | null> {
  const { data } = await supabaseAdmin()
    .from('whatsapp_config').select('user_id').eq('account_id', accountId).limit(1).maybeSingle()
  return data?.user_id ?? null
}

/** Have the AI answer that message, even in office hours. Never throws. */
export function answerLate(accountId: string, ownerId: string, c: WaitingConversation, message: WaitingRow): Promise<void> {
  return dispatchInboundToAiReply({
    accountId,
    conversationId: c.id,
    contactId: c.contact_id,
    configOwnerUserId: ownerId,
    inboundMessageId: message.message_id ?? undefined,
    wordless: message.content_text?.trim() ? undefined : wordlessKind(message.content_type),
    late: true,
  })
}

/**
 * Answer the chats that came in between `from` and `to` and that nobody answered.
 * Returns false when it ran out of time before the end of the list.
 */
export async function catchUp({ from, to, deadline, pauseMs = 3_000 }: {
  from: Date
  to: Date
  /** Start no new answer after this moment (ms). */
  deadline: number
  /** Google allows about 15 calls a minute. */
  pauseMs?: number
}): Promise<boolean> {
  const db = supabaseAdmin()
  const { data: accounts, error } = await db
    .from('ai_configs').select('account_id').eq('is_active', true).eq('auto_reply_enabled', true)
  if (error) throw error

  let answered = 0
  for (const { account_id: accountId } of (accounts ?? []) as { account_id: string }[]) {
    const ownerId = await whatsappOwner(accountId)
    if (!ownerId) continue
    const { data, error: listError } = await db
      .from('conversations')
      .select(CONVERSATION)
      .eq('account_id', accountId)
      .neq('status', 'closed')
      .is('assigned_agent_id', null)
      .eq('ai_autoreply_disabled', false)
      .gte('last_inbound_at', from.toISOString())
      .lt('last_inbound_at', to.toISOString())
      .order('last_inbound_at', { ascending: true })
      .limit(500)
    if (listError) throw listError
    for (const c of (data ?? []) as WaitingConversation[]) {
      if (Date.now() >= deadline) return false
      try {
        // Looked up just before answering, in case a person has replied meanwhile. A chat
        // the AI already passed on is left to that person, or it would say the same again.
        const message = await findWaiting(c, false)
        if (!message) continue
        await answerLate(accountId, ownerId, c, message)
        answered++
        await new Promise((resolve) => setTimeout(resolve, pauseMs))
      } catch (err) {
        console.error(`[ai catch-up] chat ${c.id} failed:`, err)
      }
    }
  }
  console.info(`[ai catch-up] finished, tried ${answered} chats`)
  return true
}
