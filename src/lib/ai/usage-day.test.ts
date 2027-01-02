import { expect, it } from 'vitest'
import { summarizeDay, type DayMessage } from './usage-day'

// Midnight of 31 December in Nepal.
const START = new Date('2026-12-30T18:15:00Z')
const msg = (conversation_id: string, at: string, p: Partial<DayMessage> = {}): DayMessage => ({
  conversation_id, created_at: at, sender_type: 'customer', ai_generated: false, status: 'delivered', ...p,
})

it('counts who sent what, which chats got no reply, and the hour in Nepal', () => {
  const day = summarizeDay(
    [
      msg('a', '2026-12-30T18:20:00Z'),
      msg('a', '2026-12-31T11:30:00Z'),
      msg('a', '2026-12-31T11:31:00Z', { sender_type: 'bot', ai_generated: true }),
      msg('b', '2026-12-31T18:14:00Z'),
      // Never arrived, so b is still without a reply.
      msg('b', '2026-12-31T18:14:30Z', { sender_type: 'bot', status: 'failed' }),
      msg('c', '2026-12-31T05:00:00Z', { sender_type: 'bot', ai_generated: null }),
      msg('c', '2026-12-31T05:00:00Z', { sender_type: 'agent' }),
    ],
    [],
    START,
  )
  expect(day.messages).toEqual({ customers: 3, ai: 1, people: 1, automatic: 1 })
  expect([day.failed, day.chats, day.unanswered]).toEqual([1, 2, 1])
  expect(day.hours.filter((h) => h.customers || h.replies)).toEqual([
    { hour: 0, customers: 1, replies: 0 },
    { hour: 10, customers: 0, replies: 2 },
    { hour: 17, customers: 1, replies: 1 },
    { hour: 23, customers: 1, replies: 0 },
  ])
})

it('adds up the AI calls by model', () => {
  const call = (model: string, mode: 'auto_reply' | 'draft') => ({ model, mode, total_tokens: 10 })
  expect(summarizeDay([], [call('x', 'draft'), call('y', 'auto_reply'), call('y', 'draft')], START).ai).toEqual({
    calls: 3, replies: 1, tokens: 30, models: [{ model: 'y', calls: 2, tokens: 20 }, { model: 'x', calls: 1, tokens: 10 }],
  })
})
