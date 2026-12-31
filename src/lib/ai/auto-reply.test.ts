import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { AiError, type AiConfig } from './types'

// Shared, hoisted mock state so the module mocks can close over it.
const h = vi.hoisted(() => ({
  loadAiConfig: vi.fn(),
  buildConversationContext: vi.fn(),
  retrieveKnowledge: vi.fn(),
  generateReply: vi.fn(),
  engineSendText: vi.fn(),
  engineSendMedia: vi.fn(),
  loadAccountMetaCredentials: vi.fn(),
  sendTypingIndicator: vi.fn(),
  sendPush: vi.fn(),
  tagWaitingForDate: vi.fn(),
  isOfficeHours: vi.fn(() => false),
  state: {
    conv: null as Record<string, unknown> | null,
    autoResponders: [] as { id: string }[],
    claim: true as boolean,
    updatePayload: null as Record<string, unknown> | null,
    updates: [] as { payload: Record<string, unknown>; isNull: string[] }[],
    rpcCalls: [] as { name: string; args: unknown }[],
    latestInbound: [] as { message_id: string }[],
  },
}))

vi.mock('./office-hours', async (original) => ({ ...(await original<typeof import('./office-hours')>()), isOfficeHours: h.isOfficeHours }))
vi.mock('./config', () => ({ loadAiConfig: h.loadAiConfig }))
vi.mock('./context', () => ({ buildConversationContext: h.buildConversationContext }))
vi.mock('./knowledge', () => ({ retrieveKnowledge: h.retrieveKnowledge }))
vi.mock('./generate', () => ({ generateReply: h.generateReply }))
vi.mock('@/lib/flows/meta-send', () => ({
  engineSendText: h.engineSendText,
  engineSendMedia: h.engineSendMedia,
  loadAccountMetaCredentials: h.loadAccountMetaCredentials,
}))
vi.mock('@/lib/whatsapp/meta-api', () => ({
  sendTypingIndicator: h.sendTypingIndicator,
}))
vi.mock('@/lib/contacts/batch-date', () => ({ tagWaitingForDate: h.tagWaitingForDate }))
vi.mock('@/lib/push/send', () => ({ sendPush: h.sendPush }))
vi.mock('./admin-client', () => ({
  supabaseAdmin: () => ({
    from: (table: string) => {
      if (table === 'automations') {
        // .select().eq().eq().in().limit() → active auto-responders
        const chain = {
          select: () => chain,
          eq: () => chain,
          in: () => chain,
          limit: () =>
            Promise.resolve({ data: h.state.autoResponders, error: null }),
        }
        return chain
      }
      if (table === 'messages') {
        const chain = {
          select: () => chain,
          eq: () => chain,
          order: () => chain,
          limit: () =>
            Promise.resolve({ data: h.state.latestInbound, error: null }),
        }
        return chain
      }
      // conversations
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: () =>
              Promise.resolve({ data: h.state.conv, error: null }),
          }),
        }),
        update: (payload: Record<string, unknown>) => {
          h.state.updatePayload = { ...h.state.updatePayload, ...payload }
          const record = { payload, isNull: [] as string[] }
          h.state.updates.push(record)
          const result = Promise.resolve({ error: null })
          const filter = Object.assign(result, {
            is: (column: string) => {
              record.isNull.push(column)
              return result
            },
            not: () => result,
          })
          return { eq: () => filter }
        },
      }
    },
    rpc: (name: string, args: unknown) => {
      h.state.rpcCalls.push({ name, args })
      return Promise.resolve({ data: h.state.claim, error: null })
    },
  }),
}))

import { dispatchInboundToAiReply } from './auto-reply'

const ARGS = {
  accountId: 'acct-1',
  conversationId: 'conv-1',
  contactId: 'contact-1',
  configOwnerUserId: 'user-1',
  inboundMessageId: 'wamid.inbound-1',
}

