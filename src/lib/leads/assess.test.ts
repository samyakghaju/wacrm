import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  reply: '', config: { autoReplyEnabled: true, handoffAgentId: null } as Record<string, unknown> | null,
  contact: {} as Record<string, unknown>, messages: [] as { role: string; content: string }[],
  hasNote: false, writes: [] as [string, string, unknown][], generate: vi.fn(), push: vi.fn(), addTags: vi.fn(), removeTags: vi.fn(),
}))
vi.mock('@/lib/ai/config', () => ({ loadAiConfig: async () => h.config }))
vi.mock('@/lib/ai/context', () => ({ buildConversationContext: async () => h.messages }))
vi.mock('@/lib/ai/generate', () => ({ generateReply: h.generate }))
vi.mock('@/lib/ai/usage', () => ({ logAiUsage: vi.fn() }))
vi.mock('./tags', async (original) => ({ ...(await original<typeof import('./tags')>()), addLeadTags: h.addTags, removeLeadTags: h.removeTags }))
vi.mock('@/lib/push/send', () => ({ sendPush: h.push }))
vi.mock('@/lib/ai/admin-client', () => ({
  supabaseAdmin: () => ({
    rpc: async (name: string, args: unknown) => { h.writes.push(['rpc', name, args]); return { error: null } },
    from: (table: string) => {
      const q: Record<string, unknown> = { then: (ok: (r: unknown) => unknown) => ok({ data: h.hasNote ? [{ id: 1 }] : [], error: null }) }
      for (const m of ['select', 'eq', 'like']) q[m] = () => q
      q.maybeSingle = async () => ({ data: h.contact, error: null })
      for (const m of ['update', 'insert']) q[m] = (row: unknown) => { h.writes.push([m, table, row]); return q }
      return q
    },
  }),
}))
import { assessLead, assessmentPrompt, callTime, nextStatus, parseAssessment, type Assessment } from './assess'

// Saturday 26 December 2026, 14:00 in Nepal.
const now = new Date('2026-12-26T08:15:00Z')
const a = (p: Partial<Assessment> = {}): Assessment => ({ interest: 'interested', wantsCall: false, date: null, time: null, summary: 'Asked the online fee', tags: [], ...p })
const npt = (d: Date | null) => d && new Date(d.getTime() + 345 * 6e4).toISOString().slice(0, 16).replace('T', ' ')

describe('callTime', () => {
  it('uses the day and time they gave', () => {
    expect(npt(callTime(a({ date: '2026-12-28', time: '15:00' }), now))).toBe('2026-12-28 15:00')
    expect(npt(callTime(a({ date: '2026-12-28' }), now))).toBe('2026-12-28 11:00')
  })
  it('a time alone means the next time it comes round', () => {
    expect(npt(callTime(a({ time: '17:00' }), now))).toBe('2026-12-26 17:00')
    expect(npt(callTime(a({ time: '09:00' }), now))).toBe('2026-12-27 09:00')
  })
  it('"call me" means the next office day, never the same day', () => {
    expect(npt(callTime(a({ wantsCall: true }), now))).toBe('2026-12-28 11:00')
    expect(npt(callTime(a({ wantsCall: true }), new Date('2026-12-25T15:00:00Z')))).toBe('2026-12-28 11:00')
    expect(npt(callTime(a({ wantsCall: true }), new Date('2026-12-28T02:00:00Z')))).toBe('2026-12-29 11:00')
    expect(npt(callTime(a({ wantsCall: true, date: '2026-12-26', time: '15:00' }), now))).toBe('2026-12-28 15:00')
    expect(npt(callTime(a({ wantsCall: true, time: '20:00' }), now))).toBe('2026-12-28 11:00')
    expect(npt(callTime(a({ wantsCall: true, date: '2026-12-30', time: '15:00' }), now))).toBe('2026-12-30 15:00')
  })
  it('coming today without a time means soon', () => {
    expect(npt(callTime(a({ date: '2026-12-26' }), now))).toBe('2026-12-26 14:30')
  })
  it('ignores the past, the far future and nothing at all', () => {
    for (const p of [{ date: '2026-12-20' }, { date: '2029-01-01' }, { date: '2026-12-26', time: '09:00' }, {}]) expect(callTime(a(p), now)).toBeNull()
  })
})

it('changes status carefully', () => {
  expect(nextStatus('contacted', a(), null)).toBe('interested')
  expect(nextStatus('interested', a(), null)).toBeNull()
  expect(nextStatus('interested', a({ interest: 'unclear' }), null)).toBeNull()
  expect(nextStatus('contacted', a({ interest: 'refused' }), null)).toBe('lost')
  expect(nextStatus('contacted', a({ interest: 'not_now' }), null)).toBeNull()
  expect(nextStatus('contacted', a({ interest: 'not_now' }), now)).toBe('not_now')
  expect(nextStatus('bought', a({ interest: 'refused' }), null)).toBeNull()
})

