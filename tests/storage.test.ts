// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import Dexie from 'dexie';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { db, isSample, ShelfDb } from '../src/db';
import { backupHtml, commitImport, ensureSample, previewImport } from '../src/import/importService';
import { parseBookmarksHtml } from '../src/import/parseBookmarksHtml';
import { normalizeUrl } from '../src/import/normalizeUrl';
import { approveProposal, createProposal, undoShelf, exportShelf, libraryRevision, type ShelfDraft } from '../src/shelves';

beforeAll(() => vi.stubGlobal('crypto', webcrypto));
afterEach(async () => {
  vi.restoreAllMocks();
  await db.delete();
  await db.open();
});

const urls = [
  'https://Video.test:8443/watch?v=1&list=A#t=15',
  'https://Video.test/watch?v=2',
  'https://Video.test/watch/',
  'https://Video.test/watch#abc',
  'HTTP://Video.test/watch',
];
const html = (links = urls) => '<dl><dt><h3>__proto__</h3><dl>' +
  links.map((url, index) => '<dt><a href="' + url.replaceAll('&', '&amp;') +
    '" add_date="1690001234">Title &lt;' + index + '&gt;</a>').join('') + '</dl></dl>';
const seed = async () => {
  await commitImport(await previewImport(html()));
  return db.bookmarks.toArray();
};
const draft = (bookmarkIds: number[], overrides: Partial<ShelfDraft> = {}): ShelfDraft => ({
  name: 'Reading list', purpose: 'For class', bookmarkIds, baseRevision: 1, source: 'manual', ...overrides,
});
const save = async (d: ShelfDraft) => approveProposal(await createProposal(d));

it('migrates the V2 database without rewriting rows, and keeps sample startup separate', async () => {
  const legacy = new Dexie('ShelfEngine');
  legacy.version(1).stores({
    bookmarks: '++id, &url, folderPath, domain, addDate, createdAt',
    embeddings: '++id, &bookmarkId, modelName, createdAt',
    imports: '++importId, status, createdAt',
  });
  const row = {
    id: 42, url: 'https://private.test/', domain: 'private.test', title: 'Secret',
    folderPath: 'private', addDate: null, createdAt: 0,
  };
  await legacy.table('bookmarks').add(row);
  legacy.close();
  const personal = new ShelfDb(false);
  expect(await personal.bookmarks.toArray()).toEqual([row]);
  expect(await personal.shelves.count()).toBe(0);
  expect(isSample).toBe(true);
  const sample = readFileSync('public/sample-bookmarks.html', 'utf8');
  await Promise.all([ensureSample(sample), ensureSample(sample)]);
  expect(await db.bookmarks.count()).toBeGreaterThan(0);
  expect(await db.bookmarks.where('url').equals(row.url).count()).toBe(0);
  expect(await libraryRevision()).toBe(1);
  await commitImport(await previewImport(html(), 'replace'), true);
  expect(await personal.bookmarks.toArray()).toEqual([row]);
  expect(await personal.imports.count()).toBe(0);
  await personal.delete();
});

it('previews, skips only exact duplicates and rejects unsafe URL schemes or credentials', async () => {
  const unsafe = ['httpx://example.org', 'javascript:alert(1)', 'https://user:pass@test.com', 'data:text/plain,X', ''];
  const preview = await previewImport(html([...urls, urls[1], ...unsafe]));
  expect(preview).toMatchObject({ added: 5, skipped: 1, failed: 5, conflicts: 1 });
  expect(await db.bookmarks.count()).toBe(0);
  expect(await db.imports.count()).toBe(0);
  expect(urls.map(normalizeUrl)).toEqual(urls);
  expect(() => normalizeUrl('file:///a')).toThrow();
  await commitImport(preview);
  const snapshot = await db.bookmarks.toArray();
  expect(snapshot.map(b => b.url)).toEqual(urls);
  expect(snapshot[0].folderPath).toBe('__proto__');
  expect(parseBookmarksHtml(await backupHtml())).toEqual(snapshot.map(({ url, title, folderPath, addDate }) =>
    ({ url, title, folderPath, addDate })));
  const merge = await previewImport(html().replace('Title', 'Other'));
  expect(merge).toMatchObject({ added: 0, skipped: 5, conflicts: 1 });
  await commitImport(merge);
  expect(await db.bookmarks.toArray()).toEqual(snapshot);
});

