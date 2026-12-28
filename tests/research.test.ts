// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, expect, it, vi } from 'vitest';
import { db, libraryRevision } from '../src/db';
import { captureLink, suggestedTags, tagsFrom } from '../src/import/capture';
import { backupHtml, commitImport, previewImport } from '../src/import/importService';
import { search } from '../src/search/searchService';
import { availability, nanoOrder } from '../src/nano';
import { connections, duplicateGroups, readingOrder, refine } from '../src/research';

const books = ['Browser testing guide', 'Browser basics', 'Browser checklist'].map((title, i) => ({
  title, id: i + 1, createdAt: 0, addDate: null, domain: 'example.org', folderPath: 'Web',
  url: 'https://example.org:8080/watch?v=' + i + '#top',
}));

afterEach(async () => {
  vi.unstubAllGlobals();
  await db.delete();
  await db.open();
});

it('detects tracking and anchor variants while preserving the original targets', () => {
  const copy = { ...books[0], id: 4, url: 'https://example.org:8080/watch?v=0&utm_source=mail#end' };
  const groups = duplicateGroups([...books, copy, { ...copy, id: 5, url: copy.url.replace(':8080', '') }]);
  expect(groups).toEqual([[books[0], copy]]);
  const pair = [books[0], copy].map((b, i) => ({...b,url:'https://example.org/?q=red%20bud' + (i ? '&utm_medium=site' : '')}));
  expect(duplicateGroups(pair)).toEqual([pair]);
  expect(groups[0][1].url).toContain('utm_source=mail#end');
});

it('grounds shared terms, stage order and successive refinements in the current sources', () => {
  const list = readingOrder(books);
  expect(list.map(row => row.book.id)).toEqual([2, 1, 3]);
  expect(connections(list)).toEqual([['browser',[1,2,3]]]);
  expect(refine(refine(refine(list, 'only browser'), 'exclude guide'), 'reverse').map(v => v.book.id)).toEqual([3, 2]);
  expect(refine(list, 'first 2')).toHaveLength(2);
  expect(refine(list, 'only unknown')).toEqual([]);
  expect(() => refine(list, 'save everything')).toThrow();
});

it('allows only remaining sources and returns a complete order with verified stages', async () => {
  const first = { next: 'B', stage: 'Concepts' };
  const second = { next: 'A', stage: 'Practice' };
  const last = { next: 'C', stage: 'Reference' };
  const run = async (answers: unknown[]) => {
    const prompt = vi.fn(async () => JSON.stringify(answers.shift()));
    const destroy = vi.fn();
    vi.stubGlobal('LanguageModel', { create: async () => ({ destroy, prompt }) });
    try { return await nanoOrder(books, 'test', new AbortController().signal, vi.fn()); }
    finally { expect(destroy).toHaveBeenCalledOnce(); }
  };
  const plan = await run([first,second,last]);
  expect(plan.map(x => x.book)).toEqual([books[1],books[0],books[2]]);
  expect(plan.map(x => x.role)).toEqual(['Concepts','Practice','Reference']);
  for (const bad of [first, { ...second, next: 'D' }, { ...second, next: 1 }, { ...second, stage: 'Commit' },
    { ...second, url: 'https://other.test' }, { ...second, command: 'save' }, {}, [second], null, 'not a choice']) {
    await expect(run([first,bad,last])).rejects.toThrow();
  }
  await expect(run([first,second,first])).rejects.toThrow();
  await expect(run([first,second])).rejects.toThrow();
  expect(await db.shelves.count()).toBe(0);
});

it('does not initiate a model download during availability checks', async () => {
  const create = vi.fn();
  vi.stubGlobal('LanguageModel', { availability: async () => 'downloadable', create });
  expect(await availability()).toBe('downloadable');
  expect(create).not.toHaveBeenCalled();
  vi.stubGlobal('LanguageModel', { availability: async () => { throw Error('unsupported'); } });
  expect(await availability()).toBe('unavailable');
});

it('releases a cancelled model session even when the provider resolves late', async () => {
  const ctrl = new AbortController();
  const destroy = vi.fn();
  const prompt = vi.fn(async () => { ctrl.abort(); return 'invalid'; });
  vi.stubGlobal('LanguageModel', { create: async () => ({ destroy, prompt }) });
  await expect(nanoOrder(books,'test',ctrl.signal,vi.fn())).rejects.toThrow();
  expect(destroy).toHaveBeenCalledOnce();
  expect(await db.shelves.count()).toBe(0);
});

it('validates and indexes tags, keeps exact URLs, releases stale updates and backs up tags', async () => {
  const url = books[0].url;
  const id = await captureLink(url, 'One', 'Work, research, WORK', 0);
  await expect(captureLink(url,'Two','other',0,id)).rejects.toThrow();
  await expect(captureLink(url,'Two','other',1)).rejects.toThrow();
  expect((await search('work'))[0].whyMatched).toContain('tag');
  expect(await search('work -research')).toHaveLength(0);
  const html = await backupHtml();
  expect(html).toContain('tags="work, research"');
  await commitImport(await previewImport(html.replace('>One<','>Two<').replace(' tags="work, research"', ''),'replace'), true);
  expect(await db.bookmarks.get(id)).toMatchObject({ url, title:'Two', tags:'work, research' });
  await captureLink(url, 'New', 'science', await libraryRevision(), id);
  expect(await search('research')).toHaveLength(0);
  expect(await db.bookmarks.count()).toBe(1);
  await expect(captureLink('chrome://settings','Secret','',3)).rejects.toThrow();
  expect(tagsFrom('Alpha, alpha')).toEqual('alpha');
  expect(() => tagsFrom('a'.repeat(33))).toThrow();
  expect(suggestedTags('The research handbook', url)).toContain('research');
});
