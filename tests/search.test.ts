import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, type Bookmark } from '../src/db';
import { buildIndex, getEmbeddingStats } from '../src/embeddings/embeddingService';
import { DIMENSIONS } from '../src/embeddings/model';
import { parseQuery } from '../src/search/queryParse';
import { search, type SearchResult } from '../src/search/searchService';

const now = Math.floor(Date.now() / 1000);
const examples: Bookmark[] = [
  ['Testing async code', 'Dev Tools', 'test.example'],
  ['Async tutorial', 'Dev Tools', 'test.example'],
  ['Browser agent tools', 'Docs', 'agent.example'],
  ['Agent starter pack', 'Drafts', 'docs.example'],
  ['École pédagogique', 'Notes', 'school.example'],
].map(([title, folderPath, domain], i) => ({
  id: i + 1, title, domain, folderPath, url: 'https://' + domain + '/note/' + i,
  addDate: i === 0 ? now : i === 1 ? null : now - 45 * 86400, createdAt: Date.now(),
}));

const ids = (rows: SearchResult[]) => rows.map(row => row.bookmark.id);
const terminated = vi.fn();
let onPost: (worker: TestWorker, texts: string[]) => void;
class TestWorker {
  terminate = terminated;
  onerror?: () => void;
  onmessage?: (result: unknown) => void;
  postMessage({ texts }: { texts: string[] }) { onPost(this, texts); }
}

