import { db as defaultDb, checkRevision, type ShelfDb, libraryRevision, type Bookmark } from '../db';
import { invalidateMiniIndex } from '../search/miniIndex';
import { parseShelf } from '../shelves/portable';
import { backupHeader, buildBookmarksHtml } from './exportBookmarks';
import { getDomain, isSafeUrl } from './normalizeUrl';
import { importLimit, parseBookmarksHtml, readLargeBackup, type ParsedBookmark } from './parseBookmarksHtml';

export type ImportMode = 'merge' | 'replace';

type ReviewRow = {
  bookmark: Bookmark;
  action: 'New' | 'Saved' | 'Duplicate' | 'Update' | 'Remove';
  alternative?: ParsedBookmark;
};

export interface ImportPreview {
  mode: ImportMode;
  added: number;
  updated: number;
  skipped: number;
  failed: number;
  removed: number;
  conflicts: number;
  existing: number;
  duplicates: number;
  unsupported: number;
  malformed: number;
  review: ReviewRow[];
  shelfName?: string;
  shelfPurpose?: string;
  provenance?: string;
  blocked?: string;
  bookmarks: Bookmark[];
}

interface Plan {
  db: ShelfDb;
  revision: number;
  removeIds: number[];
  shelf?: { name: string; purpose: string; urls: string[]; provenance: ReturnType<typeof parseShelf>['provenance'] };
}

// Commit only an immutable, displayed preview. Closing it needs no cleanup or writes.
const plans = new WeakMap<ImportPreview, Plan>();

function uniqueName(name: string, existing: string[]): string {
  let candidate = name;
  for (let n = 2; existing.includes(candidate); n++) {
    const suffix = ' (' + n + ')';
    candidate = name.slice(0, 100 - suffix.length) + suffix;
  }
  return candidate;
}

export async function previewImport(input: string | File, mode: ImportMode = 'merge', db = defaultDb): Promise<ImportPreview> {
  if (mode !== 'merge' && mode !== 'replace') throw new Error('Invalid import mode.');
  if (typeof input !== 'string') {
    if (!/\.(html?|json)$/i.test(input.name)) throw new Error('Choose a browser HTML export or a ShelfEngine shelf JSON file.');
    const json = /\.json$/i.test(input.name);
    if (json && input.size > importLimit) throw new Error('Choose a file no larger than 12 MB.');
    // The browser HTML parser silently closes truncated lists. Validate our own files at every size.
    if (!json && (input.size > importLimit || await input.slice(0, backupHeader.length).text() === backupHeader)) {
      return previewRows(db, await readLargeBackup(input), mode);
    }
    const text = await input.text();
    if (json && !text.trimStart().startsWith('{')) throw new Error('Invalid shelf file. Choose a ShelfEngine JSON export.');
    input = text;
  }
  const text = input;
  if (text.length > 16 * 1024 * 1024) return previewRows(db, await readLargeBackup(new Blob([text])), mode);
  const trimmed = text.trimStart();
  let shelf;
  try { if (trimmed.startsWith('{') || trimmed.startsWith('[')) shelf = parseShelf(trimmed); }
  catch (e) {
    if (e instanceof SyntaxError) throw new Error('Invalid JSON. Choose a ShelfEngine shelf export.');
    throw e;
  }
  if (shelf && mode !== 'merge') throw new Error('Use Merge to import a shelf.');
  const rows: ParsedBookmark[] = shelf
    ? shelf.links.map(link => ({ ...link, folderPath: '', addDate: null }))
    : parseBookmarksHtml(text);
  return previewRows(db, rows, mode, shelf);
}

export function previewSnapshot(rows: ParsedBookmark[], db = defaultDb) {
  return previewRows(db, rows, 'merge');
}

