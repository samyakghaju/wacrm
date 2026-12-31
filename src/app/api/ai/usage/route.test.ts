import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  rows: [] as Record<string, unknown>[],
  since: null as string | null,
  ranges: [] as [number, number][],
  counts: { customer: 9, ai: 5, agent: 2, auto: 1 } as Record<string, number>,
  countError: null as null | { message: string },
}))

vi.mock('next/server', () => ({
  NextResponse: {
    json: (body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    }),
  },
}))

vi.mock('@/lib/auth/account', () => ({
  requireRole: async () => ({
    accountId: 'acc-1',
    userId: 'user-1',
    role: 'admin',
    supabase: {
      from: (table: string) => {
        if (table === 'messages') {
          const seen: Record<string, unknown> = {}
          const q: Record<string, unknown> = {
            eq: (column: string, value: unknown) => { seen[column] = value; return q },
            then: (done: (r: unknown) => unknown) => {
              const kind = seen.sender_type === 'bot' ? (seen.ai_generated ? 'ai' : 'auto') : String(seen.sender_type)
              const count = seen['conversations.account_id'] === 'acc-1' ? h.counts[kind] : null
              return Promise.resolve({ count, error: h.countError }).then(done)
            },
          }
          for (const name of ['select', 'gte', 'neq']) q[name] = () => q
          return q
        }
        const chain = {
          select: () => chain,
          eq: () => chain,
          gte: (_col: string, value: string) => {
            h.since = value
            return chain
          },
          order: () => chain,
          range: async (from: number, to: number) => {
            h.ranges.push([from, to])
            const end = Math.min(to + 1, from + 1000)
            return { data: h.rows.slice(from, end), error: null }
          },
        }
        return chain
      },
    },
  }),
  toErrorResponse: () => ({ body: { error: 'error' }, status: 500 }),
}))

import { GET } from './route'

type UsageBody = {
  messages: { today: object; window: object } | null
  free: { resets_at: string; models: { used: number; limit: number }[] } | null
  truncated: boolean
  time_zone: string
  totals: { calls: number; total_tokens: number }
  daily: { date: string; tokens: number; calls: number }[]
}

function get(query: string) {
  return GET(new Request(`http://t/api/ai/usage?${query}`)) as unknown as Promise<{
    status: number
    body: UsageBody
  }>
}

function row(createdAt: string, tokens = 10) {
  return {
    created_at: createdAt,
    mode: 'draft',
    provider: 'openai',
    model: 'gpt-test',
    prompt_tokens: tokens,
    completion_tokens: 0,
    total_tokens: tokens,
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-05-18T12:00:00Z'))
  h.rows = []
  h.since = null
  h.ranges = []
})

afterEach(() => {
  vi.useRealTimers()
})

describe('GET /api/ai/usage', () => {
  it('buckets days in the caller time zone', async () => {
    h.rows = [row('2026-05-18T03:00:00Z')]
    const la = await get('days=2&tz=America/Los_Angeles')
    expect(la.body.time_zone).toBe('America/Los_Angeles')
    expect(h.since).toBe('2026-05-17T07:00:00.000Z')
    expect(la.body.daily).toEqual([
      { date: '2026-05-17', tokens: 10, calls: 1 },
      { date: '2026-05-18', tokens: 0, calls: 0 },
    ])

    const utc = await get('days=2')
    expect(utc.body.time_zone).toBe('UTC')
    expect(utc.body.daily[1]).toEqual({ date: '2026-05-18', tokens: 10, calls: 1 })
  })

  it('falls back to UTC for an invalid zone', async () => {
    const res = await get('days=2&tz=Mars/Olympus')
    expect(res.body.time_zone).toBe('UTC')
  })

  it('pages past the 1000-row response cap', async () => {
    h.rows = Array.from({ length: 2500 }, () => row('2026-05-18T10:00:00Z', 1))
    const res = await get('days=1')
    expect(res.body.totals.calls).toBe(2500)
    expect(res.body.truncated).toBe(false)
    expect(h.ranges.length).toBeGreaterThan(2)
  })

  it('flags truncation once the row cap is exceeded', async () => {
    h.rows = Array.from({ length: 10_050 }, () => row('2026-05-18T10:00:00Z', 1))
    const res = await get('days=1')
    expect(res.body.truncated).toBe(true)
    expect(res.body.totals.calls).toBe(10_000)
  })

  it('counts what customers, the AI, people and automations sent', async () => {
    const counts = { customers: 9, ai: 5, people: 2, automatic: 1 }
    expect((await get('days=7')).body.messages).toEqual({ today: counts, window: counts })
    h.countError = { message: 'down' }
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await get('days=7')
    h.countError = null
    expect(res.status).toBe(200)
    expect(res.body.messages).toBeNull()
  })

  it('counts the free calls used since midnight in California', async () => {
    vi.setSystemTime(new Date('2026-05-18T12:00:00Z'))
    const used = (created_at: string, model: string) => ({ ...row(created_at), model })
    h.rows = [
      used('2026-05-18T10:00:00Z', 'gemini-3.5-flash-lite'),
      used('2026-05-18T07:30:00Z', 'gemini-3.1-flash-lite'),
      used('2026-05-18T06:30:00Z', 'gemini-3.5-flash-lite'),
    ]
    const { free } = (await get('days=7')).body
    expect(free?.resets_at).toBe('2026-05-19T07:00:00.000Z')
    expect(free?.models.map((m) => [m.used, m.limit])).toEqual([[1, 500], [1, 500], [0, 20], [0, 20]])

    h.rows = [used('2026-05-18T10:00:00Z', 'claude-haiku-5-5')]
    expect((await get('days=7')).body.free).toBeNull()
  })
})
