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
const VOICE_REPLY_EN = "Sorry, I can't listen to voice messages 🙏 Could you type it?"
const FILE_REPLY_EN = "Sorry, I can't open this file 🙏 Could you type what it's about?"

const ENGLISH = /^(the|is|are|am|was|what|how|when|where|which|can|could|do|does|you|your|my|want|would|please|for|about|with|and|have|it|this|to|of)$/
const NEPALI = /^(cha|chha|xa|chaina|xaina|ho|haina|k|ko|ma|mah|lai|malai|garna|garne|garnu|kati|kasari|huncha|hunxa|hajur|mero|tapai|yo|kaha|kahile|ni|na|ra|le|bata|pani|kun|vanne|bhayo)$/

/** Whether the customer writes English, for the ready-made lines. Nepali unless it is clear. */
export function writesEnglish(messages: ChatMessage[]): boolean {
  const said = messages.filter((m) => m.role === 'user').slice(-5).map((m) => m.content).join(' ')
  if (/\p{Script=Devanagari}/u.test(said)) return false
  const words = said.toLowerCase().split(/[^a-z]+/)
  const english = words.filter((w) => ENGLISH.test(w)).length
  return english >= 2 && english > words.filter((w) => NEPALI.test(w)).length
}

export function wordlessReply(kind: 'voice' | 'file', messages: ChatMessage[]): string {
  const english = writesEnglish(messages)
  if (kind === 'voice') return english ? VOICE_REPLY_EN : VOICE_REPLY
  return english ? FILE_REPLY_EN : FILE_REPLY
}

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
const CLOSING_OK_EN = 'Okay 🙏'
const CLOSING_THANKS_EN = "You're welcome 😊"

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
  if ([CLOSING_OK, CLOSING_THANKS, CLOSING_OK_EN, CLOSING_THANKS_EN].includes(ours)) return ''
  const said = since.map((m) => m.content).join(' ')
  // "Huncha" to a question of ours is a yes, not a goodbye.
  if (ours.includes('?') && /\bhun(xa|cha|chha)\b/i.test(said)) return null
  const thanks = /\b(thank|thx|tq|ty|dhanya)/i.test(said)
  if (writesEnglish(messages)) return thanks ? CLOSING_THANKS_EN : CLOSING_OK_EN
  return thanks ? CLOSING_THANKS : CLOSING_OK
}
