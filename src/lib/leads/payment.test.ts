import { beforeEach, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'

const h = vi.hoisted(() => ({ has: vi.fn(), add: vi.fn(), remove: vi.fn(), rpc: vi.fn(async () => ({ error: null })), sent: [] as { content_text: string | null }[] }))
vi.mock('./tags', async (original) => ({ ...(await original<typeof import('./tags')>()), hasLeadTag: h.has, addLeadTags: h.add, removeLeadTags: h.remove }))
import { markBoughtIfConfirmed, saysPaymentArrived, tagPaymentProof } from './payment'

const db = {
  rpc: h.rpc,
  from: () => {
    const q: Record<string, unknown> = {}
    for (const m of ['select', 'eq', 'neq', 'order']) q[m] = () => q
    q.limit = async () => ({ data: h.sent, error: null })
    return q
  },
} as unknown as SupabaseClient
const ARGS = { accountId: 'a', userId: 'u', contactId: 'c' }
beforeEach(() => { vi.clearAllMocks(); h.has.mockResolvedValue(true) })

it('knows a confirmation from a question, a plan or a no', () => {
  for (const s of ['Payment received, thank you', 'We have received your payment 🙏', 'Payment aayo hajur', 'Hajur ko seat confirmed cha', 'Booking amount received']) expect(saysPaymentArrived(s), s).toBe(true)
  for (const s of ['Payment garnu bhayo?', 'Payment aayo ki aayena?', 'Payment received bhako chaina', "We haven't received your payment", 'Send the screenshot after payment', 'Seat will be confirmed once payment is received', 'Received your message', 'Payment link pathauchu']) expect(saysPaymentArrived(s), s).toBe(false)
})

it('marks them bought only if they said they paid', async () => {
  expect(await markBoughtIfConfirmed(db, { ...ARGS, text: 'Payment received' })).toBe(true)
  expect(h.rpc).toHaveBeenCalledWith('update_lead', { p_contact_id: 'c', p_status: 'bought' })
  expect(h.remove.mock.calls[0][1].tags).toEqual(['take_payment', 'highly_interested', 'paid_check'])
  expect(h.add.mock.calls[0][1].tags).toEqual(['paid', 'student'])
  h.rpc.mockClear(); h.has.mockResolvedValue(false)
  expect(await markBoughtIfConfirmed(db, { ...ARGS, text: 'Payment received' })).toBe(false)
  expect(await markBoughtIfConfirmed(db, { ...ARGS, text: null })).toBe(false)
  expect(h.rpc).not.toHaveBeenCalled()
})

it('takes a photo for a payment only after we talked about paying', async () => {
  h.sent = [{ content_text: null }, { content_text: 'https://candlecraftacademy.com.np/payment?course=online-class' }]
  await tagPaymentProof(db, { ...ARGS, conversationId: 'v' })
  expect(h.add.mock.calls[0][1].tags).toEqual(['paid_check'])
  h.add.mockClear(); h.sent = [{ content_text: 'Office Baneshwor ma ho' }]
  await tagPaymentProof(db, { ...ARGS, conversationId: 'v' })
  expect(h.add).not.toHaveBeenCalled()
})
