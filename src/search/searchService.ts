import Dexie from 'dexie';
import { db as defaultDb, type ShelfDb, libraryRevision, type Bookmark, type Embedding } from '../db';
import { embedQuery, isCurrentEmbedding } from '../embeddings/embeddingService';
import { isSafeUrl } from '../import/normalizeUrl';
import { parseQuery, type ParsedQuery } from './queryParse';
import { getMiniIndex, invalidateMiniIndex, MINI_SEARCH_OPTIONS } from './miniIndex';
import { cosineSimilarity, isJunkTitle, isRecent } from './retrieval';

export type { ParsedQuery } from './queryParse';
export type DateRangeFilter = 'any' | '7d' | '30d';

export interface SearchFilters {
  folder?: string;
  domain?: string;
  dateRange?: DateRangeFilter;
}

export type WhyMatchedReason =
  | { type: 'semantic' }
  | { type: 'keyword'; field: 'title' | 'folder' | 'site' | 'URL' | 'tag'; terms: string[] }
  | { type: 'phrase'; phrase: string };

export type MatchTier = 'strong' | 'related';

export interface SearchResult {
  bookmark: Bookmark;
  score: number;
  whyMatched: string;
  reasons: WhyMatchedReason[];
  matchedTerms?: string[];
  matchTier?: MatchTier;
}

export interface SearchOptions {
  db?: ShelfDb;
  onLexical?: (rows: SearchResult[]) => void;
  onFallback?: (message: string) => void;
  lexicalOnly?: boolean;
  signal?: AbortSignal;
  limit?: number;
}

// Scope cached results to the originating database. Check the persisted revision even if a
// second window's change notification has not arrived yet.
interface Snapshot {
  db: ShelfDb;
  revision: number;
  books: Bookmark[];
  vectors?: Promise<Embedding[]>;
}

let current: Snapshot | undefined;
let generation = 0;

function discardSnapshot() {
  generation++;
  current = undefined;
  invalidateMiniIndex();
}

defaultDb.on('close', discardSnapshot);
Dexie.on('storagemutated', parts => {
  const db = current?.db;
  if (!db) return;
  const keys = Object.keys(parts);
  if (keys.some(key => key.startsWith('idb://' + db.name + '/bookmarks/'))) discardSnapshot();
  else if (current && keys.some(key => key.startsWith('idb://' + db.name + '/embeddings/'))) {
    current.vectors = undefined;
  }
});

async function snapshot(db = defaultDb): Promise<Snapshot> {
  const revision = await libraryRevision(db);
  if (current?.db === db && current.revision === revision && !Dexie.currentTransaction) return current;
  const version = generation;
  const books = (await db.bookmarks.toArray()).filter(b => b.id != null && isSafeUrl(b.url));
  const next = { db, revision, books };
  if (version === generation && !Dexie.currentTransaction) current = next;
  return next;
}

async function vectorsFor(source: Snapshot) {
  if (source.vectors) return source.vectors;
  const byId = new Map(source.books.map(b => [b.id!, b]));
  const pending = source.db.embeddings.toArray().then(rows =>
    rows.filter(e => isCurrentEmbedding(e, byId.get(e.bookmarkId))));
  source.vectors = pending;
  try {
    return await pending;
  } catch (error) {
    if (source.vectors === pending) source.vectors = undefined;
    throw error;
  }
}

function word(value: string) {
  const literal = value.replace(/[.*+?^{}$()|[\]\\]/g, '\\$&');
  return new RegExp('(?:^|[^\\p{L}\\p{M}\\p{N}_])' + literal + '(?:$|[^\\p{L}\\p{M}\\p{N}_])', 'iu');
}

// Filter once before either path is ranked. Explicit controls and operators intersect.
function predicate(parsed: ParsedQuery, ui: SearchFilters) {
  const now = Math.floor(Date.now() / 1000);
  const days = ui.dateRange === '7d' ? 7 : ui.dateRange === '30d' ? 30 : 0;
  const phrases = parsed.phrases.map(word);
  const excluded = parsed.excludeTerms.map(word);
  const groups = parsed.orGroups.map(group => group.map(word));
  return (b: Bookmark) => {
    if (ui.domain && b.domain !== ui.domain) return false;
    if (ui.folder && b.folderPath !== ui.folder) return false;
    if (parsed.domain && b.domain.toLowerCase() !== parsed.domain) return false;
    if (parsed.folder && b.folderPath.toLowerCase() !== parsed.folder) return false;
    if (days && (b.addDate == null || b.addDate < now - days * 86400 || b.addDate > now)) return false;
    if (!excluded.length && !groups.length && !parsed.phrases.length) return true;
    const fields = [b.title, b.domain, b.folderPath, b.url, b.tags ?? ''];
    const matches = (re: RegExp) => fields.some(field => re.test(field));
    if (excluded.some(matches)) return false;
    if (groups.length) return groups.some(group => group.every(matches));
    return phrases.every(matches);
  };
}

const labels = { title: 'title', tags: 'tag', folderPath: 'folder', domain: 'site', url: 'URL' } as const;