function aiConfig(overrides: Partial<AiConfig> = {}): AiConfig {
  return {
    provider: 'openai',
    model: 'gpt-test',
    baseUrl: null,
    apiKey: 'sk-test',
    systemPrompt: null,
    isActive: true,
    autoReplyEnabled: true,
    autoReplyMaxPerConversation: 3,
    handoffAgentId: null,
    embeddingsApiKey: null,
    ...overrides,
  }
}

beforeEach(() => {
  h.state.conv = {
    assigned_agent_id: null,
    ai_autoreply_disabled: false,
    ai_reply_count: 0,
  }
  h.state.autoResponders = []
  h.state.claim = true
  h.state.updatePayload = null
  h.state.updates = []
  h.state.rpcCalls = []
  h.state.latestInbound = [{ message_id: 'wamid.inbound-1' }]
  h.loadAiConfig.mockResolvedValue(aiConfig())
  h.buildConversationContext.mockResolvedValue([{ role: 'user', content: 'hi' }])
  h.retrieveKnowledge.mockResolvedValue([])
  h.generateReply.mockResolvedValue({ text: 'Hello!', handoff: false })
  h.engineSendText.mockResolvedValue({ whatsapp_message_id: 'm1' })
  h.loadAccountMetaCredentials.mockResolvedValue({
    phoneNumberId: 'pn-1',
    accessToken: 'tok',
  })
  h.sendTypingIndicator.mockResolvedValue(undefined)
})

