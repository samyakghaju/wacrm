import { NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { GEMINI_FREE_CALLS, GEMINI_TIME_ZONE } from '@/lib/ai/gemini'
import { resolveTimeZone, zonedDayKey, zonedDayStart, zonedLastNDayKeys } from '@/lib/ai/usage-days'
import { fetchPagesUpTo } from '@/lib/supabase/paged-query'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

// Rows are aggregated in-process over a bounded window. An active
// account writes a handful of rows per conversation, so 30 days sits
// comfortably under this cap; we surface `truncated` when it doesn't so
// the UI can say "showing a partial window" rather than under-reporting
// silently.
const MAX_ROWS = 10_000
const DEFAULT_WINDOW_DAYS = 30

interface UsageRow {
  created_at: string
  mode: 'auto_reply' | 'draft'
  provider: string
  model: string
  prompt_tokens: number
  completion_tokens: number
  total_tokens: number
}

/** How many messages customers, the AI, people and automations sent since then. Null if it cannot tell. */
async function countMessages(db: SupabaseClient, accountId: string, since: Date) {
  const base = () =>
    db
      .from('messages')
      .select('id, conversations!inner(account_id)', { count: 'exact', head: true })
      .eq('conversations.account_id', accountId)
      .gte('created_at', since.toISOString())
  const sent = () => base().neq('status', 'failed')
  const results = await Promise.all([
    base().eq('sender_type', 'customer'),
    sent().eq('sender_type', 'bot').eq('ai_generated', true),
    sent().eq('sender_type', 'agent'),
    sent().eq('sender_type', 'bot').eq('ai_generated', false),
  ])
  const failed = results.find((r) => r.error)
  if (failed) {
    console.error('[ai/usage GET] counting messages failed:', failed.error)
    return null
  }
  const [customers, ai, people, automatic] = results.map((r) => r.count ?? 0)
  return { customers, ai, people, automatic }
}

/**
 * GET /api/ai/usage?days=30&tz=Europe/Vilnius  (admin+)
 *
 * Token-spend summary for the account's BYO key over the last `days`
 * (1–90, default 30): totals, per-mode + per-model breakdowns, and a
 * zero-filled daily series for charting. Admin-only, mirroring the
 * `ai_usage_log` SELECT policy — spend is billing-class.
 */
export async function GET(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('admin')

    const url = new URL(request.url)
    const rawDays = Number(url.searchParams.get('days'))
    // Guard `>= 1`, not just `isFinite`: a missing/blank param is
    // Number(null)/Number('') === 0, which is finite — without the lower
    // bound the default would never apply and the window would collapse
    // to a single day.
    const days =
      Number.isFinite(rawDays) && rawDays >= 1
        ? Math.min(90, Math.floor(rawDays))
        : DEFAULT_WINDOW_DAYS

    const timeZone = resolveTimeZone(url.searchParams.get('tz'))
    const dayKeys = zonedLastNDayKeys(days, timeZone)
    const since = zonedDayStart(dayKeys[0], timeZone)

    let all: UsageRow[]
    try {
      all = await fetchPagesUpTo<UsageRow>(
        (from, to) =>
          supabase
            .from('ai_usage_log')
            .select(
              'created_at, mode, provider, model, prompt_tokens, completion_tokens, total_tokens',
            )
            .eq('account_id', accountId)
            .gte('created_at', since.toISOString())
            .order('created_at', { ascending: false })
            .order('id', { ascending: false })
            .range(from, to),
        MAX_ROWS + 1,
      )
    } catch (error) {
      console.error('[ai/usage GET] fetch error:', error)
      return NextResponse.json(
        { error: t('ai.loadUsageFailed') },
        { status: 500 },
      )
    }

    const truncated = all.length > MAX_ROWS
    const rows = truncated ? all.slice(0, MAX_ROWS) : all

    // Totals.
    let promptTokens = 0
    let completionTokens = 0
    let totalTokens = 0

    // Per-mode + per-model tallies.
    const byMode = {
      auto_reply: { calls: 0, tokens: 0 },
      draft: { calls: 0, tokens: 0 },
    }
    const modelMap = new Map<
      string,
      { model: string; provider: string; calls: number; tokens: number }
    >()

    // Zero-filled daily buckets so the chart shows quiet days as gaps,
    // not missing points. Oldest → newest, in the caller's time zone.
    const daily = new Map<string, { date: string; tokens: number; calls: number }>()
    for (const key of dayKeys) {
      daily.set(key, { date: key, tokens: 0, calls: 0 })
    }

    for (const r of rows) {
      promptTokens += r.prompt_tokens
      completionTokens += r.completion_tokens
      totalTokens += r.total_tokens

      // `mode` is DB-CHECK-constrained to these two values.
      byMode[r.mode].calls += 1
      byMode[r.mode].tokens += r.total_tokens

      const mk = `${r.provider}:${r.model}`
      const m =
        modelMap.get(mk) ??
        { model: r.model, provider: r.provider, calls: 0, tokens: 0 }
      m.calls += 1
      m.tokens += r.total_tokens
      modelMap.set(mk, m)

      const bucket = daily.get(zonedDayKey(r.created_at, timeZone))
      if (bucket) {
        bucket.tokens += r.total_tokens
        bucket.calls += 1
      }
    }

    const byModel = [...modelMap.values()].sort((a, b) => b.tokens - a.tokens)

    // Only while the free Gemini models are in use; rows are newest first.
    const today = zonedDayKey(new Date(), GEMINI_TIME_ZONE)
    const usedToday = rows.filter((r) => zonedDayKey(r.created_at, GEMINI_TIME_ZONE) === today)
    const free = rows[0]?.model in GEMINI_FREE_CALLS
      ? {
          resets_at: new Date(zonedDayStart(today, GEMINI_TIME_ZONE).getTime() + 24 * 3_600_000).toISOString(),
          models: Object.entries(GEMINI_FREE_CALLS).map(([model, limit]) => ({
            model, limit, used: usedToday.filter((r) => r.model === model).length,
          })),
        }
      : null

    const [messagesToday, messagesInWindow] = await Promise.all([
      countMessages(supabase, accountId, zonedDayStart(dayKeys[dayKeys.length - 1], timeZone)),
      countMessages(supabase, accountId, since),
    ])

    return NextResponse.json({
      free,
      messages: messagesToday && messagesInWindow && { today: messagesToday, window: messagesInWindow },
      window_days: days,
      time_zone: timeZone,
      truncated,
      totals: {
        calls: rows.length,
        prompt_tokens: promptTokens,
        completion_tokens: completionTokens,
        total_tokens: totalTokens,
      },
      by_mode: byMode,
      by_model: byModel,
      daily: [...daily.values()],
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}
