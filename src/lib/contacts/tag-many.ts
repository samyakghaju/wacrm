const AT_ONCE = 5;

/**
 * Add or remove one tag on several contacts, through the same route as the
 * inbox so that tag automations run. Returns the ids that worked.
 */
export async function tagMany(
  method: 'POST' | 'DELETE',
  contactIds: string[],
  tagId: string
): Promise<string[]> {
  const done: string[] = [];
  for (let i = 0; i < contactIds.length; i += AT_ONCE) {
    await Promise.all(
      contactIds.slice(i, i + AT_ONCE).map(async (id) => {
        const res = await fetch(`/api/contacts/${id}/tags`, {
          method,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ tag_id: tagId }),
        }).catch(() => null);
        if (res?.ok) done.push(id);
      })
    );
  }
  return done;
}