describe('dispatchInboundToAiReply — eligibility gates', () => {
  it('claims a slot and sends on the happy path', async () => {
    await dispatchInboundToAiReply(ARGS)
    expect(h.state.rpcCalls).toEqual([
      {
        name: 'claim_ai_reply_slot',
        args: { conversation_id: 'conv-1', max_replies: 3 },
      },
    ])
    expect(h.engineSendText).toHaveBeenCalledWith(
      expect.objectContaining({ conversationId: 'conv-1', text: 'Hello!' }),
    )
  })

  it('grounds the reply in retrieved knowledge', async () => {
    h.retrieveKnowledge.mockResolvedValue(['Returns accepted within 30 days.'])
    await dispatchInboundToAiReply(ARGS)
    expect(h.retrieveKnowledge).toHaveBeenCalled()
    const systemPrompt = h.generateReply.mock.calls[0][0].systemPrompt as string
    expect(systemPrompt).toContain('Returns accepted within 30 days.')
  })

  it('stands down when an active message-level automation exists', async () => {
    h.state.autoResponders = [{ id: 'auto-1' }]
    await dispatchInboundToAiReply(ARGS)
    expect(h.generateReply).not.toHaveBeenCalled()
    expect(h.engineSendText).not.toHaveBeenCalled()
    expect(h.sendTypingIndicator).not.toHaveBeenCalled()
  })

  it('does not send when the atomic slot claim loses the race', async () => {
    h.state.claim = false
    await dispatchInboundToAiReply(ARGS)
    // It still attempts the claim, but the send is skipped.
    expect(h.state.rpcCalls).toHaveLength(1)
    expect(h.engineSendText).not.toHaveBeenCalled()
  })

  it('skips when the slot claim is refused after a human takeover', async () => {
    h.state.claim = false
    await dispatchInboundToAiReply(ARGS)
    expect(h.generateReply).toHaveBeenCalledTimes(1)
    expect(h.state.rpcCalls).toHaveLength(1)
    expect(h.engineSendText).not.toHaveBeenCalled()
  })

  it('leaves the reply to the newer run when another inbound arrived', async () => {
    h.state.latestInbound = [{ message_id: 'wamid.inbound-2' }]
    await dispatchInboundToAiReply(ARGS)
    expect(h.state.rpcCalls).toHaveLength(0)
    expect(h.engineSendText).not.toHaveBeenCalled()
  })

  it('replies when the triggering inbound is still the latest', async () => {
    h.state.latestInbound = [{ message_id: 'wamid.inbound-1' }]
    await dispatchInboundToAiReply(ARGS)
    expect(h.engineSendText).toHaveBeenCalledTimes(1)
  })

  it('stays quiet in office hours, unless someone asks for the answer', async () => {
    h.engineSendText.mockClear()
    h.isOfficeHours.mockReturnValue(true)
    try {
      await dispatchInboundToAiReply(ARGS)
      expect(h.engineSendText).not.toHaveBeenCalled()
      await dispatchInboundToAiReply({ ...ARGS, late: true })
      expect(h.engineSendText).toHaveBeenCalledOnce()
    } finally {
      h.isOfficeHours.mockReturnValue(false)
    }
  })

  it('skips when AI is off / not configured', async () => {
    h.loadAiConfig.mockResolvedValue(null)
    await dispatchInboundToAiReply(ARGS)
    expect(h.generateReply).not.toHaveBeenCalled()
    expect(h.engineSendText).not.toHaveBeenCalled()
  })

  it('skips when auto-reply is disabled for the account', async () => {
    h.loadAiConfig.mockResolvedValue(aiConfig({ autoReplyEnabled: false }))
    await dispatchInboundToAiReply(ARGS)
    expect(h.engineSendText).not.toHaveBeenCalled()
  })

  it('skips when a human agent is assigned', async () => {
    h.state.conv = {
      assigned_agent_id: 'agent-9',
      ai_autoreply_disabled: false,
      ai_reply_count: 0,
    }
    await dispatchInboundToAiReply(ARGS)
    expect(h.engineSendText).not.toHaveBeenCalled()
    expect(h.sendTypingIndicator).not.toHaveBeenCalled()
  })

  it('skips when auto-reply was disabled on this conversation', async () => {
    h.state.conv = {
      assigned_agent_id: null,
      ai_autoreply_disabled: true,
      ai_reply_count: 0,
    }
    await dispatchInboundToAiReply(ARGS)
    expect(h.engineSendText).not.toHaveBeenCalled()
  })

  it('skips when the per-conversation cap is reached', async () => {
    h.state.conv = {
      assigned_agent_id: null,
      ai_autoreply_disabled: false,
      ai_reply_count: 3,
    }
    await dispatchInboundToAiReply(ARGS)
    expect(h.engineSendText).not.toHaveBeenCalled()
  })

  it('skips when there is nothing to reply to', async () => {
    h.buildConversationContext.mockResolvedValue([])
    await dispatchInboundToAiReply(ARGS)
    expect(h.generateReply).not.toHaveBeenCalled()
    expect(h.engineSendText).not.toHaveBeenCalled()
    expect(h.sendTypingIndicator).not.toHaveBeenCalled()
  })
})

