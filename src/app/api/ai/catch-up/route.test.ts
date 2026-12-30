import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ catchUp: vi.fn(), work: null as null | (() => Promise<void>) }))
vi.mock('@/lib/ai/late-answers', () => ({ catchUp: h.catchUp }))
vi.mock('next/server', async (original) => ({
  ...(await original<typeof import('next/server')>()),
  after: (work: () => Promise<void>) => { h.work = work },
}))

import { GET } from './route'

const fetchMock = vi.fn()
const call = (query = '', auth = 'Bearer s3cret') =>
  GET(new Request(`https://x/api/ai/catch-up${query}`, { headers: { authorization: auth } }))
const at = (nepalTime: string) => vi.setSystemTime(new Date(`${nepalTime}+05:45`))

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubEnv('CRON_SECRET', 's3cret')
  vi.stubEnv('VERCEL_PROJECT_PRODUCTION_URL', 'crm.example')
  vi.stubGlobal('fetch', fetchMock.mockReset().mockResolvedValue(new Response('')))
  h.catchUp.mockReset().mockResolvedValue(true)
  h.work = null
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals() })

it('needs the secret, and does nothing at the weekend', async () => {
  at('2026-12-30T17:10:00')
  expect((await call('', 'Bearer wrong!')).status).toBe(401)
  vi.stubEnv('CRON_SECRET', '')
  expect((await call('', 'Bearer ')).status).toBe(503)
  vi.stubEnv('CRON_SECRET', 's3cret')
  at('2027-01-02T17:10:00')
  expect(await (await call()).json()).toEqual({ started: false })
  expect(h.work).toBeNull()
})

it('answers the chats of that office day', async () => {
  at('2026-12-30T17:10:00')
  expect((await call()).status).toBe(202)
  await h.work!()
  expect(h.catchUp).toHaveBeenCalledWith(expect.objectContaining({
    from: new Date('2026-12-30T10:00:00+05:45'), to: new Date('2026-12-30T17:00:00+05:45'),
  }))
  expect(fetchMock).not.toHaveBeenCalled()
})

it('waits for closing time when it is called early', async () => {
  at('2026-12-30T16:45:00')
  await call()
  const early = h.work!()
  await vi.runAllTimersAsync()
  await early
  expect(h.catchUp).not.toHaveBeenCalled()
  expect(String(fetchMock.mock.calls[0][0])).toBe('https://crm.example/api/ai/catch-up?hop=1')
  expect(fetchMock.mock.calls[0][1].headers.authorization).toBe('Bearer s3cret')

  at('2026-12-30T16:59:00')
  await call('?hop=5')
  const almost = h.work!()
  await vi.runAllTimersAsync()
  await almost
  expect(h.catchUp).toHaveBeenCalledOnce()
  expect(Date.now()).toBe(Date.parse('2026-12-30T17:00:00+05:45'))
})

it('goes on in a new run when time is up, but not for ever', async () => {
  at('2026-12-30T17:10:00')
  h.catchUp.mockResolvedValue(false)
  await call('?hop=3')
  await h.work!()
  expect(String(fetchMock.mock.calls[0][0])).toContain('hop=4')
  fetchMock.mockClear()
  await call('?hop=12')
  await h.work!()
  expect(fetchMock).not.toHaveBeenCalled()
})
