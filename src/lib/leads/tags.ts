import type { SupabaseClient } from '@supabase/supabase-js'
import { assignImportedContactTags, resolveImportTagIds } from '@/lib/contacts/resolve-import-tags'

/** Tags the AI puts on people by itself, by the word it uses for each. */
export const LEAD_TAGS = {
  take_payment: { name: 'Take payment', color: '#22c55e' },
  highly_interested: { name: 'Highly interested', color: '#ef4444' },
  call: { name: 'Call this person', color: '#06b6d4' },
  needs_person: { name: 'Needs a human reply', color: '#a855f7' },
} as const
export type LeadTag = keyof typeof LEAD_TAGS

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

export async function removeLeadTags(
  db: SupabaseClient,
  args: { accountId: string; contactId: string; tags: LeadTag[] },
): Promise<void> {
  const { data, error } = await db
    .from('tags').select('id').eq('account_id', args.accountId).in('name', args.tags.map((t) => LEAD_TAGS[t].name))
  if (error) throw error
  if (!data?.length) return
  const { error: e } = await db
    .from('contact_tags').delete().eq('contact_id', args.contactId).in('tag_id', data.map((t) => t.id))
  if (e) throw e
}
