/**
 * Google Gemini, reached through its OpenAI-compatible address. Saved as an
 * `openai_compatible` provider, so it needs no database change.
 */
export const GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/openai'
/** Quick, with a free tier (checked 2026-12-26 on ai.google.dev/gemini-api/docs/pricing). */
export const GEMINI_MODEL = 'gemini-3.5-flash-lite'
/** Sorts leads, so that work does not use up the daily allowance of the model that replies. */
export const GEMINI_SORTING_MODEL = 'gemini-3.1-flash-lite'
/** Free calls a day for each model (checked 2026-12-30 on aistudio.google.com/rate-limit). */
export const GEMINI_FREE_CALLS: Record<string, number> = {
  [GEMINI_MODEL]: 500,
  [GEMINI_SORTING_MODEL]: 500,
  'gemini-3-flash-preview': 20,
  'gemini-3.6-flash': 20,
}
/** The free calls start again at midnight here. */
export const GEMINI_TIME_ZONE = 'America/Los_Angeles'
/** Tried in order when the chosen model is slow, busy or used up. */
const BACKUPS = Object.keys(GEMINI_FREE_CALLS)
/** How long one model gets before the next is tried. Three of these must fit in the
 *  60 seconds the WhatsApp webhook has. */
const GEMINI_TIMEOUT_MS = 12_000
export const GEMINI_KEY_URL = 'https://aistudio.google.com/apikey'

export function isGemini(baseUrl: string | null | undefined): boolean {
  try {
    return new URL(baseUrl ?? '').hostname === 'generativelanguage.googleapis.com'
  } catch {
    return false
  }
}

/** The models to try, and how long each gets. Other providers have only the chosen one. */
export function modelPlan(baseUrl: string | null | undefined, model: string, timeoutMs: number) {
  return isGemini(baseUrl)
    ? { models: [...new Set([model, ...BACKUPS])], timeoutMs: Math.min(timeoutMs, GEMINI_TIMEOUT_MS) }
    : { models: [model], timeoutMs }
}

/** Gemini thinks before it answers and that counts as output, so a short limit can
 *  leave no room for the reply. Give it room, and ask it to think less. */
export function outputOptions(baseUrl: string | null | undefined, maxTokens: number) {
  return isGemini(baseUrl)
    ? { max_tokens: maxTokens * 4, reasoning_effort: 'low' }
    : { max_tokens: maxTokens }
}
