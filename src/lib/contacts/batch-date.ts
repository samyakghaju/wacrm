import type { SupabaseClient } from '@supabase/supabase-js'
import { assignImportedContactTags, resolveImportTagIds } from './resolve-import-tags'

/** Everyone who asked to hear when the next batch date is fixed. Broadcasts can go to this tag. */
export const BATCH_DATE_TAG = 'Waiting for batch date'

export async function tagWaitingForDate(
  db: SupabaseClient,
  args: { accountId: string; userId: string; contactIds: string[] },
): Promise<number> {
  const { tagIdByKey } = await resolveImportTagIds(db, {
    accountId: args.accountId,
    userId: args.userId,
    tagNames: [BATCH_DATE_TAG],
    canCreateTags: true,
    defaultColor: '#f59e0b',
  })
  return assignImportedContactTags(
    db,
    args.contactIds.map((contactId) => ({ contactId, tagNames: [BATCH_DATE_TAG] })),
    tagIdByKey,
  )
}
