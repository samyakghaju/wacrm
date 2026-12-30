import { afterEach, beforeEach, expect, it, vi } from 'vitest'

vi.mock('@/lib/webhooks/ssrf', () => ({ isDeliverableUrl: async () => true }))

import { GEMINI_BASE_URL } from '../gemini'
import { generateOpenAiCompatible } from './openai-compatible'

const good = () => Response.json({ choices: [{ message: { content: 'Namaste' } }] })
const busy = () => Response.json([{ error: { message: 'overloaded' } }], { status: 503 })
const slow = () => { throw new DOMException('too slow', 'TimeoutError') }

let call: ReturnType<typeof vi.fn>
beforeEach(() => {
  call = vi.fn()
  vi.stubGlobal('fetch', call)
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

const ask = (model: string, baseUrl = GEMINI_BASE_URL) =>
  generateOpenAiCompatible({
    apiKey: 'k', model, baseUrl, systemPrompt: 's', messages: [{ role: 'user', content: 'Hi' }], timeoutMs: 30_000,
  })
const tried = () => call.mock.calls.map((c) => JSON.parse(c[1].body).model)

it('uses only the chosen model when it answers', async () => {
  call.mockImplementation(async () => good())
  expect((await ask('gemini-3.5-flash-lite')).text).toBe('Namaste')
  expect(tried()).toEqual(['gemini-3.5-flash-lite'])
})

it('moves to the backup when the chosen model is slow, busy or over its limit', async () => {
  for (const trouble of [slow, busy, () => new Response('', { status: 429 })]) {
    call.mockReset().mockImplementationOnce(async () => trouble()).mockImplementation(async () => good())
    expect((await ask('gemini-3.5-flash-lite')).text).toBe('Namaste')
    expect(tried()).toEqual(['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'])
  }
})

it('goes past every used-up model', async () => {
  call.mockImplementation(async () => new Response('', { status: 429 }))
  await expect(ask('gemini-3.5-flash-lite')).rejects.toMatchObject({ code: 'rate_limited' })
  expect(tried()).toEqual(['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3-flash-preview', 'gemini-3.6-flash'])
})

it('waits for at most three slow or busy models, then reports the first problem', async () => {
  call.mockImplementationOnce(async () => slow()).mockImplementation(async () => busy())
  await expect(ask('gemini-helium')).rejects.toMatchObject({ code: 'timeout' })
  expect(tried()).toEqual(['gemini-helium', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'])
})

it('does not hide a refused key or a wrong model name', async () => {
  for (const status of [400, 401, 404]) {
    call.mockReset().mockImplementation(async () => new Response('', { status }))
    await expect(ask('gemini-3.5-flash-lite')).rejects.toBeTruthy()
    expect(tried()).toHaveLength(1)
  }
})

it('leaves other providers as they were', async () => {
  call.mockImplementation(async () => busy())
  await expect(ask('llama', 'https://api.groq.com/openai/v1')).rejects.toBeTruthy()
  expect(tried()).toEqual(['llama'])
})
