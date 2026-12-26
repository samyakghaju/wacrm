import { expect, it } from 'vitest'
import { GEMINI_BASE_URL, isGemini, outputOptions } from './gemini'
import { providerHttpError } from './providers/shared'
import { normalizeOpenAiCompatibleBaseUrl } from './providers/openai-compatible'

it('recognises Gemini by its address only', () => {
  expect(isGemini(GEMINI_BASE_URL)).toBe(true)
  expect(isGemini(`${GEMINI_BASE_URL}/`)).toBe(true)
  for (const url of ['https://api.groq.com/openai/v1', 'https://x.test/generativelanguage.googleapis.com', '', null]) {
    expect(isGemini(url)).toBe(false)
  }
})

it('calls the chat address Google documents', () => {
  expect(normalizeOpenAiCompatibleBaseUrl(GEMINI_BASE_URL)).toBe(
    'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
  )
})

it('gives Gemini room to think, and sends other providers nothing new', () => {
  expect(outputOptions(GEMINI_BASE_URL, 1024)).toEqual({ max_tokens: 4096, reasoning_effort: 'low' })
  expect(outputOptions('https://api.groq.com/openai/v1', 1024)).toEqual({ max_tokens: 1024 })
})

it("shows Google's own explanation when a key is refused", async () => {
  const body = [{ error: { code: 400, message: 'Please pass a valid API key' } }]
  const error = await providerHttpError('Google Gemini', Response.json(body, { status: 400 }))
  expect(error.message).toContain('Please pass a valid API key')
})
