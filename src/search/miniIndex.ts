import MiniSearch from 'minisearch';
import type { Bookmark } from '../db';

export const MINI_SEARCH_OPTIONS = {
  prefix: true,
  fuzzy: 0.15,
  boost: {
    title: 2,
    domain: 1.5,
    folderPath: 1,
    tags: 1.6,
    url: 0.8,
  },
} as const;

const fields = ['title', 'domain', 'folderPath', 'url', 'tags'] as const;
let cachedIndex: MiniSearch<Bookmark> | null = null;
let indexed: Bookmark[] = [];

// Compare the actual snapshot to catch writes in a different tab, too.
export function getMiniIndex(bookmarks: Bookmark[]): MiniSearch<Bookmark> {
  if (cachedIndex && bookmarks.length === indexed.length && bookmarks.every((b, i) =>
    b.id === indexed[i].id && fields.every(field => b[field] === indexed[i][field]))) {
    return cachedIndex;
  }
  const mini = new MiniSearch<Bookmark>({ fields: [...fields], idField: 'id' });
  mini.addAll(bookmarks);
  cachedIndex = mini;
  indexed = bookmarks;
  return mini;
}

export function invalidateMiniIndex(): void {
  cachedIndex = null;
  indexed = [];
}
