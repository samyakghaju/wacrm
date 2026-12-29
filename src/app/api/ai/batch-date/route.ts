import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { tagWaitingForDate } from '@/lib/contacts/batch-date'

/** GET ?q=word: the account's messages with that word, newest first. */
export async function GET(request: Request) {
  try {
    const { accountId } = await requireRole('agent')
    const q = (new URL(request.url).searchParams.get('q') ?? '').replace(/[%_\\]/g, '').trim()
    if (q.length < 3) return NextResponse.json({ messages: [] })
    const { data, error } = await supabaseAdmin()
      .from('messages')
      .select('conversation_id, sender_type, content_text, created_at, conversations!inner(account_id, contact_id)')
      .eq('conversations.account_id', accountId)
      .ilike('content_text', `%${q}%`)
      .order('created_at', { ascending: false })
      .limit(200)
    if (error) throw error
    return NextResponse.json({ messages: data })
  } catch (err) {
    return toErrorResponse(err)
  }
}

/** POST { contact_ids }: save these people as waiting for the batch date. */
export async function POST(request: Request) {
  try {
    const { accountId, userId } = await requireRole('admin')
    const body = await request.json().catch(() => null)
    const ids: string[] = Array.isArray(body?.contact_ids)
      ? body.contact_ids.filter((id: unknown) => typeof id === 'string').slice(0, 200)
      : []
    if (ids.length === 0) return NextResponse.json({ saved: 0 })
    const db = supabaseAdmin()
    const { data, error } = await db.from('contacts').select('id').eq('account_id', accountId).in('id', ids)
    if (error) throw error
    const contactIds = (data ?? []).map((c) => c.id as string)
    return NextResponse.json({ saved: await tagWaitingForDate(db, { accountId, userId, contactIds }) })
  } catch (err) {
    return toErrorResponse(err)
  }
}
