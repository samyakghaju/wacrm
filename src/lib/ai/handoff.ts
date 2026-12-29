import type { ChatMessage } from './types'
import { getT, type Translate } from '@/lib/i18n/translate'

/** Longest the quoted customer message runs before we ellipsize it —
 *  keeps the internal note to a glanceable one-liner. */
const MAX_QUOTE_LEN = 160

/**
 * Build the short internal note the auto-reply bot leaves on a
 * conversation when it hands off to a human. Deterministic — composed
 * from context we already have (no extra LLM call / token spend), so it
 * can't fail or add latency to the handoff.
 *
 * Reads as, e.g.:
 *   "🤖 AI agent handed off after 2 replies. Last customer message:
 *    “can I speak to a manager about my refund?”"
 *
 * `replyCount` is the bot's auto-reply tally for the thread (0 when it
 * bailed on the very first inbound without answering).
 */
export function buildHandoffSummary(args: {
  messages: ChatMessage[]
  replyCount: number
}, t: Translate = getT('Handoff')): string {
  const { messages, replyCount } = args

  const lastCustomer = [...messages]
    .reverse()
    .find((m) => m.role === 'user' && m.content.trim())

  const base = t('summary', { count: replyCount })

  if (!lastCustomer) return base

  const quote = truncate(lastCustomer.content.trim(), MAX_QUOTE_LEN)
  return base + t('lastMessage', { message: quote })
}

function truncate(text: string, max: number): string {
  const collapsed = text.replace(/\s+/g, ' ')
  if (collapsed.length <= max) return collapsed
  return `${collapsed.slice(0, max - 1).trimEnd()}…`
}

const HELLO = new Set(
  'hey heyy hi hii hiii hy hello helo hlo hllo hloo yo namaste namaskar namaskaram hola good morning afternoon evening day'.split(' '),
)
const THANKS = new Set('ok okk okay okey oky k thanks thank you thankyou thx tq ty dhanyabad dhanyabaad welcome hus huss hunxa huncha hunchha thik'.split(' '))
const FILLER = new Set('sir madam mam maam dai didi bro there everyone all hajur hjr ji guys team miss la'.split(' '))

/** Sent when the model tries to hand off somebody who only said hello. */
export const GREETING_REPLY = 'Namaste! 🙏 How can we help you today?'

/** Sent for a message with no words, which the model cannot see or hear. */
export const VOICE_REPLY = 'Voice message sunna mildaina hajur 🙏 Text ma lekhnu na.'
export const FILE_REPLY = 'Yo file herna mildaina hajur 🙏 K ko barema ho, text ma lekhnu na.'

/** Whether a message is nothing but a greeting, or nothing but thanks / ok / an emoji. */
export function smallTalk(message: string | null | undefined): 'greeting' | 'thanks' | null {
  const text = (message ?? '').trim()
  if (!text || text.includes('?')) return null
  const words = text
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
    .replace(/\bthik (cha|chha|xa)\b/g, 'thik')
    .replace(/([a-z])\1{2,}/g, '$1$1')
    .split(/\s+/)
    .filter(Boolean)
  if (!words.length) return /\p{Extended_Pictographic}/u.test(text) ? 'thanks' : null
  if (words.length > 5) return null
  if (text.startsWith('नमस्') && words.length <= 2) return 'greeting'
  if (!words.every((w) => HELLO.has(w) || THANKS.has(w) || FILLER.has(w))) return null
  if (words.some((w) => HELLO.has(w))) return 'greeting'
  return words.some((w) => THANKS.has(w)) ? 'thanks' : null
}

const CLOSING_OK = 'Hus hajur 🙏'
const CLOSING_THANKS = 'Welcome hajur 😊'

/**
 * What to say when the customer has only said ok / thanks since our last message:
 * one short closing line, then nothing ('') until they write something real.
 * Null means it is not the end of the chat and the model should answer.
 */
export function closingReply(messages: ChatMessage[]): string | null {
  const lastOurs = messages.findLastIndex((m) => m.role === 'assistant')
  const since = messages.slice(lastOurs + 1)
  if (lastOurs < 0 || !since.length || !since.every((m) => smallTalk(m.content) === 'thanks')) return null
  const ours = messages[lastOurs].content
  if (ours === CLOSING_OK || ours === CLOSING_THANKS) return ''
  const said = since.map((m) => m.content).join(' ')
  // "Huncha" to a question of ours is a yes, not a goodbye.
  if (ours.includes('?') && /\bhun(xa|cha|chha)\b/i.test(said)) return null
  return /\b(thank|thx|tq|ty|dhanya)/i.test(said) ? CLOSING_THANKS : CLOSING_OK
}
