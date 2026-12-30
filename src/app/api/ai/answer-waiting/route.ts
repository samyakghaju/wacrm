import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import {
  answerLate, CONVERSATION, findWaiting, passedOn, whatsappOwner, type WaitingConversation,
} from '@/lib/ai/late-answers'
import { REPLY_WINDOW_MS } from '@/lib/ai/waiting'

export const maxDuration = 120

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
    const all = (data ?? []) as WaitingConversation[]
    const waiting: { id: string; text: string | null; type: string; at: string }[] = []
    for (let i = 0; i < all.length; i += 20) {
      const found = await Promise.all(all.slice(i, i + 20).map((c) => findWaiting(c, passedOn(c))))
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
    const [{ data }, ownerId] = await Promise.all([
      db.from('conversations').select(CONVERSATION).eq('id', id).eq('account_id', accountId).maybeSingle(),
      whatsappOwner(accountId),
    ])
    const conv = data as WaitingConversation | null
    if (!conv || !ownerId) return NextResponse.json({ sent: null, reason: 'not_found' }, { status: 404 })
    const message = await findWaiting(conv, passedOn(conv))
    if (!message) return NextResponse.json({ sent: null, reason: 'not_waiting' })

    const startedAt = new Date().toISOString()
    await answerLate(accountId, ownerId, conv, message)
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