it('rejects empty, invalid, forged, stale and unconfirmed replacements', async () => {
  const snapshot = await seed();
  for (const file of ['<div>no links</div>', html(['https://safe.test/', 'javascript:void(0)'])]) {
    const blocked = await previewImport(file, 'replace');
    expect(blocked.blocked).toBeTruthy();
    await expect(commitImport(blocked, true)).rejects.toThrow();
  }
  const preview = await previewImport(html([urls[0]]), 'replace');
  expect(preview.removed).toBe(4);
  await expect(commitImport(preview)).rejects.toThrow(/Confirm/);
  await expect(commitImport({ ...preview }, true)).rejects.toThrow(/Preview/);
  await save(draft([snapshot[0].id!]));
  await expect(commitImport(preview, true)).rejects.toThrow(/changed/);
  expect(await db.bookmarks.toArray()).toEqual(snapshot);
});

it('rolls back replacement including embeddings, import log and revision on a late write failure', async () => {
  const rows = await seed();
  await db.embeddings.add({ bookmarkId: rows[0].id!, modelName: 'test', createdAt: 0, vector: [1] });
  const snapshot = async () => Promise.all(db.tables.map(table => table.toArray()));
  const before = await snapshot();
  const preview = await previewImport(html(['https://other.test/']), 'replace');
  vi.spyOn(db.state, 'put').mockRejectedValueOnce(new Error('simulated failure'));
  await expect(commitImport(preview, true)).rejects.toThrow('simulated failure');
  expect(await snapshot()).toEqual(before);
  await commitImport(preview, true);
  expect(await db.embeddings.count()).toBe(0);
  expect((await db.bookmarks.toArray()).map(b => b.url)).toEqual(['https://other.test/']);
});

it('preserves IDs for unchanged targets, invalidates changed vectors and blocks orphaned shelf links', async () => {
  const [first, second] = await seed();
  const shelf = await save(draft([first.id!]));
  for (const row of [first, second]) {
    await db.embeddings.add({ bookmarkId: row.id!, modelName: 'test', createdAt: 0, vector: [1] });
  }
  const blocked = await previewImport(html([second.url]), 'replace');
  await expect(commitImport(blocked, true)).rejects.toThrow(/shelf/);
  const revised = await previewImport(html([first.url, second.url]).replace('Title', 'Revised'), 'replace');
  expect(revised).toMatchObject({ updated: 1, added: 0, removed: 3, conflicts: 1 });
  await commitImport(revised, true);
  expect((await db.bookmarks.get(first.id!))?.title).toBe('Revised <0>');
  expect((await db.embeddings.toArray()).map(e => e.bookmarkId)).toEqual([second.id]);
  await expect(undoShelf(shelf.revision)).rejects.toThrow();
});

it('validates proposal scope, sizes, operation and IDs without writing anything', async () => {
  const [{ id }] = await seed();
  for (const invalid of [
    draft([]), draft([id!, id!]), draft([0]), draft([1.5]), draft([9999]), draft(['1' as unknown as number]),
    draft(Array.from({ length: 101 }, (_, i) => i + 1)), draft([id!], { name: ' ' }),
    draft([id!], { shelfId: 'unknown' }), draft([id!], { purpose: 'x'.repeat(501) }),
    { ...draft([id!]), operation: 'delete' },
  ]) await expect(createProposal(invalid)).rejects.toThrow();
  const input = draft([id!], { source: 'agent' });
  const pending = await createProposal(input);
  input.bookmarkIds.push(99);
  expect(pending.draft.bookmarkIds).toEqual([id]);
  expect(Object.isFrozen(pending.draft.bookmarkIds)).toBe(true);
  await expect(approveProposal(structuredClone(pending))).rejects.toThrow(/Review/);
  expect(await db.shelves.count()).toBe(0);
  expect(await libraryRevision()).toBe(1);
});

