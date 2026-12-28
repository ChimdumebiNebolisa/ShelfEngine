import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, ShelfDb, isSample } from '../src/db';
import { buildIndex } from '../src/embeddings/embeddingService';
import { DIMENSIONS } from '../src/embeddings/model';
import { search } from '../src/search/searchService';

const batches = vi.fn();
beforeEach(async () => {
  batches.mockClear();
  const titles = ['Quick compost setup', 'Quarterly inventory', 'Café for two', 'Cartography', 'Art', 'City mural'];
  await db.bookmarks.bulkAdd(titles.map((title, i) => ({
    id: i + 1, title, domain: 'demo.example', url: 'https://demo.example/' + i,
    folderPath: 'Clips', addDate: null, createdAt: 1,
  })));
  vi.stubGlobal('Worker', class {
    onmessage?: (event: unknown) => void;
    terminate() {}
    postMessage({ texts }: { texts: string[] }) {
      batches(texts);
      this.onmessage?.({ data: { vectors: texts.map(() => Array(DIMENSIONS).fill(0.5)) } });
    }
  });
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  await db.embeddings.clear();
  await db.bookmarks.clear();
});

describe('metadata search', () => {
  it.each([
    ['quickly', 'quick'],
    ['inventories', 'inventory'],
    ['cafe', 'café'],
    ['murals', 'mural'],
  ])('attributes %s to a real saved term', async (query, term) => {
    const [hit] = await search(query, {}, { lexicalOnly: true });
    expect(hit?.whyMatched).toBe('title · ' + term);
  });

  it('preserves direct matches and never applies spelling corrections to generated stems', async () => {
    const book = await db.bookmarks.get(1);
    await db.bookmarks.add({ ...book!, id: 7, url: 'https://demo.example/7', title: 'Quack' });
    const only = { lexicalOnly: true };
    expect((await search('quickly', {}, only)).map(r => r.bookmark.id)).toEqual([1]);
    expect((await search('mural quickly', {}, only)).map(r => r.bookmark.id)).toEqual([6]);
  });

  it('keeps exact quotes and OR branches literal even with complete semantics', async () => {
    await buildIndex();
    for (const lexicalOnly of [true, false]) {
      const rows = await search('"art"', {}, { lexicalOnly });
      expect(rows.map(r => r.bookmark.id)).toEqual([5]);
      expect(await search('"cafe" OR "quickly"', {}, { lexicalOnly })).toEqual([]);
      expect(await search('"cafe"', {}, { lexicalOnly })).toEqual([]);
    }
  });

  it('reuses immutable reads and notices edits made through another connection', async () => {
    await buildIndex();
    const books = vi.spyOn(db.bookmarks, 'toArray');
    const vectors = vi.spyOn(db.embeddings, 'toArray');
    const [first] = await search('mural');
    first.bookmark.title = 'Edited by caller';
    expect((await search('mural'))[0].bookmark.title).toBe('City mural');
    expect(books).toHaveBeenCalledTimes(1);
    expect(vectors).toHaveBeenCalledTimes(1);
    const other = new ShelfDb(isSample);
    try {
      await other.bookmarks.update(6, { title: 'Skylight' });
      expect((await search('mural')).some(h => h.bookmark.id === 6)).toBe(false);
      expect((await search('skylight'))[0].bookmark.id).toBe(6);
      await other.embeddings.clear();
      expect(await search('disjoint')).toEqual([]);
      expect((await buildIndex()).indexed).toBe(6);
      expect(await search('disjoint')).toHaveLength(6);
    } finally {
      other.close();
    }
  });

  it('embeds identical input once per batch but writes separate URL records', async () => {
    const first = await db.bookmarks.get(1);
    await db.bookmarks.add({ ...first!, id: 7, url: 'https://demo.example/0#part' });
    expect(await buildIndex()).toEqual({ indexed: 7, error: null });
    expect(batches).toHaveBeenCalledTimes(1);
    expect(batches.mock.calls[0][0]).toHaveLength(6);
    expect(await db.embeddings.count()).toBe(7);
    expect((await search('"quick compost"')).map(r => r.bookmark.id)).toEqual([1, 7]);
  });

  it('does not read the library after cancellation or start inference on a failed read', async () => {
    const books = vi.spyOn(db.bookmarks, 'toArray');
    const cancelled = await buildIndex(undefined, AbortSignal.abort());
    expect(cancelled.error).toContain('cancelled');
    expect(books).not.toHaveBeenCalled();
    books.mockRejectedValueOnce(new Error('Interrupted read'));
    expect((await buildIndex()).error).toContain('unavailable');
    expect(batches).not.toHaveBeenCalled();
  });

  it('discards failed vector reads instead of caching a permanent failure', async () => {
    await buildIndex();
    const warn = vi.fn();
    vi.spyOn(db.embeddings, 'toArray').mockRejectedValueOnce(new Error('Temporary failure'));
    expect(await search('mural', {}, { onFallback: warn })).toHaveLength(1);
    expect(warn).toHaveBeenCalledOnce();
    expect(await search('disjoint')).toHaveLength(6);
  });
});
