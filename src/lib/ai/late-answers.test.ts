import { beforeEach, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  chats: [] as Record<string, unknown>[],
  messages: {} as Record<string, Record<string, unknown>[]>,
  range: [] as string[],
  dispatch: vi.fn(),
}))
vi.mock('./auto-reply', () => ({ dispatchInboundToAiReply: h.dispatch }))
vi.mock('./admin-client', () => ({
  supabaseAdmin: () => ({
    from: (table: string) => {
      let chat = ''
      const result = () =>
        table === 'ai_configs' ? [{ account_id: 'a' }]
        : table === 'conversations' ? h.chats
        : [...(h.messages[chat] ?? [])].reverse()
      const q: Record<string, unknown> = {
        eq: (column: string, value: string) => { if (column === 'conversation_id') chat = value; return q },
        gte: (_: string, value: string) => { h.range[0] = value; return q },
        lt: (_: string, value: string) => { h.range[1] = value; return q },
        maybeSingle: async () => ({ data: { user_id: 'owner' } }),
        then: (done: (r: unknown) => unknown) => Promise.resolve({ data: result(), error: null }).then(done),
      }
      for (const name of ['select', 'neq', 'is', 'order', 'limit']) q[name] = () => q
      return q
    },
  }),
}))

import { catchUp } from './late-answers'

const now = Date.now()
const message = (sender_type: string, content_text: string | null, more = {}) => ({
  sender_type, content_text, content_type: 'text', ai_generated: false, message_id: 'w1',
  created_at: new Date(now - 60_000).toISOString(), ...more,
})
const chat = (id: string, ...messages: Record<string, unknown>[]) => {
  h.chats.push({ id, contact_id: `c-${id}`, last_inbound_at: new Date(now).toISOString(), last_reply_at: null })
  h.messages[id] = messages
}
const run = (deadline = now + 60_000) => catchUp({ from: new Date(1), to: new Date(2), deadline, pauseMs: 0 })
const answered = () => h.dispatch.mock.calls.map((c) => c[0].conversationId)

beforeEach(() => { h.chats = []; h.messages = {}; h.range = []; h.dispatch.mockReset() })

it('answers only the chats that nobody answered', async () => {
  chat('waiting', message('customer', 'fee kati ho'))
  chat('welcomed', message('customer', 'location?'), message('bot', 'Namaste!'))
  chat('by-staff', message('customer', 'fee kati ho'), message('agent', '18k'))
  chat('said-ok', message('customer', 'ok'))
  expect(await run()).toBe(true)
  expect(answered()).toEqual(['waiting', 'welcomed'])
  expect(h.dispatch.mock.calls[0][0]).toMatchObject({ accountId: 'a', contactId: 'c-waiting', configOwnerUserId: 'owner', late: true })
  expect(h.range).toEqual([new Date(1).toISOString(), new Date(2).toISOString()])
})

it('does not repeat what the AI already said, even if a person is still needed', async () => {
  chat('photo', message('customer', null, { content_type: 'image' }), message('bot', 'Yo file herna mildaina', { ai_generated: true }))
  await run()
  expect(answered()).toEqual([])
})

it('goes on after a failure, and says when time ran out', async () => {
  chat('one', message('customer', 'hello?'))
  chat('two', message('customer', 'hello?'))
  vi.spyOn(console, 'error').mockImplementation(() => {})
  h.dispatch.mockRejectedValueOnce(new Error('down'))
  expect(await run()).toBe(true)
  expect(answered()).toEqual(['one', 'two'])
  h.dispatch.mockClear()
  expect(await run(now - 1)).toBe(false)
  expect(answered()).toEqual([])
})