describe('dispatchInboundToAiReply — typing indicator (#527)', () => {
  it('shows "typing…" on the inbound wamid before calling the LLM', async () => {
    await dispatchInboundToAiReply(ARGS)
    expect(h.loadAccountMetaCredentials).toHaveBeenCalledWith(
      expect.anything(),
      'acct-1',
    )
    expect(h.sendTypingIndicator).toHaveBeenCalledTimes(1)
    expect(h.sendTypingIndicator).toHaveBeenCalledWith({
      phoneNumberId: 'pn-1',
      accessToken: 'tok',
      messageId: 'wamid.inbound-1',
    })
    // Ordering: the indicator goes out while the customer waits on the
    // model, not after the reply is already generated.
    const typingOrder = h.sendTypingIndicator.mock.invocationCallOrder[0]
    const llmOrder = h.generateReply.mock.invocationCallOrder[0]
    expect(typingOrder).toBeLessThan(llmOrder)
    expect(h.engineSendText).toHaveBeenCalledTimes(1)
  })

  it('still sends the reply when the indicator request fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    h.sendTypingIndicator.mockRejectedValue(new Error('Meta API error: 400'))
    await dispatchInboundToAiReply(ARGS)
    expect(h.generateReply).toHaveBeenCalledTimes(1)
    expect(h.engineSendText).toHaveBeenCalledWith(
      expect.objectContaining({ conversationId: 'conv-1', text: 'Hello!' }),
    )
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('typing indicator failed'),
      expect.any(Error),
    )
    warn.mockRestore()
  })

  it('still sends the reply when the WhatsApp credentials cannot be loaded', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    h.loadAccountMetaCredentials.mockRejectedValue(
      new Error('WhatsApp not configured for this account'),
    )
    await dispatchInboundToAiReply(ARGS)
    expect(h.sendTypingIndicator).not.toHaveBeenCalled()
    expect(h.engineSendText).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })

  it('skips the indicator when no inbound wamid is supplied', async () => {
    const { inboundMessageId: _omit, ...legacyArgs } = ARGS
    void _omit
    await dispatchInboundToAiReply(legacyArgs)
    expect(h.sendTypingIndicator).not.toHaveBeenCalled()
    expect(h.loadAccountMetaCredentials).not.toHaveBeenCalled()
    expect(h.engineSendText).toHaveBeenCalledTimes(1)
  })

  it('does not fire when a gate short-circuits before the LLM', async () => {
    h.loadAiConfig.mockResolvedValue(aiConfig({ autoReplyEnabled: false }))
    await dispatchInboundToAiReply(ARGS)
    expect(h.sendTypingIndicator).not.toHaveBeenCalled()
    expect(h.loadAccountMetaCredentials).not.toHaveBeenCalled()
  })
})

describe('dispatchInboundToAiReply — the AI provider is down', () => {
  const busy = new AiError('busy', { code: 'overloaded', status: 503 })
  const customerSays = (content: string) => h.buildConversationContext.mockResolvedValue([{ role: 'user', content }])
  const sentText = () => h.engineSendText.mock.calls.map((c) => c[0].text)
  const run = async () => {
    const done = dispatchInboundToAiReply(ARGS)
    await vi.advanceTimersByTimeAsync(16_000)
    await done
  }
  beforeEach(() => {
    vi.useFakeTimers()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    h.engineSendText.mockClear()
    h.sendPush.mockClear()
    h.generateReply.mockReset()
    h.generateReply.mockRejectedValue(busy)
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.mocked(console.error).mockRestore()
  })

  it('still answers a hello, at once and without an alert', async () => {
    customerSays('hi')
    await run()
    expect(sentText()).toHaveLength(1)
    expect(h.generateReply).toHaveBeenCalledTimes(1)
    expect(h.sendPush).not.toHaveBeenCalled()
  })

  it('tries a question again a little later', async () => {
    customerSays('fee kati ho?')
    h.generateReply.mockRejectedValueOnce(busy).mockResolvedValueOnce({ text: 'NPR 18,000.', handoff: false, usage: null })
    await run()
    expect(sentText()).toEqual(['NPR 18,000.'])
    expect(h.sendPush).not.toHaveBeenCalled()
  })

  it('tries three times, then alerts the staff without a filler message', async () => {
    customerSays('fee kati ho?')
    await run()
    expect(h.generateReply).toHaveBeenCalledTimes(3)
    expect(sentText()).toEqual([])
    expect(h.sendPush).toHaveBeenCalledTimes(1)
  })

  it('does not retry a refused key, but alerts the staff', async () => {
    customerSays('fee kati ho?')
    h.generateReply.mockRejectedValue(new AiError('bad key', { code: 'invalid_key', status: 401 }))
    await run()
    expect(h.generateReply).toHaveBeenCalledTimes(1)
    expect(sentText()).toEqual([])
    expect(h.sendPush).toHaveBeenCalledTimes(1)
  })
})

