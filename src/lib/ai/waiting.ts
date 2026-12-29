import { smallTalk } from './handoff'

export interface WaitingRow {
  sender_type: 'customer' | 'agent' | 'bot'
  content_type: string
  content_text: string | null
  ai_generated: boolean
  message_id: string | null
  created_at: string
}

/** WhatsApp only allows a normal reply for 24 hours; stop a little earlier. */
export const REPLY_WINDOW_MS = 23.5 * 60 * 60 * 1000

/** Lines the AI used to send when it had no answer. */
const FILLER = [
  'Thank you for your message! 🙏 Our team will help you with this soon.',
  'Hajur 🙏 Team ko sathi le yaha chittai reply garcha.',
]

/**
 * The customer message still waiting for a real answer, or null.
 * An automation's welcome or an old filler line is not an answer. `needsPerson` is
 * true when an earlier AI reply only passed the chat on. Rows are oldest first.
 */
export function waitingMessage(rows: WaitingRow[], needsPerson: boolean, now: number): WaitingRow | null {
  const last = rows.findLastIndex((r) => r.sender_type === 'customer')
  if (last < 0 || now - Date.parse(rows[last].created_at) > REPLY_WINDOW_MS) return null

  const after = rows.slice(last + 1)
  if (after.some((r) => r.sender_type === 'agent')) return null
  const answered = after.some((r) => r.ai_generated && !FILLER.includes(r.content_text ?? ''))
  if (answered && !needsPerson) return null

  // Someone who only said ok or thanks is not waiting.
  if (smallTalk(rows[last].content_text) === 'thanks') return null
  if (!rows[last].content_text?.trim() && !wordlessKind(rows[last].content_type)) return null
  return rows[last]
}

export function wordlessKind(type: string): 'voice' | 'file' | undefined {
  if (type === 'audio') return 'voice'
  return ['image', 'video', 'document'].includes(type) ? 'file' : undefined
}
