import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ rpc: vi.fn(), sendPush: vi.fn() }))
vi.mock('@/lib/automations/admin-client', () => ({ supabaseAdmin: () => ({ rpc: h.rpc }) }))
vi.mock('@/lib/push/send', () => ({ sendPush: h.sendPush }))

import { GET } from './route'

const call = (auth?: string) =>
  GET(new Request('http://x/api/follow-ups/daily', { headers: auth ? { authorization: auth } : {} }))

describe('GET /api/follow-ups/daily', () => {
  beforeEach(() => {
    vi.stubEnv('CRON_SECRET', 's3cret')
    h.rpc.mockReset()
    h.sendPush.mockReset().mockResolvedValue(1)
  })
  afterEach(() => vi.unstubAllEnvs())

  it('does nothing without the secret', async () => {
    expect((await call()).status).toBe(401)
    expect((await call('Bearer wrong!')).status).toBe(401)
    vi.stubEnv('CRON_SECRET', '')
    expect((await call('Bearer ')).status).toBe(503)
    expect(h.rpc).not.toHaveBeenCalled()
  })

  it('alerts each account once, naming how many people are due', async () => {
    h.rpc.mockResolvedValue({
      data: [
        { account_id: 'a', user_id: 'u1', due_count: 3 },
        { account_id: 'a', user_id: 'u2', due_count: 3 },
        { account_id: 'b', user_id: 'u3', due_count: 1 },
      ],
      error: null,
    })
    expect(await (await call('Bearer s3cret')).json()).toEqual({ accounts: 2, sent: 2 })
    expect(h.sendPush).toHaveBeenCalledWith(
      'a',
      expect.objectContaining({ url: '/follow-ups', body: '3 people need a reply or follow-up today.' }),
      ['u1', 'u2']
    )
    expect(h.sendPush.mock.calls[1][1].body).toBe('1 person needs a reply or follow-up today.')
  })
})