describe('dispatchInboundToAiReply — a person is needed', () => {
  const wantsDiscount = (...before: { role: string; content: string }[]) =>
    h.buildConversationContext.mockResolvedValue([...before, { role: 'user', content: 'malai discount chahiyo' }])
  beforeEach(() => {
    h.engineSendText.mockClear()
    h.sendPush.mockClear()
    wantsDiscount()
  })
  const sentText = () => h.engineSendText.mock.calls.map((c) => c[0].text)

  it('answers the customer, alerts everyone and stays awake', async () => {
    h.generateReply.mockResolvedValue({ text: 'Offer price nai ho. Hamro team le help garnu huncha.', handoff: true })
    await dispatchInboundToAiReply(ARGS)
    expect(sentText()).toEqual(['Offer price nai ho.'])
    expect(h.sendPush).toHaveBeenCalledWith(
      'acct-1',
      expect.objectContaining({ body: 'malai discount chahiyo', url: '/inbox?c=conv-1' }),
      undefined,
    )
    // Back under "Reply now", and neither paused nor assigned: both would silence the bot.
    expect(h.state.updatePayload).toEqual({ unread_count: 0, last_reply_at: null, awaiting_reply_since: expect.any(String) })
  })

  it('sends no filler message when the model gives no words', async () => {
    h.generateReply.mockResolvedValue({ text: '', handoff: true })
    await dispatchInboundToAiReply(ARGS)
    expect(sentText()).toEqual([])
    expect(h.sendPush).toHaveBeenCalledTimes(1)
  })

  it('alerts only the person chosen in settings', async () => {
    h.loadAiConfig.mockResolvedValue(aiConfig({ handoffAgentId: 'agent-7' }))
    h.generateReply.mockResolvedValue({ text: '', handoff: true })
    await dispatchInboundToAiReply(ARGS)
    expect(h.sendPush.mock.calls[0][2]).toEqual(['agent-7'])
  })

  it('answers normally on the next question', async () => {
    h.generateReply.mockResolvedValue({ text: 'NPR 18,000.', handoff: false })
    await dispatchInboundToAiReply(ARGS)
    expect(sentText()).toEqual(['NPR 18,000.'])
    expect(h.sendPush).not.toHaveBeenCalled()
  })
})

describe('dispatchInboundToAiReply — hello is never handed over', () => {
  const says = (content: string) =>
    h.buildConversationContext.mockResolvedValue([
      { role: 'user', content: 'I want a refund' },
      { role: 'assistant', content: 'A person will help you.' },
      { role: 'user', content },
    ])

  it('greets back instead of pausing', async () => {
    says('hey')
    h.engineSendText.mockClear()
    h.generateReply.mockResolvedValue({ text: '', handoff: true })
    await dispatchInboundToAiReply(ARGS)
    expect(h.engineSendText).toHaveBeenCalledWith(expect.objectContaining({ text: expect.stringContaining('Namaste') }))
    expect(h.state.updatePayload).toEqual({ unread_count: 0 })
  })

  it('closes the chat, and stays awake, after a thank-you', async () => {
    says('ok thanks')
    h.engineSendText.mockClear()
    h.generateReply.mockResolvedValue({ text: '', handoff: true })
    await dispatchInboundToAiReply(ARGS)
    expect(h.engineSendText).toHaveBeenCalledWith(expect.objectContaining({ text: 'Welcome hajur 😊' }))
    expect(h.state.updatePayload).toEqual({ unread_count: 0 })
  })
})