it('serializes competing approvals, rejects replay and stale undo, and restores a failed transaction', async () => {
  const [{ id }] = await seed();
  const pending = await createProposal(draft([id!]));
  const stale = await createProposal(draft([id!]));
  vi.spyOn(db.state, 'put').mockRejectedValueOnce(new Error('quota'));
  await expect(approveProposal(pending)).rejects.toThrow('quota');
  expect(await db.shelves.count()).toBe(0);
  const results = await Promise.allSettled([approveProposal(pending), approveProposal(pending)]);
  expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
  await expect(approveProposal(pending)).rejects.toThrow();
  await expect(approveProposal(stale)).rejects.toThrow();
  expect(await db.shelves.count()).toBe(1);
  await undoShelf(2);
  expect(await db.shelves.count()).toBe(0);
  expect(await db.bookmarks.count()).toBe(5);
  await expect(undoShelf(2)).rejects.toThrow();
});

it('persists ordered overlapping shelves across reload and undoes membership and metadata changes', async () => {
  const rows = await seed();
  const [a, b, c] = rows.map(row => row.id!);
  const first = await save(draft([a, b]));
  const other = await save(draft([a, c], { name: 'Other', baseRevision: 2 }));
  const edited = await save(draft([c, a], { name: 'New', purpose: 'Different', shelfId: first.id, baseRevision: 3 }));
  db.close();
  await db.open();
  expect(await db.shelves.get(first.id)).toEqual(edited);
  await expect(undoShelf(other.revision)).rejects.toThrow();
  await undoShelf(edited.revision);
  expect(await db.shelves.get(first.id)).toMatchObject({
    name: first.name, purpose: first.purpose, bookmarkIds: first.bookmarkIds, revision: 5,
  });
  expect(await db.shelves.get(other.id)).toEqual(other);
  expect(await db.bookmarks.toArray()).toEqual(rows);
});

it('exports only approved titles, URLs and order, and reimports JSON without overwriting conflicts', async () => {
  const rows = await seed();
  const original = await save(draft([rows[3].id!, rows[0].id!], { source: 'agent' }));
  const portable = await exportShelf(original.id);
  const links = [rows[3], rows[0]].map(({ title, url }) => ({ title, url }));
  expect(JSON.parse(portable.json)).toEqual({
    version: 1, name: original.name, purpose: original.purpose, provenance: 'agent', links,
  });
  expect(parseBookmarksHtml(portable.html).map(({ title, url }) => ({ title, url }))).toEqual(links);
  expect(portable.html).not.toContain('__proto__');
  await expect(previewImport(portable.json, 'replace')).rejects.toThrow(/Merge/);
  const repeat = await previewImport(portable.json);
  expect(repeat).toMatchObject({ shelfName: 'Reading list (2)', added: 0, skipped: 2 });
  await commitImport(repeat);
  expect(await db.shelves.count()).toBe(2);
  expect(await db.bookmarks.count()).toBe(5);
  await db.delete();
  await db.open();
  const fresh = await previewImport(portable.json);
  expect(fresh.added).toBe(2);
  await commitImport(fresh);
  const [restored] = await db.shelves.toArray();
  expect(restored.source).toBe('import');
  expect((await exportShelf(restored.id)).json).toEqual(portable.json);
});

