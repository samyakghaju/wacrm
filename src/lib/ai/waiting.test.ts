import { describe, expect, it } from 'vitest'
import { waitingMessage, type WaitingRow } from './waiting'

const NOW = Date.parse('2026-12-29T12:00:00Z')
const row = (sender_type: WaitingRow['sender_type'], content_text: string | null, more: Partial<WaitingRow> = {}): WaitingRow => ({
  sender_type,
  content_type: 'text',
  content_text,
  ai_generated: false,
  message_id: 'wamid.1',
  created_at: '2026-12-29T10:00:00Z',
  ...more,
})

describe('waitingMessage', () => {
  it('finds a question answered only by a welcome or a filler line', () => {
    const welcome = row('bot', 'Namaste! Hamro team le chittai reply garne cha.')
    const filler = row('bot', 'Hajur 🙏 Team ko sathi le yaha chittai reply garcha.', { ai_generated: true })
    expect(waitingMessage([row('customer', 'fee kati ho'), welcome, filler], false, NOW)?.content_text).toBe('fee kati ho')
  })
  it('leaves chats that a person or the AI answered', () => {
    expect(waitingMessage([row('customer', 'fee'), row('agent', '18,000')], true, NOW)).toBeNull()
    expect(waitingMessage([row('customer', 'fee'), row('bot', '18,000', { ai_generated: true })], false, NOW)).toBeNull()
  })
  it('takes back a chat the AI had only passed on', () => {
    expect(waitingMessage([row('customer', 'discount?'), row('bot', 'Team le help garcha', { ai_generated: true })], true, NOW)).not.toBeNull()
  })
  it('leaves old chats and people who only said ok', () => {
    expect(waitingMessage([row('customer', 'fee', { created_at: '2026-12-28T12:10:00Z' })], true, NOW)).toBeNull()
    expect(waitingMessage([row('customer', 'huss')], true, NOW)).toBeNull()
    expect(waitingMessage([], true, NOW)).toBeNull()
  })
  it('includes a voice note but not an unknown wordless message', () => {
    expect(waitingMessage([row('customer', null, { content_type: 'audio' })], true, NOW)).not.toBeNull()
    expect(waitingMessage([row('customer', null, { content_type: 'location' })], true, NOW)).toBeNull()
  })
})
