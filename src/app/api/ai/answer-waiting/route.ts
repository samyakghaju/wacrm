import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { dispatchInboundToAiReply } from '@/lib/ai/auto-reply'
import { REPLY_WINDOW_MS, waitingMessage, wordlessKind, type WaitingRow } from '@/lib/ai/waiting'

export const maxDuration = 120

const CONVERSATION = 'id, contact_id, last_inbound_at, last_reply_at'

interface Conversation {
  id: string
  contact_id: string
  last_inbound_at: string | null
  last_reply_at: string | null
}

async function findWaiting(c: Conversation) {
  const { data, error } = await supabaseAdmin()
    .from('messages')
    .select('sender_type, content_type, content_text, ai_generated, message_id, created_at')
    .eq('conversation_id', c.id)
    .order('created_at', { ascending: false })
    .limit(20)
  if (error) throw error
  const needsPerson = !c.last_reply_at || (!!c.last_inbound_at && c.last_reply_at < c.last_inbound_at)
  return waitingMessage(((data ?? []) as WaitingRow[]).reverse(), needsPerson, Date.now())
}

/** GET: chats from the last day that still wait for a real answer. Sends nothing. */
export async function GET() {
  try {
    const { accountId } = await requireRole('agent')
    const { data, error } = await supabaseAdmin()
      .from('conversations')
      .select(CONVERSATION)
      .eq('account_id', accountId)
      .neq('status', 'closed')
      .is('assigned_agent_id', null)
      .eq('ai_autoreply_disabled', false)
      .gte('last_inbound_at', new Date(Date.now() - REPLY_WINDOW_MS).toISOString())
      .order('last_inbound_at', { ascending: true })
      .limit(500)
    if (error) throw error
    const all = (data ?? []) as Conversation[]
    const waiting: { id: string; text: string | null; type: string; at: string }[] = []
    for (let i = 0; i < all.length; i += 20) {
      const found = await Promise.all(all.slice(i, i + 20).map((c) => findWaiting(c)))
      found.forEach((m, j) => {
        if (m) waiting.push({ id: all[i + j].id, text: m.content_text, type: m.content_type, at: m.created_at })
      })
    }
    return NextResponse.json({ checked: all.length, waiting })
  } catch (err) {
    return toErrorResponse(err)
  }
}

/** PATCH: clear the unread number on chats the AI has already answered. */
export async function PATCH() {
  try {
    const { accountId } = await requireRole('agent')
    const db = supabaseAdmin()
    const { data, error } = await db
      .from('conversations')
      .select('id')
      .eq('account_id', accountId)
      .gt('unread_count', 0)
      .limit(500)
    if (error) throw error
    const ids = ((data ?? []) as { id: string }[]).map((c) => c.id)
    let cleared = 0
    for (let i = 0; i < ids.length; i += 20) {
      await Promise.all(
        ids.slice(i, i + 20).map(async (id) => {
          const { data: last } = await db
            .from('messages')
            .select('ai_generated')
            .eq('conversation_id', id)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle()
          if (!last?.ai_generated) return
          const { error: upErr } = await db.from('conversations').update({ unread_count: 0 }).eq('id', id)
          if (!upErr) cleared++
        }),
      )
    }
    return NextResponse.json({ unread: ids.length, cleared })
  } catch (err) {
    return toErrorResponse(err)
  }
}

/** POST { conversation_id }: have the AI answer one waiting chat. */
export async function POST(request: Request) {
  try {
    const { accountId } = await requireRole('agent')
    const body = await request.json().catch(() => null)
    const id = typeof body?.conversation_id === 'string' ? body.conversation_id : ''
    const db = supabaseAdmin()
    const [{ data: conv }, { data: whatsapp }] = await Promise.all([
      db.from('conversations').select(CONVERSATION).eq('id', id).eq('account_id', accountId).maybeSingle(),
      db.from('whatsapp_config').select('user_id').eq('account_id', accountId).limit(1).maybeSingle(),
    ])
    if (!conv || !whatsapp) return NextResponse.json({ sent: null, reason: 'not_found' }, { status: 404 })
    const message = await findWaiting(conv as Conversation)
    if (!message) return NextResponse.json({ sent: null, reason: 'not_waiting' })

    const startedAt = new Date().toISOString()
    await dispatchInboundToAiReply({
      accountId,
      conversationId: conv.id,
      contactId: conv.contact_id,
      configOwnerUserId: whatsapp.user_id,
      inboundMessageId: message.message_id ?? undefined,
      wordless: message.content_text?.trim() ? undefined : wordlessKind(message.content_type),
      late: true,
    })
    const { data: reply } = await db
      .from('messages')
      .select('content_text, status')
      .eq('conversation_id', conv.id)
      .eq('ai_generated', true)
      .gte('created_at', startedAt)
      .limit(1)
      .maybeSingle()
    return NextResponse.json({ sent: reply?.content_text ?? null })
  } catch (err) {
    return toErrorResponse(err)
  }
}
