import MiniSearch from 'minisearch';
import type { Bookmark } from '../db';

export const MINI_SEARCH_OPTIONS = {
  prefix: true,
  fuzzy: 0.15,
  processTerm: (term: string) => term.toLowerCase(),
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

// Index the saved spelling. On the fallback pass, look up word variants
// exactly so MiniSearch can attribute hits to the original metadata.
function termProcessor() {
  const accented = new Map<string, Set<string>>();
  return (term: string, field?: string) => {
    const token = term.toLowerCase();
    if (field) {
      if (/[^\x00-\x7F]/.test(token)) {
        const folded = token.normalize('NFD').replace(/\p{M}/gu, '');
        if (folded !== token) {
          if (!accented.has(folded)) accented.set(folded, new Set());
          accented.get(folded)!.add(token);
        }
      }
      return token;
    }
    const variants = [token, ...(accented.get(token) ?? [])];
    const suffix = /^[a-z]{4,}?(ies|ied|ing|ed|ly|s)$/.exec(token)?.[1];
    if (suffix) {
      const base = token.slice(0, -suffix.length);
      const stems = suffix === 'ies' || suffix === 'ied' ? [base + 'y'] :
        suffix === 'ing' || suffix === 'ed' ? [base, base + 'e', base.replace(/(.)\1$/, '$1')] : [base];
      variants.push(...stems);
    }
    return [...new Set(variants)];
  };
}

// Compare the actual snapshot to catch writes in a different tab, too.
export function getMiniIndex(bookmarks: Bookmark[]): MiniSearch<Bookmark> {
  if (cachedIndex && bookmarks === indexed) return cachedIndex;
  if (cachedIndex && bookmarks.length === indexed.length && bookmarks.every((b, i) =>
    b.id === indexed[i].id && fields.every(field => b[field] === indexed[i][field]))) {
    return cachedIndex;
  }
  const mini = new MiniSearch<Bookmark>({ fields: [...fields], idField: 'id', processTerm: termProcessor() });
  mini.addAll(bookmarks);
  cachedIndex = mini;
  indexed = bookmarks;
  return mini;
}

export function invalidateMiniIndex(): void {
  cachedIndex = null;
  indexed = [];
}
