export interface DayMessage {
  conversation_id: string
  sender_type: 'customer' | 'agent' | 'bot'
  ai_generated: boolean | null
  status: string | null
  created_at: string
}

export interface DayAiCall {
  mode: 'auto_reply' | 'draft'
  model: string
  total_tokens: number
}

/** What happened on one day, from that day's messages and AI calls. */
export function summarizeDay(messages: DayMessage[], calls: DayAiCall[], dayStart: Date) {
  const sent = { customers: 0, ai: 0, people: 0, automatic: 0 }
  const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, customers: 0, replies: 0 }))
  const wrote = new Set<string>()
  const answered = new Set<string>()
  let failed = 0

  for (const m of messages) {
    const fromCustomer = m.sender_type === 'customer'
    if (!fromCustomer && m.status === 'failed') {
      failed += 1
      continue
    }
    sent[fromCustomer ? 'customers' : m.sender_type === 'agent' ? 'people' : m.ai_generated ? 'ai' : 'automatic'] += 1
    ;(fromCustomer ? wrote : answered).add(m.conversation_id)
    const hour = Math.floor((new Date(m.created_at).getTime() - dayStart.getTime()) / 3_600_000)
    // A day is 25 hours long when the clocks go back.
    hours[Math.min(23, Math.max(0, hour))][fromCustomer ? 'customers' : 'replies'] += 1
  }

  const models = new Map<string, { model: string; calls: number; tokens: number }>()
  let tokens = 0
  for (const c of calls) {
    const m = models.get(c.model) ?? { model: c.model, calls: 0, tokens: 0 }
    m.calls += 1
    m.tokens += c.total_tokens
    models.set(c.model, m)
    tokens += c.total_tokens
  }

  return {
    messages: sent,
    failed,
    chats: wrote.size,
    unanswered: [...wrote].filter((id) => !answered.has(id)).length,
    hours,
    ai: {
      calls: calls.length,
      replies: calls.filter((c) => c.mode === 'auto_reply').length,
      tokens,
      models: [...models.values()].sort((a, b) => b.calls - a.calls),
    },
  }
}
export type DaySummary = ReturnType<typeof summarizeDay>
