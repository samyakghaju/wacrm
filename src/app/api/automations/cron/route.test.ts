import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ due: [] as { id: string }[], claim: vi.fn(), resume: vi.fn() }))
vi.mock('@/lib/automations/admin-client', () => ({
  supabaseAdmin: () => {
    const q: Record<string, unknown> = { limit: async () => ({ data: h.due, error: null }) }
    for (const name of ['from', 'select', 'eq', 'lte', 'order']) q[name] = () => q
    return q
  },
}))
vi.mock('@/lib/automations/engine', () => ({
  claimPendingExecution: h.claim,
  expireAwaitingReplies: async () => 0,
  requeueStalledExecutions: async () => 0,
  resumePendingExecution: h.resume,
}))

import { GET } from './route'

const call = (headers: Record<string, string> = {}) => GET(new Request('http://x/api/automations/cron', { headers }))

beforeEach(() => {
  vi.stubEnv('AUTOMATION_CRON_SECRET', 'pinger')
  vi.stubEnv('CRON_SECRET', 'vercel')
  h.due = [{ id: 'one' }, { id: 'taken' }]
  h.claim.mockReset().mockImplementation(async (id: string) => id !== 'taken')
  h.resume.mockReset()
})
afterEach(() => vi.unstubAllEnvs())

it('lets in Vercel and an external pinger, each with its own secret', async () => {
  const good: Record<string, string>[] = [{ authorization: 'Bearer vercel' }, { 'x-cron-secret': 'pinger' }]
  for (const headers of good) {
    h.resume.mockClear()
    expect(await (await call(headers)).json()).toMatchObject({ processed: 1 })
    expect(h.resume).toHaveBeenCalledWith(expect.objectContaining({ id: 'one' }))
  }
})

it('refuses everyone else', async () => {
  for (const headers of [{}, { authorization: 'Bearer pinger' }, { 'x-cron-secret': 'vercel' }, { authorization: 'Bearer ' }]) {
    expect((await call(headers as Record<string, string>)).status).toBe(401)
  }
  vi.stubEnv('CRON_SECRET', '')
  expect((await call({ authorization: 'Bearer ' })).status).toBe(401)
  vi.stubEnv('AUTOMATION_CRON_SECRET', '')
  expect((await call()).status).toBe(503)
  expect(h.resume).not.toHaveBeenCalled()
})
