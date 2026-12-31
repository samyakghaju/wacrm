import { beforeEach, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'

const h = vi.hoisted(() => ({ resolve: vi.fn(), assign: vi.fn(), calls: [] as unknown[][], found: [] as { id: string }[] }))
vi.mock('@/lib/contacts/resolve-import-tags', () => ({ resolveImportTagIds: h.resolve, assignImportedContactTags: h.assign }))
import { addLeadTags, AI_TAGS, removeLeadTags, replacedTags } from './tags'

const db = {
  from: (table: string) => {
    const q: Record<string, unknown> = { then: (ok: (r: unknown) => unknown) => ok({ data: h.found, error: null }) }
    for (const m of ['select', 'delete', 'eq', 'in']) q[m] = (...args: unknown[]) => { h.calls.push([table, m, ...args]); return q }
    return q
  },
} as unknown as SupabaseClient

beforeEach(() => {
  h.calls = []; h.found = [{ id: 't1' }]
  h.resolve.mockReset().mockResolvedValue({ tagIdByKey: new Map(), skippedNames: [] }); h.assign.mockReset()
})

it('adds each tag in its own colour, and nothing for an empty list', async () => {
  await addLeadTags(db, { accountId: 'a', userId: 'u', contactId: 'c', tags: ['take_payment', 'needs_person'] })
  expect(h.resolve.mock.calls.map((c) => [c[1].tagNames, c[1].defaultColor])).toEqual([[['Take payment'], '#22c55e'], [['Needs a human reply'], '#a855f7']])
  expect(h.assign.mock.calls[0][1]).toEqual([{ contactId: 'c', tagNames: ['Take payment'] }])
  h.resolve.mockClear()
  await addLeadTags(db, { accountId: 'a', userId: 'u', contactId: 'c', tags: [] })
  expect(h.resolve).not.toHaveBeenCalled()
})

it('takes a tag off this contact only', async () => {
  await removeLeadTags(db, { accountId: 'a', contactId: 'c', tags: ['needs_person'] })
  expect(h.calls).toContainEqual(['tags', 'eq', 'account_id', 'a'])
  expect(h.calls).toContainEqual(['contact_tags', 'eq', 'contact_id', 'c'])
  expect(h.calls).toContainEqual(['contact_tags', 'in', 'tag_id', ['t1']])
  h.calls = []; h.found = []
  await removeLeadTags(db, { accountId: 'a', contactId: 'c', tags: ['needs_person'] })
  expect(h.calls.some((c) => c[1] === 'delete')).toBe(false)
})

it('keeps one of each pair, and never lets the AI add the call tag', () => {
  expect(replacedTags(['online', 'nepse'])).toEqual(['physical'])
  expect(replacedTags(['online', 'physical', 'experienced'])).toEqual(['beginner'])
  expect(replacedTags([])).toEqual([])
  expect(AI_TAGS).toContain('visit')
  expect(AI_TAGS).not.toContain('call')
})
