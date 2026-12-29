import { describe, it, expect } from 'vitest'
import { buildHandoffSummary, closingReply, smallTalk } from './handoff'

describe('buildHandoffSummary', () => {
  it('notes the reply count and quotes the last customer message', () => {
    const summary = buildHandoffSummary({
      messages: [
        { role: 'user', content: 'Hi' },
        { role: 'assistant', content: 'Hello! How can I help?' },
        { role: 'user', content: 'I want a refund' },
      ],
      replyCount: 2,
    })
    expect(summary).toBe(
      '🤖 AI agent handed off after 2 replies. Last customer message: “I want a refund”',
    )
  })

  it('uses the singular "reply" for a count of one', () => {
    const summary = buildHandoffSummary({
      messages: [{ role: 'user', content: 'help' }],
      replyCount: 1,
    })
    expect(summary).toContain('after 1 reply.')
  })

  it('says "without replying" when the bot bailed on the first inbound', () => {
    const summary = buildHandoffSummary({
      messages: [{ role: 'user', content: 'agent please' }],
      replyCount: 0,
    })
    expect(summary).toContain('handed off without replying.')
    expect(summary).toContain('“agent please”')
  })

  it('picks the most recent customer turn, ignoring assistant turns', () => {
    const summary = buildHandoffSummary({
      messages: [
        { role: 'user', content: 'first' },
        { role: 'user', content: 'second' },
        { role: 'assistant', content: 'a reply' },
      ],
      replyCount: 1,
    })
    expect(summary).toContain('“second”')
  })

  it('collapses whitespace and truncates a long message', () => {
    const long = 'x'.repeat(300)
    const summary = buildHandoffSummary({
      messages: [{ role: 'user', content: long }],
      replyCount: 0,
    })
    expect(summary).toContain('…')
    // 160-char cap on the quote; the whole note stays well under 250.
    expect(summary.length).toBeLessThan(250)
  })

  it('degrades gracefully when there is no customer message', () => {
    const summary = buildHandoffSummary({
      messages: [{ role: 'assistant', content: 'greeting' }],
      replyCount: 0,
    })
    expect(summary).toBe('🤖 AI agent handed off without replying.')
  })
})

describe('smallTalk', () => {
  it('knows a plain hello', () => {
    for (const m of ['hey', 'Hey!', 'HI sir', 'hello there', 'Namaste 🙏', 'good morning', 'नमस्ते']) expect(smallTalk(m)).toBe('greeting')
  })
  it('knows plain thanks, ok and emoji', () => {
    for (const m of ['ok', 'Thank you!', 'thanks dai', '👍', 'ok ok', 'Okkkk', 'Huss', 'Huss hunxa miss', 'thik xa', 'Thik chha']) expect(smallTalk(m)).toBe('thanks')
  })
  it('leaves anything with a question or a request alone', () => {
    for (const m of ['hi fee kati ho', 'hey?', 'hello I want a refund', 'ok call me', 'k cha', '123', 'sir', '', null]) expect(smallTalk(m)).toBeNull()
  })
})

describe('closingReply', () => {
  const us = (content: string) => ({ role: 'assistant' as const, content })
  const them = (content: string) => ({ role: 'user' as const, content })

  it('closes once after ok or thanks', () => {
    expect(closingReply([us('Class 5 weeks ko ho.'), them('ok ok')])).toBe('Hus hajur 🙏')
    expect(closingReply([us('Class 5 weeks ko ho.'), them('ok'), them('thank you')])).toBe('Welcome hajur 😊')
  })
  it('then stays silent', () => {
    expect(closingReply([us('Hus hajur 🙏'), them('huss')])).toBe('')
    expect(closingReply([us('Hus hajur 🙏'), them('huss'), them('thanks')])).toBe('')
  })
  it('leaves real questions, unanswered ones and a yes to the model', () => {
    expect(closingReply([us('Hus hajur 🙏'), them('fee kati ho')])).toBeNull()
    expect(closingReply([us('Hi'), them('fee kati ho'), them('ok')])).toBeNull()
    expect(closingReply([us('Join garne ho?'), them('huncha')])).toBeNull()
    expect(closingReply([them('ok')])).toBeNull()
  })
})