describe('dispatchInboundToAiReply — the customer only says ok', () => {
  it('closes once without asking the model', async () => {
    h.buildConversationContext.mockResolvedValue([
      { role: 'assistant', content: 'Class 5 weeks ko ho.' },
      { role: 'user', content: 'ok ok' },
    ])
    await dispatchInboundToAiReply(ARGS)
    expect(h.generateReply).not.toHaveBeenCalled()
    expect(h.engineSendText).toHaveBeenCalledWith(expect.objectContaining({ text: 'Hus hajur 🙏' }))
  })
  it('says nothing to the next ok', async () => {
    h.buildConversationContext.mockResolvedValue([
      { role: 'assistant', content: 'Hus hajur 🙏' },
      { role: 'user', content: 'huss' },
    ])
    await dispatchInboundToAiReply(ARGS)
    expect(h.generateReply).not.toHaveBeenCalled()
    expect(h.engineSendText).not.toHaveBeenCalled()
  })
})

describe('dispatchInboundToAiReply — a message without words', () => {
  beforeEach(() => {
    h.engineSendText.mockClear()
    h.generateReply.mockClear()
    h.sendPush.mockClear()
    h.buildConversationContext.mockResolvedValue([])
  })
  const sentText = () => h.engineSendText.mock.calls.map((c) => c[0].text)

  it('asks for text after a voice note, even as the first message', async () => {
    await dispatchInboundToAiReply({ ...ARGS, wordless: 'voice' })
    expect(sentText()).toEqual([expect.stringContaining('Voice message')])
    expect(h.generateReply).not.toHaveBeenCalled()
    expect(h.sendPush).not.toHaveBeenCalled()
  })
  it('asks once about several photos, and alerts the staff', async () => {
    await dispatchInboundToAiReply({ ...ARGS, wordless: 'file' })
    h.buildConversationContext.mockResolvedValue([{ role: 'assistant', content: sentText()[0] }])
    await dispatchInboundToAiReply({ ...ARGS, wordless: 'file' })
    expect(sentText()).toHaveLength(1)
    expect(h.sendPush).toHaveBeenCalledTimes(2)
  })
})

describe('dispatchInboundToAiReply — the reply limit', () => {
  it('keeps answering a long chat on the highest setting', async () => {
    h.loadAiConfig.mockResolvedValue(aiConfig({ autoReplyMaxPerConversation: 20 }))
    h.state.conv = { assigned_agent_id: null, ai_autoreply_disabled: false, ai_reply_count: 50 }
    h.buildConversationContext.mockResolvedValue([{ role: 'user', content: 'fee kati ho' }])
    h.generateReply.mockResolvedValue({ text: 'NPR 18,000.', handoff: false })
    h.engineSendText.mockClear()
    await dispatchInboundToAiReply(ARGS)
    expect(h.engineSendText).toHaveBeenCalledTimes(1)
  })
})

describe('dispatchInboundToAiReply — answering late', () => {
  it('ignores what we sent after the question', async () => {
    h.buildConversationContext.mockResolvedValue([
      { role: 'user', content: 'fee kati ho' },
      { role: 'assistant', content: 'Namaste! Hamro team le chittai reply garne cha.' },
    ])
    h.generateReply.mockClear()
    h.generateReply.mockResolvedValue({ text: 'Online ki physical?', handoff: false })
    await dispatchInboundToAiReply({ ...ARGS, late: true })
    expect(h.generateReply.mock.calls[0][0].messages).toEqual([{ role: 'user', content: 'fee kati ho' }])
  })
})

describe('dispatchInboundToAiReply — the unread number', () => {
  beforeEach(() => h.buildConversationContext.mockResolvedValue([{ role: 'user', content: 'fee kati ho' }]))

  it('is cleared once the AI has answered', async () => {
    h.generateReply.mockResolvedValue({ text: 'NPR 18,000.', handoff: false })
    await dispatchInboundToAiReply(ARGS)
    expect(h.state.updatePayload).toEqual({ unread_count: 0 })
  })
  it('stays when nothing was sent', async () => {
    h.state.claim = false
    h.generateReply.mockResolvedValue({ text: 'NPR 18,000.', handoff: false })
    await dispatchInboundToAiReply(ARGS)
    expect(h.state.updatePayload).toBeNull()
  })
})