// MiniSearch reports actual matching terms (including prefix and spelling expansions).
function explain(bookmark: Bookmark, match: Record<string, string[]>, score: number): SearchResult {
  const reasons: WhyMatchedReason[] = [];
  const evidence: string[] = [];
  for (const [field, label] of Object.entries(labels)) {
    const terms = Object.keys(match).filter(term => match[term].includes(field)).slice(0, 3);
    if (!terms.length) continue;
    reasons.push({ type: 'keyword', field: label, terms });
    evidence.push(label + ' · ' + terms.join(', '));
    if (evidence.length === 2) break;
  }
  return { bookmark: { ...bookmark }, score, whyMatched: evidence.join(' / '), reasons,
    matchedTerms: Object.keys(match), matchTier: 'strong' };
}

function lexicalHits(all: Bookmark[], allowed: Map<number, Bookmark>, parsed: ParsedQuery) {
  const mini = getMiniIndex(all);
  const words = parsed.terms.filter(term => !/^(a|an|the|it|in|on|my|to|about|i|for|of|with|how|and|is|at|from)$/.test(term));
  const text = [...words, ...parsed.phrases].join(' ') || parsed.searchText;
  let raw = mini.search(text, MINI_SEARCH_OPTIONS).filter(hit => allowed.has(hit.id));
  if (!raw.length && allowed.size) {
    // Never let a guessed stem displace a direct hit or itself expand fuzzily.
    raw = mini.search(text, { boost: MINI_SEARCH_OPTIONS.boost }).filter(hit => allowed.has(hit.id));
  }
  const max = raw[0]?.score || 1;
  const results = new Map<number, SearchResult>();
  for (const hit of raw) {
    const b = allowed.get(hit.id)!;
    const exact = b.title.toLowerCase() === parsed.searchText;
    const recent = parsed.terms.length <= 2 && isRecent(b);
    const score = 0.48 * hit.score / max + (exact ? 0.6 : 0) +
      (recent ? 0.02 : 0) - (isJunkTitle(b.title) ? 0.1 : 0);
    results.set(hit.id, explain(b, hit.match, score));
  }
  return results;
}

function ranked(results: Map<number, SearchResult>, limit: number) {
  return [...results.values()].sort((a, b) => b.score - a.score).slice(0, limit);
}

export async function search(
  query: string,
  filters: SearchFilters = {},
  options: SearchOptions = {}
): Promise<SearchResult[]> {
  const { signal, onLexical, onFallback, lexicalOnly } = options;
  signal?.throwIfAborted();
  const parsed = parseQuery(query);
  const source = await snapshot(options.db);
  const all = source.books;
  signal?.throwIfAborted();
  const candidates = all.filter(predicate(parsed, filters));
  if (!parsed.searchText) {
    const date = (b: Bookmark) => b.addDate ?? b.createdAt / 1000;
    const rows = candidates.sort((a, b) => date(b) - date(a)).slice(0, options.limit).map(bookmark => ({
      bookmark: { ...bookmark }, score: 1, whyMatched: 'Saved in ' + (bookmark.folderPath || bookmark.domain), reasons: [],
    }));
    onLexical?.(rows);
    return rows;
  }

  const limit = options.limit ?? 10;
  const byId = new Map(candidates.map(b => [b.id!, b]));
  const results = lexicalHits(all, byId, parsed);
  const lexical = ranked(results, limit);
  onLexical?.(lexical);
  signal?.throwIfAborted();
  if (!candidates.length || lexicalOnly) return lexical;

  try {
    const embeddings = (await vectorsFor(source)).filter(e => byId.has(e.bookmarkId));
    signal?.throwIfAborted();
    if (!embeddings.length) return lexical;
    const vector = await embedQuery(parsed.searchText, signal);
    signal?.throwIfAborted();
    for (const { bookmarkId, vector: saved } of embeddings) {
      const similarity = cosineSimilarity(vector, saved);
      if (!Number.isFinite(similarity) || similarity <= 0) continue;
      const hit = results.get(bookmarkId);
      if (hit) {
        results.set(bookmarkId, { ...hit, score: hit.score + 0.52 * similarity });
      } else if (similarity >= 0.32) {
        results.set(bookmarkId, {
          bookmark: { ...byId.get(bookmarkId)! }, score: 0.52 * similarity,
          reasons: [{ type: 'semantic' }], matchTier: 'related',
          whyMatched: 'Related by meaning · saved metadata',
        });
      }
    }
    return ranked(results, limit);
  } catch {
    signal?.throwIfAborted();
    onFallback?.('Meaning search unavailable. Showing text matches.');
    return lexical;
  }
}

export async function getFilterOptions(): Promise<{ folders: string[]; domains: string[] }> {
  const { books: bookmarks } = await snapshot();
  const folders = [...new Set(bookmarks.map(b => b.folderPath).filter(Boolean))].sort();
  const domains = [...new Set(bookmarks.map(b => b.domain).filter(Boolean))].sort();
  return { folders, domains };
}