it('reads the answer, and refuses nonsense', () => {
  expect(parseAssessment('```json\n{"interest":"interested","wants_call":true,"date":"2026-12-28","time":"15:00","summary":"Fee"}\n```'))
    .toEqual({ interest: 'interested', wantsCall: true, date: '2026-12-28', time: '15:00', summary: 'Fee', tags: [] })
  expect(parseAssessment('{"interest":"interested","tags":["needs_person","vip","take_payment",7]}')?.tags).toEqual(['take_payment', 'needs_person'])
  expect(parseAssessment('{"interest":"interested","tags":"take_payment"}')?.tags).toEqual([])
  expect(parseAssessment('{"interest":"interested","date":"tomorrow","time":"25:00"}')).toMatchObject({ date: null, time: null, wantsCall: false })
  for (const bad of ['', 'interested', '{"interest":"bought"}', '{oops}']) expect(parseAssessment(bad)).toBeNull()
})

it('tells the model what day it is in Nepal', () => {
  expect(assessmentPrompt(new Date('2026-12-26T20:00:00Z'))).toContain('Today is 2026-12-27')
})

describe('assessLead', () => {
  const run = () => assessLead({ accountId: 'a', conversationId: 'v', contactId: 'c', configOwnerUserId: 'u' }, now)
  const says = (v: object) => h.generate.mockResolvedValue({ text: JSON.stringify(v), usage: null })
  beforeEach(() => {
    h.config = { autoReplyEnabled: true, handoffAgentId: null }
    h.contact = { name: 'Sita', phone: '977', lead_status: 'contacted', follow_up_agreed_at: null }
    h.messages = [{ role: 'user', content: 'fee kati ho? bholi 3 baje call garnu' }]
    h.hasNote = false; h.writes = []; h.push.mockReset(); h.generate.mockReset(); h.addTags.mockReset(); h.removeTags.mockReset()
  })

  it('tags people, and takes the sales tags off somebody who refuses', async () => {
    says({ interest: 'interested', summary: '', tags: ['take_payment', 'highly_interested'] })
    await run()
    expect(h.addTags).toHaveBeenCalledWith(expect.anything(), { accountId: 'a', userId: 'u', contactId: 'c', tags: ['take_payment', 'highly_interested'] })
    expect(h.removeTags).not.toHaveBeenCalled()
    says({ interest: 'interested', wants_call: true, summary: '', tags: [] })
    await run()
    expect(h.addTags.mock.lastCall?.[1].tags).toEqual(['call'])
    says({ interest: 'refused', summary: '', tags: ['take_payment', 'needs_person'] })
    await run()
    expect(h.removeTags).toHaveBeenCalledWith(expect.anything(), { accountId: 'a', contactId: 'c', tags: ['take_payment', 'highly_interested'] })
    expect(h.addTags.mock.lastCall?.[1].tags).toEqual(['needs_person'])
  })

  it('marks, dates, notes and alerts', async () => {
    says({ interest: 'interested', wants_call: true, date: '2026-12-27', time: '15:00', summary: 'Wants the fee' })
    await run()
    expect(h.writes).toEqual([
      ['rpc', 'update_lead', { p_contact_id: 'c', p_status: 'interested' }],
      ['update', 'contacts', { follow_up_agreed_at: '2026-12-27T09:15:00.000Z', next_follow_up_at: '2026-12-27T09:15:00.000Z' }],
      ['update', 'contact_notes', { note_text: '🤖 Wants the fee' }],
      ['insert', 'contact_notes', { account_id: 'a', contact_id: 'c', user_id: 'u', note_text: '🤖 Wants the fee' }],
    ])
    expect(h.push.mock.calls[0][1]).toMatchObject({ title: '📞 Call Sita', url: '/inbox?c=v' })
    expect(h.push.mock.calls[0][1].body).toMatch(/27 Dec.*3:00.*Wants the fee/)
  })
  it('does not alert again when nothing changed', async () => {
    h.contact = { ...h.contact, lead_status: 'interested', follow_up_agreed_at: '2026-12-27T09:15:00+00:00' }
    h.hasNote = true
    says({ interest: 'interested', date: '2026-12-27', time: '15:00', summary: 'Still keen' })
    await run()
    expect(h.writes.map((w) => w[1])).toEqual(['contact_notes'])
    expect(h.push).not.toHaveBeenCalled()
  })
  it('keeps an agreed time when they only say "call me" again', async () => {
    h.contact = { ...h.contact, lead_status: 'interested', follow_up_agreed_at: '2026-12-27T09:15:00+00:00' }
    says({ interest: 'interested', wants_call: true, date: null, time: null, summary: '' })
    await run()
    expect(h.writes).toEqual([])
    expect(h.push).not.toHaveBeenCalled()
  })
  it('leaves an unclear chat, a student and a hello alone', async () => {
    says({ interest: 'unclear', summary: 'x' })
    await run()
    h.contact.lead_status = 'bought'; await run()
    h.contact.lead_status = 'contacted'; h.messages = [{ role: 'user', content: 'hey' }]; await run()
    h.config = { autoReplyEnabled: false }; h.messages = [{ role: 'user', content: 'fee?' }]; await run()
    expect(h.generate).toHaveBeenCalledTimes(1)
    expect(h.writes).toEqual([])
  })
  it('never breaks the chat', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    h.generate.mockRejectedValue(new Error('down'))
    await expect(run()).resolves.toBeUndefined()
  })
})