describe('dispatchInboundToAiReply — payment QR', () => {
  beforeEach(() => {
    h.engineSendMedia.mockReset()
    h.engineSendText.mockClear()
    h.sendPush.mockClear()
    h.buildConversationContext.mockResolvedValue([{ role: 'user', content: 'QR pathaunu na' }])
  })

  it('sends the QR after the message, only when asked to', async () => {
    h.generateReply.mockResolvedValue({ text: 'Yo QR bata pay garnu hola', handoff: false, sendsQr: true })
    await dispatchInboundToAiReply(ARGS)
    expect(h.engineSendMedia).toHaveBeenCalledTimes(1)
    expect(h.engineSendMedia.mock.calls[0][0]).toMatchObject({ kind: 'image', link: expect.stringMatching(/^https:.*payment-qr\.png$/) })
    expect(h.engineSendText.mock.invocationCallOrder[0]).toBeLessThan(h.engineSendMedia.mock.invocationCallOrder[0])
    expect(h.sendPush).not.toHaveBeenCalled()
    h.generateReply.mockResolvedValue({ text: 'Fee 18,000 ho', handoff: false })
    await dispatchInboundToAiReply(ARGS)
    expect(h.engineSendMedia).toHaveBeenCalledTimes(1)
  })
  it('alerts the staff when the QR could not be sent', async () => {
    h.engineSendMedia.mockRejectedValue(new Error('down'))
    h.generateReply.mockResolvedValue({ text: 'Yo QR bata pay garnu hola', handoff: false, sendsQr: true })
    await dispatchInboundToAiReply(ARGS)
    expect(h.sendPush).toHaveBeenCalledTimes(1)
  })
})

describe('dispatchInboundToAiReply — waiting for the batch date', () => {
  beforeEach(() => {
    h.tagWaitingForDate.mockReset()
    h.engineSendText.mockClear()
    h.buildConversationContext.mockResolvedValue([{ role: 'user', content: 'date fix bhayepachi vannu hola' }])
  })

  it('saves the person and still answers, even when saving fails', async () => {
    h.tagWaitingForDate.mockRejectedValue(new Error('down'))
    h.generateReply.mockResolvedValue({ text: 'Hus hajur', handoff: false, waitsForDate: true })
    await dispatchInboundToAiReply(ARGS)
    expect(h.tagWaitingForDate.mock.calls[0][1]).toEqual({ accountId: 'acct-1', userId: 'user-1', contactIds: ['contact-1'] })
    expect(h.engineSendText).toHaveBeenCalledTimes(1)
  })
  it('saves nobody else', async () => {
    h.generateReply.mockResolvedValue({ text: 'Chittai start hudai cha.', handoff: false })
    await dispatchInboundToAiReply(ARGS)
    expect(h.tagWaitingForDate).not.toHaveBeenCalled()
  })
})

it('sends a longer answer as separate messages, in order, using one reply', async () => {
  vi.clearAllMocks()
  h.isOfficeHours.mockReturnValue(false)
  h.state.rpcCalls = []
  h.state.claim = true
  h.state.autoResponders = []
  h.state.latestInbound = []
  h.state.conv = { assigned_agent_id: null, ai_autoreply_disabled: false, ai_reply_count: 0 }
  h.loadAiConfig.mockResolvedValue(aiConfig())
  h.buildConversationContext.mockResolvedValue([{ role: 'user', content: 'class time?' }])
  h.retrieveKnowledge.mockResolvedValue([])
  h.generateReply.mockResolvedValue({ text: 'Online class 6 to 7 pm ho.\n\nJoin garne ho?', handoff: false, usage: null })
  await dispatchInboundToAiReply(ARGS)
  expect(h.engineSendText.mock.calls.map((c) => c[0].text)).toEqual(['Online class 6 to 7 pm ho.', 'Join garne ho?'])
  expect(h.state.rpcCalls).toHaveLength(1)
})
