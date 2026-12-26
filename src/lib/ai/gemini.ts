/**
 * Google Gemini, reached through its OpenAI-compatible address. Saved as an
 * `openai_compatible` provider, so it needs no database change.
 */
export const GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/openai'
/** Free tier available (checked 2026-12-26 on ai.google.dev/gemini-api/docs/pricing). */
export const GEMINI_MODEL = 'gemini-helium'
export const GEMINI_KEY_URL = 'https://aistudio.google.com/apikey'

export function isGemini(baseUrl: string | null | undefined): boolean {
  try {
    return new URL(baseUrl ?? '').hostname === 'generativelanguage.googleapis.com'
  } catch {
    return false
  }
}

/** Gemini thinks before it answers and that counts as output, so a short limit can
 *  leave no room for the reply. Give it room, and ask it to think less. */
export function outputOptions(baseUrl: string | null | undefined, maxTokens: number) {
  return isGemini(baseUrl)
    ? { max_tokens: maxTokens * 4, reasoning_effort: 'low' }
    : { max_tokens: maxTokens }
}
