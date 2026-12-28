import type { Bookmark } from './db';
import { isSafeUrl } from './import/normalizeUrl';

export type Link = Bookmark & { id: number };
export function usable(b: Bookmark): b is Link {
  return Number.isSafeInteger(b.id) && isSafeUrl(b.url) && !!b.title.trim();
}

// Candidate groups only. Never rewrite a source URL or merge saved records.
export function duplicateGroups(books: Bookmark[]) {
  const groups = new Map<string, Link[]>();
  for (const book of books.filter(usable)) {
    const url = new URL(book.url);
    url.hash = '';
    for (const key of [...url.searchParams.keys()]) {
      if (/^(utm_(source|medium|campaign|term|content|id)|fbclid|gclid)$/i.test(key)) url.searchParams.delete(key);
    }
    url.search = url.searchParams.toString();
    const list = groups.get(url.href) ?? [];
    list.push(book);
    groups.set(url.href, list);
  }
  return [...groups.values()].filter(group => group.length > 1);
}

export const roles = ['Overview', 'Concepts', 'Practice', 'Verification', 'Reference'] as const;
type Role = typeof roles[number];
export interface Reading { book: Link; role: Role }

function role(book: Link): Role {
  const text = book.title;
  if (/intro|start|overview|fundamental|beginner|basics/i.test(text)) return 'Overview';
  if (/test|checker|checklist|validat|conformance|audit/i.test(text)) return 'Verification';
  if (/tutorial|how to|workshop|exercise|build|example|implement|guide/i.test(text)) return 'Practice';
  if (/docs|specification|api|reference|manual/i.test(text)) return 'Reference';
  return 'Concepts';
}

export function readingOrder(books: Link[]): Reading[] {
  return books.map(book => ({ book, role: role(book) }))
    .sort((a, b) => roles.indexOf(a.role) - roles.indexOf(b.role));
}

// Refinements can only narrow or reorder the current list. A new search resets it.
export function refine(list: Reading[], request: string) {
  const input = request.trim().toLowerCase();
  if (input === 'reverse') return [...list].reverse();
  const count = /^(?:first|top|limit(?: to)?|only) (\d{1,2})$/.exec(input);
  if (count && Number(count[1]) > 0) return list.slice(0, Number(count[1]));
  const match = /^(only|exclude|skip|without|remove) (.+)$/.exec(input);
  if (!match) throw new Error('Use “only” or “exclude” with a word or site, “first 3” or “reverse”.');
  const parts = match[2].trim().split(/\s+/);
  return list.filter(({book, role}) => {
    const text = [book.title, book.folderPath, book.domain, book.tags, role].join(' ').toLowerCase();
    return parts.every(p => text.includes(p)) === (match[1] === 'only');
  });
}

export function connections(list: Pick<Reading, 'book'>[]) {
  const words = new Map<string, number[]>();
  list.forEach(({ book }, i) => {
    const terms = (book.title + ' ' + (book.tags || '')).toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) || [];
    for (const word of new Set<string>(terms)) {
      if (/^(this|that|your|from|with|about|into|using|what|when|where|have|which|more|under|over|without)$/.test(word)) continue;
      const indexes = words.get(word) ?? [];
      indexes.push(i + 1);
      words.set(word, indexes);
    }
  });
  return [...words].filter(([, indexes]) => indexes.length > 1).sort((a, b) => b[1].length - a[1].length).slice(0, 3);
}

export function purposeFor(items: Reading[]) {
  const stages: string[] = [];
  for (const item of items) if (item.role !== stages[stages.length - 1]) stages.push(item.role);
  const terms = connections(items).map(([word]) => word).join(', ');
  return ('Reading order · ' + stages.join(' → ') + (terms ? '. Shared terms · ' + terms : '')).slice(0, 500);
}
