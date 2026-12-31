import type { SupabaseClient } from '@supabase/supabase-js'
import type { Lead } from './follow-ups'
import { addLeadTags, hasLeadTag, removeLeadTags, SALES_TAGS } from './tags'

const PAYMENT = /\b(payment|paisa|amount|booking|seat|fee)\b/i
const ARRIVED = /\b(received|confirmed|verified|booked|aayo|ayo|aaisakyo|aisakyo)\b/i
const NOT_YET = /\?|n't\b|\b(not|no|after|once|if|when|until|will|chaina|xaina|chhaina|bhaena|vayena|aayena|ayena|pachi|bhaye|vaye)\b/i

/** Whether a person of ours wrote that the money arrived. */
export function saysPaymentArrived(text: string): boolean {
  return PAYMENT.test(text) && ARRIVED.test(text) && !NOT_YET.test(text)
}

/**
 * After a person answers: if the customer was waiting for a payment check and this
 * confirms it, they are a student now. Never on the customer's word alone.
 */
export async function markBoughtIfConfirmed(
  db: SupabaseClient,
  args: { accountId: string; userId: string; contactId: string; text: string | null },
): Promise<boolean> {
  const { accountId, userId, contactId, text } = args
  if (!text || !saysPaymentArrived(text)) return false
  if (!(await hasLeadTag(db, { accountId, contactId, tag: 'paid_check' }))) return false
  await markBought(db, { accountId, userId, contactId })
  return true
}

/** They are a student now: status Bought, and the tags that go with it. Returns the updated lead. */
export async function markBought(
  db: SupabaseClient,
  { accountId, userId, contactId }: { accountId: string; userId: string; contactId: string },
): Promise<Lead | null> {
  const { data, error } = await db.rpc('update_lead', { p_contact_id: contactId, p_status: 'bought' })
  if (error) throw error
  await removeLeadTags(db, { accountId, contactId, tags: [...SALES_TAGS, 'paid_check'] })
  await addLeadTags(db, { accountId, userId, contactId, tags: ['paid', 'student'] })
  return (data as Lead[] | null)?.[0] ?? null
}

/** A photo or file soon after we talked about paying is probably the payment screenshot. */
export async function tagPaymentProof(
  db: SupabaseClient,
  args: { accountId: string; userId: string; contactId: string; conversationId: string },
): Promise<void> {
  const { data, error } = await db
    .from('messages').select('content_text').eq('conversation_id', args.conversationId).neq('sender_type', 'customer')
    .order('created_at', { ascending: false }).limit(8)
  if (error) throw error
  if (!data?.some((m) => /\/payment\b|screenshot|transaction id/i.test(m.content_text ?? ''))) return
  await addLeadTags(db, { accountId: args.accountId, userId: args.userId, contactId: args.contactId, tags: ['paid_check'] })
}
