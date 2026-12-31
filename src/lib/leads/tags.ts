import type { SupabaseClient } from '@supabase/supabase-js'
import { assignImportedContactTags, resolveImportTagIds } from '@/lib/contacts/resolve-import-tags'

/** Tags the AI puts on people by itself. `when` is what the AI is told; without it, only code adds the tag. */
export const LEAD_TAGS = {
  take_payment: { name: 'Take payment', color: '#22c55e', when: 'they are ready to pay now: they say they will pay or book a seat, ask how to pay, or gave their name with an email or phone number to join. Only asking the fee is not enough, and not if they say they have paid.' },
  paid_check: { name: 'Paid, check it', color: '#16a34a', when: 'they say they have paid, or sent a transaction ID.' },
  paid: { name: 'Paid', color: '#15803d', when: null },
  highly_interested: { name: 'Highly interested', color: '#ef4444', when: 'they say they want to join or book, or they ask several serious questions about joining, such as start date, timing, payment and location. One question about the fee is not enough.' },
  needs_person: { name: 'Needs a human reply', color: '#a855f7', when: 'judge this by the LAST customer message only: they ask to talk to a person, are upset or complain, want a refund, say they have paid, are already a student asking about their class, or ask something important the academy could not answer.' },
  call: { name: 'Call this person', color: '#06b6d4', when: null },
  visit: { name: 'Wants to visit office', color: '#0ea5e9', when: 'they say they will visit the office or want to. Only asking where it is is not enough.' },
  price_high: { name: 'Price too high', color: '#f97316', when: 'they say the fee is too much, ask for a discount, or cannot afford it now.' },
  instalments: { name: 'Wants instalments', color: '#eab308', when: 'they ask to pay in parts.' },
  online: { name: 'Online class', color: '#3b82f6', when: 'the customer chose the online class.' },
  physical: { name: 'Physical class', color: '#6366f1', when: 'the customer chose the physical class.' },
  beginner: { name: 'New to trading', color: '#84cc16', when: 'the customer says they are new to trading.' },
  experienced: { name: 'Has traded before', color: '#14b8a6', when: 'the customer says they already trade or have traded.' },
  funded: { name: 'Wants funded account', color: '#8b5cf6', when: 'they ask about funded accounts, prop firms or challenges.' },
  nepse: { name: 'NEPSE', color: '#64748b', when: 'they trade or ask about NEPSE or Nepali shares.' },
  time_problem: { name: 'Class time does not suit', color: '#d946ef', when: 'they say the class times do not work for them or ask for another time.' },
  later: { name: 'Join later', color: '#94a3b8', when: 'they say they want to join, but later or in another batch.' },
  outside: { name: 'Outside Kathmandu', color: '#78716c', when: 'they say they live outside the Kathmandu valley or abroad.' },
  doubts: { name: 'Has doubts', color: '#f43f5e', when: 'they doubt that trading is legal, safe or real, or that the academy is genuine.' },
  student: { name: 'Current student', color: '#0f766e', when: 'they say they are already in a class of ours or took one.' },
  business: { name: 'Business offer', color: '#a16207', when: 'they offer a partnership, IB deal, job, advertising or a service to the academy.' },
  spam: { name: 'Spam', color: '#6b7280', when: 'a chain message, prize or gift link, or scam.' },
} as const satisfies Record<string, { name: string; color: string; when: string | null }>
export type LeadTag = keyof typeof LEAD_TAGS

/** The ones the AI may choose. */
export const AI_TAGS = (Object.keys(LEAD_TAGS) as LeadTag[]).filter((tag) => LEAD_TAGS[tag].when)
/** No longer true once somebody refuses or has paid. */
export const SALES_TAGS: LeadTag[] = ['take_payment', 'highly_interested']
/** Choosing one takes the other off. */
const PAIRS: [LeadTag, LeadTag][] = [['online', 'physical'], ['beginner', 'experienced']]

/** The other half of a pair, where only one half was chosen. */
export function replacedTags(tags: LeadTag[]): LeadTag[] {
  return PAIRS.flatMap(([a, b]) => (tags.includes(a) === tags.includes(b) ? [] : [tags.includes(a) ? b : a]))
}

export async function addLeadTags(
  db: SupabaseClient,
  args: { accountId: string; userId: string; contactId: string; tags: LeadTag[] },
): Promise<void> {
  for (const tag of args.tags) {
    const { name, color } = LEAD_TAGS[tag]
    const { tagIdByKey } = await resolveImportTagIds(db, {
      accountId: args.accountId, userId: args.userId, tagNames: [name], canCreateTags: true, defaultColor: color,
    })
    await assignImportedContactTags(db, [{ contactId: args.contactId, tagNames: [name] }], tagIdByKey)
  }
}

async function tagIds(db: SupabaseClient, accountId: string, tags: LeadTag[]): Promise<string[]> {
  const { data, error } = await db
    .from('tags').select('id').eq('account_id', accountId).in('name', tags.map((t) => LEAD_TAGS[t].name))
  if (error) throw error
  return (data ?? []).map((t) => t.id as string)
}

export async function removeLeadTags(
  db: SupabaseClient,
  args: { accountId: string; contactId: string; tags: LeadTag[] },
): Promise<void> {
  const ids = await tagIds(db, args.accountId, args.tags)
  if (!ids.length) return
  const { error } = await db.from('contact_tags').delete().eq('contact_id', args.contactId).in('tag_id', ids)
  if (error) throw error
}

export async function hasLeadTag(
  db: SupabaseClient,
  args: { accountId: string; contactId: string; tag: LeadTag },
): Promise<boolean> {
  const ids = await tagIds(db, args.accountId, [args.tag])
  if (!ids.length) return false
  const { data, error } = await db.from('contact_tags').select('tag_id').eq('contact_id', args.contactId).in('tag_id', ids).limit(1)
  if (error) throw error
  return !!data?.length
}
