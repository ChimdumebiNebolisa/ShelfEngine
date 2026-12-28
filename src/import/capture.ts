import { db, libraryRevision } from '../db';
import { getDomain, normalizeUrl } from './normalizeUrl';

export function suggestedTags(title: string, url: string): string[] {
  const site = getDomain(url).replace(/^www\./, '').split('.')[0];
  const words = title.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}-]{3,28}/gu) ?? [];
  return [...new Set([...words.filter(w => !/^(with|from|your|this|that|using|into|about|https|www|official|page|home)$/.test(w)), site])]
    .filter(Boolean).slice(0, 4);
}

export function tagsFrom(text: string) {
  const parts = [...new Set(text.split(',').map(v => v.trim().toLowerCase()).filter(Boolean))];
  if (parts.length > 8 || parts.some(t => t.length > 32 || /[\u0000-\u001f]/.test(t))) {
    throw new Error('Use up to eight tags of 32 characters each.');
  }
  return parts.join(', ');
}

// An exact match is an update only when the popup showed exactly that row.
export async function captureLink(url: string, title: string, input: string, revision: number, existing?: number) {
  normalizeUrl(url);
  title = title.trim();
  if (!title || title.length > 500 || url.length > 8192) throw new Error('Check the title and address.');
  const tags = tagsFrom(input);
  return db.transaction('rw', db.bookmarks, db.embeddings, db.state, async () => {
    const old = await db.bookmarks.where('url').equals(url).first();
    if (await libraryRevision() !== revision || old?.id !== existing) throw new Error('The library changed. Reopen the popup to review this page.');
    if (old && old.tags === tags && old.title === title) return old.id!;
    const now = Date.now();
    const item = old ?? { url, domain: getDomain(url), folderPath: 'Captured', createdAt: now, addDate: Math.floor(now / 1000) };
    const key = (await db.bookmarks.put({ ...item, title, tags }))!;
    if (old) await db.embeddings.where('bookmarkId').equals(key).delete();
    await db.state.put({ id: 'library', revision: revision + 1 });
    return key;
  });
}