beforeEach(async () => {
  vi.stubGlobal('Worker', TestWorker);
  onPost = (worker, texts) => worker.onmessage?.({
    data: { vectors: texts.map(() => Array(DIMENSIONS).fill(0.5)) },
  });
  await db.bookmarks.bulkAdd(examples);
});
afterEach(async () => {
  await db.embeddings.clear();
  await db.bookmarks.clear();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('query constraints', () => {
  it('parses quoted operators, exclusions, and phrase alternatives', () => {
    expect(parseQuery('domain:Test.example folder:"Dev Tools" async OR "agent tools" -"quick start"'))
      .toMatchObject({ domain: 'test.example', folder: 'dev tools', excludeTerms: ['quick start'],
        orGroups: [['async'], ['agent tools']] });
    expect(parseQuery('"site:example"')).toMatchObject({ phrases: ['site:example'], domain: undefined });
  });

  it.each(['unclosed "quote', 'folder:', 'site:', 'site:x domain:y', 'abc OR', 'OR abc', 'a OR OR b', '""'])(
    'refuses malformed search %s', query => expect(() => parseQuery(query)).toThrow());

  it('supports empty, UI-only, operator-only, Unicode and conflicting constraints', async () => {
    expect(await search('')).toHaveLength(5);
    expect(ids(await search('', { dateRange: '7d' }))).toEqual([1]);
    expect(ids(await search('', { folder: 'Docs' }))).toEqual([3]);
    expect(ids(await search('site:test.example -tutorial'))).toEqual([1]);
    expect(await search('site:test.example', { domain: 'docs.example' })).toEqual([]);
    expect(await search('folder:Docs', { folder: 'Drafts' })).toEqual([]);
    expect(ids(await search('-école'))).not.toContain(5);
    expect(ids(await search('école'))).toEqual([5]);
  });

  it('constrains even perfect vector matches before merging results', async () => {
    await buildIndex();
    const before = vi.fn();
    const results = await search('async -tutorial', { domain: 'test.example' }, { onLexical: before });
    expect(ids(before.mock.calls[0][0])).toEqual([1]);
    expect(ids(results)).toEqual([1]);
    expect(ids(await search('browser agent OR "starter pack"')).sort()).toEqual([3,4]);
    expect(ids(await search('browser agent OR "starter pack" -tools'))).toEqual([4]);
    expect(ids(await search('"async code"'))).toEqual([1]);
    expect(ids(await search('agent', { dateRange: '30d' }))).toEqual([1]);
    expect(ids(await search('async', { folder: 'Docs' }))).toEqual([3]);
    expect(await search('async', { folder: 'Docs' }, { lexicalOnly: true })).toEqual([]);
  });

  it('explains prefix, folder, site and semantic evidence without confidence percentages', async () => {
    expect((await search('tutor'))[0].whyMatched).toContain('title · tutorial');
    expect((await search('drafts'))[0].whyMatched).toContain('folder · drafts');
    expect((await search('school'))[0].whyMatched).toContain('site · school');
    await buildIndex();
    const [semantic] = await search('dissimilar terms');
    expect(semantic.matchTier).toBe('related');
    expect(semantic.whyMatched).toContain('Related by meaning');
    expect(semantic.whyMatched).not.toContain('%');
  });

  it('refreshes cached metadata from a different writer and ignores unsafe old URLs', async () => {
    expect(await search('tutorial')).toHaveLength(1);
    await db.bookmarks.update(2, { title: 'Leisure' });
    await db.bookmarks.update(4, { url: 'javascript:alert(1)' });
    expect(await search('tutorial')).toEqual([]);
    expect(ids(await search('leisure'))).toEqual([2]);
    expect(await search('starter')).toEqual([]);
  });
});

describe('local model reliability', () => {
  it('delivers text results before a failed model request and recovers on retry', async () => {
    await buildIndex();
    const events: string[] = [];
    const normal = onPost;
    onPost = worker => { events.push('worker'); worker.onerror?.(); };
    const results = await search('testing', {}, {
      onLexical: rows => events.push('lexical ' + ids(rows).join()),
      onFallback: () => events.push('fallback'),
    });
    expect(ids(results)).toEqual([1]);
    expect(events).toEqual(['lexical 1','worker','fallback']);
    onPost = normal;
    expect(await search('testing')).toHaveLength(5);
  });

  it('skips stale indexes, reindexes only modified entries and resumes partial batches', async () => {
    expect(await buildIndex()).toEqual({ indexed:5, error:null });
    await db.bookmarks.update(1, { title:'Replacement' });
    expect(await getEmbeddingStats()).toEqual({ total:5, withEmbedding:4 });
    expect(ids(await search('agent'))).not.toContain(1);
    expect(await buildIndex()).toEqual({ indexed:1, error:null });
    expect(await buildIndex()).toEqual({ indexed:0, error:null });
    expect(await db.embeddings.count()).toBe(5);
    const extras = Array.from({ length:14 }, (_, i) => ({
      ...examples[0], id:i + 6, url:'https://batch.example/' + i,
    }));
    await db.bookmarks.bulkAdd(extras);
    await db.embeddings.clear();
    const controller = new AbortController();
    const partial = await buildIndex(p => {
      if (p.done === 16) controller.abort();
    }, controller.signal);
    expect(partial.indexed).toBe(16);
    expect(partial.error).toContain('cancelled');
    expect(await buildIndex()).toEqual({ indexed:3, error:null });
    expect(await db.embeddings.count()).toBe(19);
  });

  it('refuses a stale batch if bookmark metadata changes before save', async () => {
    const normal = onPost;
    onPost = async (worker, texts) => {
      await db.bookmarks.update(3, { title:'Changed in another tab' });
      normal(worker, texts);
    };
    expect((await buildIndex()).error).toContain('Library changed');
    expect(await db.embeddings.count()).toBe(0);
  });

  it('cancels a pending index and incomplete batches never persist', async () => {
    const controller = new AbortController();
    onPost = () => controller.abort();
    expect((await buildIndex(undefined, controller.signal)).error).toContain('cancelled');
    expect(terminated).toHaveBeenCalled();
    expect(await db.embeddings.count()).toBe(0);
    onPost = worker => worker.onmessage?.({ data: { vectors: [[NaN]] } });
    expect((await buildIndex()).error).toContain('unavailable');
    expect(await db.embeddings.count()).toBe(0);
  });

  it('aborts a query in progress without publishing refinements', async () => {
    await buildIndex();
    const controller = new AbortController();
    onPost = () => controller.abort();
    const onLexical = vi.fn();
    await expect(search('starter', {}, {signal:controller.signal, onLexical})).rejects.toMatchObject({ name:'AbortError' });
    expect(onLexical).toHaveBeenCalledOnce();
  });
});
