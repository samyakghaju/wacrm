import { afterEach, describe, expect, it, vi } from 'vitest';
import { tagMany } from './tag-many';

afterEach(() => vi.unstubAllGlobals());

describe('tagMany', () => {
  it('sends one request per contact and returns only the ones that worked', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/offline/')) throw new Error('network');
      return { ok: !url.includes('/refused/') };
    });
    vi.stubGlobal('fetch', fetchMock);

    const done = await tagMany('POST', ['a', 'refused', 'offline', 'b', 'c', 'd'], 'vip');

    expect(done.sort()).toEqual(['a', 'b', 'c', 'd']);
    expect(fetchMock).toHaveBeenCalledTimes(6);
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/contacts/a/tags',
      expect.objectContaining({ method: 'POST', body: '{"tag_id":"vip"}' })
    );
  });
});