async function previewRows(db: ShelfDb, rows: ParsedBookmark[], mode: ImportMode, shelf?: ReturnType<typeof parseShelf>) {
  const [current, shelves, revision] = await db.transaction('r', db.bookmarks, db.shelves, db.state,
    async () => Promise.all([db.bookmarks.toArray(), db.shelves.toArray(), libraryRevision(db)]));
  const existing = new Map(current.map(item => [item.url, item]));
  const seen = new Map<string, Bookmark>();
  const preview: ImportPreview = {
    mode, added: 0, updated: 0, skipped: 0, failed: 0, removed: 0, conflicts: 0, bookmarks: [],
    existing: 0, duplicates: 0, unsupported: 0, malformed: 0, review: [],
  };
  const createdAt = Date.now();

  for (const row of rows) {
    if (!isSafeUrl(row.url)) {
      preview.failed++;
      const scheme = /^([a-z][a-z\d+.\-]*):/i.exec(row.url)?.[1];
      if (scheme && !/^https?$/i.test(scheme)) preview.unsupported++;
      else preview.malformed++;
      continue;
    }
    const duplicate = seen.get(row.url);
    const old = duplicate ?? existing.get(row.url);
    const conflict = old && (row.title !== old.title ||
      (!shelf && (row.folderPath !== old.folderPath || row.addDate !== old.addDate ||
        JSON.stringify(row.folderSegments) !== JSON.stringify(old.folderSegments) ||
        (row.tags != null && row.tags !== old.tags))));
    if (conflict) preview.conflicts++;
    if (old && (duplicate || mode === 'merge' || !conflict)) {
      seen.set(row.url, old);
      preview.skipped++;
      if (duplicate) preview.duplicates++;
      else preview.existing++;
      preview.review.push(Object.freeze({
        bookmark: Object.freeze(old), action: duplicate ? 'Duplicate' : 'Saved',
        alternative: conflict ? Object.freeze(row) : undefined,
      }));
      continue;
    }
    const item: Bookmark = {
      ...(old?.tags ? { tags: old.tags } : {}),
      ...row, domain: getDomain(row.url), createdAt: old?.createdAt ?? createdAt,
      ...(old ? { id: old.id } : {}),
    };
    seen.set(item.url, item);
    preview.bookmarks.push(Object.freeze(item));
    preview.review.push(Object.freeze({
      bookmark: item, action: old ? 'Update' : 'New', alternative: old && Object.freeze(old),
    }));
    if (old) preview.updated++;
    else preview.added++;
  }

  const plan: Plan = { db, revision, removeIds: [] };
  if (!seen.size) {
    preview.blocked = 'No valid HTTP or HTTPS bookmarks found.';
  } else if (mode === 'replace') {
    const missing = current.filter(item => !seen.has(item.url));
    plan.removeIds = missing.map(item => item.id!);
    preview.removed = missing.length;
    for (const bookmark of missing) preview.review.push(Object.freeze({ bookmark: Object.freeze(bookmark), action: 'Remove' }));
    const referenced = new Set(shelves.flatMap(entry => entry.bookmarkIds));
    if (preview.failed) preview.blocked = 'Replace requires a valid file. Merge to skip invalid links.';
    else if (plan.removeIds.some(id => referenced.has(id))) {
      preview.blocked = 'Replace would remove saved shelf links. Use Merge instead.';
    }
  } else if (shelf) {
    preview.shelfName = uniqueName(shelf.name.trim(), shelves.map(item => item.name));
    preview.shelfPurpose = shelf.purpose;
    preview.provenance = shelf.provenance;
    plan.shelf = { name: preview.shelfName, purpose: shelf.purpose, provenance: shelf.provenance, urls: shelf.links.map(link => link.url) };
  }
  Object.freeze(preview.bookmarks);
  Object.freeze(preview.review);
  plans.set(preview, plan);
  return Object.freeze(preview);
}

export async function commitImport(preview: ImportPreview, confirmReplace = false): Promise<void> {
  const plan = plans.get(preview);
  if (!plan || preview.blocked) throw new Error(preview.blocked ?? 'Preview the import again.');
  if (preview.mode === 'replace' && confirmReplace !== true) throw new Error('Confirm replacement first.');

  const { db } = plan;
  await db.transaction('rw', [db.bookmarks, db.embeddings, db.imports, db.shelves, db.state], async () => {
    await checkRevision(plan.revision, db);
    if (!plan.shelf && !preview.bookmarks.length && !plan.removeIds.length) return;
    if (preview.mode === 'replace') {
      const affected = [...plan.removeIds, ...preview.bookmarks.flatMap(b => b.id == null ? [] : [b.id])];
      await db.embeddings.where('bookmarkId').anyOf(affected).delete();
      await db.bookmarks.bulkDelete(plan.removeIds);
    }
    await db.bookmarks.bulkPut(preview.bookmarks);
    const revision = plan.revision + 1;
    const now = Date.now();
    if (plan.shelf) {
      const { name, purpose, urls } = plan.shelf;
      const saved = await db.bookmarks.where('url').anyOf(urls).toArray();
      const ids = new Map(saved.map(item => [item.url, item.id!]));
      if (ids.size !== urls.length) throw new Error('Missing shelf links.');
      await db.shelves.add({
        id: crypto.randomUUID(), name, purpose, bookmarkIds: urls.map(url => ids.get(url)!),
        source: 'import', originalSource: plan.shelf.provenance, revision, createdAt: now, updatedAt: now,
      });
    }
    const { added, skipped, failed } = preview;
    await db.imports.add({
      status: 'success', counts: { added, skipped, failed }, createdAt: now, error: null,
    });
    await db.state.put({ id: 'library', revision });
  });
  plans.delete(preview);
  invalidateMiniIndex();
}

export async function backupHtml(db = defaultDb): Promise<string> {
  const books = await db.bookmarks.toArray();
  const html = buildBookmarksHtml(books);
  const file = new Blob([html]);
  if (file.size > importLimit && (await readLargeBackup(file)).length !== books.length) {
    throw new Error('Unable to verify the full backup. Keep your current library.');
  }
  return html;
}

export async function ensureSample(html: string, db = defaultDb): Promise<void> {
  if (!db.sample || (await db.bookmarks.count())) return;
  const preview = await previewImport(html, 'merge', db);
  try {
    if (!(await db.bookmarks.count())) await commitImport(preview);
  } catch (error) {
    // Another tab (or a concurrent startup) may have finished seeding first.
    if (!(await db.bookmarks.count())) throw error;
  }
}
