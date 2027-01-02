import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { summarizeDay, type DayAiCall, type DayMessage } from '@/lib/ai/usage-day'
import { resolveTimeZone, zonedDayStart } from '@/lib/ai/usage-days'
import { fetchPagesUpTo } from '@/lib/supabase/paged-query'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')
const MAX_ROWS = 20_000

/** The day after `YYYY-MM-DD`, or null if that is not a real date. */
function nextDay(date: string): string | null {
  const time = /^\d{4}-\d{2}-\d{2}$/.test(date) ? Date.parse(`${date}T00:00:00Z`) : NaN
  if (Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== date) return null
  return new Date(time + 86_400_000).toISOString().slice(0, 10)
}

/** GET /api/ai/usage/day?date=2026-12-31&tz=Asia/Kathmandu (admin+): everything about one day. */
export async function GET(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('admin')
    const params = new URL(request.url).searchParams
    const date = params.get('date') ?? ''
    const next = nextDay(date)
    if (!next) return NextResponse.json({ error: t('ai.loadUsageFailed') }, { status: 400 })
    const timeZone = resolveTimeZone(params.get('tz'))
    const start = zonedDayStart(date, timeZone)
    const from = start.toISOString()
    const to = zonedDayStart(next, timeZone).toISOString()

    try {
      const [messages, calls, tagged, contacts] = await Promise.all([
        fetchPagesUpTo<DayMessage>(
          (a, b) =>
            supabase
              .from('messages')
              .select('conversation_id, sender_type, ai_generated, status, created_at, conversations!inner(account_id)')
              .eq('conversations.account_id', accountId)
              .gte('created_at', from).lt('created_at', to)
              .order('created_at').order('id').range(a, b),
          MAX_ROWS,
        ),
        fetchPagesUpTo<DayAiCall>(
          (a, b) =>
            supabase
              .from('ai_usage_log')
              .select('mode, model, total_tokens')
              .eq('account_id', accountId)
              .gte('created_at', from).lt('created_at', to)
              .order('created_at').order('id').range(a, b),
          MAX_ROWS,
        ),
        fetchPagesUpTo<{ tags: { name: string; color: string } | null }>(
          (a, b) =>
            supabase
              .from('contact_tags')
              .select('tags(name, color), contacts!inner(account_id)')
              .eq('contacts.account_id', accountId)
              .gte('created_at', from).lt('created_at', to)
              .order('created_at').order('id').range(a, b)
              .returns<{ tags: { name: string; color: string } | null }[]>(),
          MAX_ROWS,
        ),
        supabase
          .from('contacts')
          .select('id', { count: 'exact', head: true })
          .eq('account_id', accountId)
          .gte('created_at', from).lt('created_at', to),
      ])
      if (contacts.error) throw new Error(contacts.error.message)

      const tags = new Map<string, { name: string; color: string; people: number }>()
      for (const { tags: tag } of tagged) {
        if (!tag) continue
        const seen = tags.get(tag.name) ?? { ...tag, people: 0 }
        seen.people += 1
        tags.set(tag.name, seen)
      }
      return NextResponse.json({
        date,
        ...summarizeDay(messages, calls, start),
        new_contacts: contacts.count ?? 0,
        tags: [...tags.values()].sort((a, b) => b.people - a.people),
      })
    } catch (error) {
      console.error('[ai/usage/day GET] fetch error:', error)
      return NextResponse.json({ error: t('ai.loadUsageFailed') }, { status: 500 })
    }
  } catch (err) {
    return toErrorResponse(err)
  }
}