it('separates existing links, in-file duplicates, invalid URLs and unsupported schemes before commit', async () => {
  const rows = await seed();
  const plan = await previewImport(html([urls[0], urls[0], 'chrome://settings', '/relative', 'https://', 'https://new.test/']));
  expect(plan).toMatchObject({ added: 1, existing: 1, duplicates: 1, malformed: 2, unsupported: 1, skipped: 2, failed: 3 });
  expect(plan.review.map(row => row.action)).toEqual(['Saved', 'Duplicate', 'New']);
  expect(plan.review[0].bookmark.title).toEqual(rows[0].title);
  expect(plan.review[1].alternative?.title).toEqual('Title <1>');
  expect(() => plan.review.reverse()).toThrow();
  expect(() => { plan.review[0].bookmark.title = 'Changed'; }).toThrow();
  await save(draft([rows[0].id!]));
  await expect(commitImport(plan)).rejects.toThrow(/changed/);
  await commitImport(await previewImport(html()));
  expect(await libraryRevision()).toBe(2);
  await undoShelf(2);
  expect(await db.shelves.count()).toBe(0);
  expect(await db.bookmarks.toArray()).toEqual(rows);
});

it('does not expose malformed file contents in parser errors or consume the same import twice', async () => {
  await expect(previewImport('{private-note')).rejects.toThrow('Invalid JSON. Choose a ShelfEngine shelf export.');
  const plan = await previewImport(html());
  await commitImport(plan);
  await expect(commitImport(plan)).rejects.toThrow(/Preview/);
  expect(await db.imports.count()).toBe(1);
});

it('rejects unsafe, duplicate, tampered or unsupported JSON, and refuses obvious signed links', async () => {
  await commitImport(await previewImport(html(['https://site.test/?access_token=private'])));
  const saved = await save(draft([(await db.bookmarks.toArray())[0].id!]));
  await expect(exportShelf(saved.id)).rejects.toThrow(/credential/);
  const link = { url: 'https://example.org/', title: 'Example' };
  const file = { version: 1, name: 'Title', purpose: 'Test', provenance: 'manual', links: [link] };
  for (const invalid of [
    { version: 2 }, { links: [link, link] }, { links: [{ ...link, url: 'javascript:alert(1)' }] },
    { links: [{ ...link, id: 1 }] }, { inject: true }, { links: null }, { name: 5 }, { provenance: 'other' },
  ]) await expect(previewImport(JSON.stringify({ ...file, ...invalid }))).rejects.toThrow();
  expect(await db.shelves.count()).toBe(1);
});

it('keeps literal slashes distinct from nested folders through replacement and backup', async () => {
  const one = '<dl><dt><h3>Design/Research</h3><dl><dt><a href="https://one.test/">One</a></dl></dl>';
  const nested = '<dl><dt><h3>Design</h3><dl><dt><h3>Research</h3><dl><dt><a href="https://two.test/">Two</a></dl></dl></dl>';
  await commitImport(await previewImport(one + nested));
  const restored = parseBookmarksHtml(await backupHtml());
  expect(restored).toEqual(parseBookmarksHtml(one + nested));
  expect(restored[0].folderSegments).toEqual(['Design/Research']);
  expect(restored[1].folderSegments).toBeUndefined();
  const replacement = await previewImport(nested.replace('two.test', 'one.test').replace('Two', 'One') + nested, 'replace');
  expect(replacement.updated).toBe(1);
  await commitImport(replacement, true);
  expect(await backupHtml()).not.toContain('Design/Research');
});

it('retains imported provenance through rename, HTML export and undo', async () => {
  const file = {version: 1, name: 'Lab', purpose: 'Read', provenance: 'agent', links: [{title: 'One', url: urls[0]}]};
  await commitImport(await previewImport(JSON.stringify(file)));
  const [original] = await db.shelves.toArray();
  const renamed = await save(draft(original.bookmarkIds, {shelfId: original.id, name: 'Lab/Notes'}));
  const result = await exportShelf(original.id);
  expect(JSON.parse(result.json).provenance).toBe('agent');
  expect(parseBookmarksHtml(result.html)[0].folderSegments).toEqual(['Lab/Notes']);
  await undoShelf(renamed.revision);
  expect(JSON.parse((await exportShelf(original.id)).json)).toEqual(file);
});
