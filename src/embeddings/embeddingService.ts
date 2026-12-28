import { db as defaultDb, type Bookmark, type Embedding } from '../db';
import { isSafeUrl } from '../import/normalizeUrl';
import { MODEL_VERSION, DIMENSIONS } from './model';

const BATCH_SIZE = 16;
const UNAVAILABLE = 'Local model unavailable. Check your connection and retry. Text search still works.';

export function embeddingText(b: Bookmark): string {
  return [b.title, b.domain, b.folderPath, b.tags].filter(Boolean).join(' | ');
}

export type IndexingProgress = {
  done: number;
  total: number;
  error: string | null;
};

function validVector(value: unknown): value is number[] {
  return Array.isArray(value) && value.length === DIMENSIONS && value.every(Number.isFinite);
}

export function isCurrentEmbedding(e: Embedding, bookmark?: Bookmark): boolean {
  return !!bookmark && e.modelName === MODEL_VERSION && e.inputText === embeddingText(bookmark)
    && validVector(e.vector);
}

function newWorker(): Worker {
  return new Worker(new URL('../workers/embedding.worker.ts', import.meta.url), { type: 'module' });
}

// Callers serialize work per worker. Failed or cancelled workers are discarded.
function embed(worker: Worker, texts: string[], timeout: number, signal?: AbortSignal): Promise<number[][]> {
  signal?.throwIfAborted();
  let timer: ReturnType<typeof setTimeout>;
  let abort: () => void;
  return new Promise<number[][]>((resolve, reject) => {
    const fail = () => reject(new Error(UNAVAILABLE));
    abort = () => reject(signal?.reason);
    timer = setTimeout(fail, timeout);
    signal?.addEventListener('abort', abort, { once: true });
    worker.onerror = worker.onmessageerror = fail;
    worker.onmessage = ({ data }) => {
      const vectors = data?.vectors;
      if (Array.isArray(vectors) && vectors.length === texts.length && vectors.every(validVector)) {
        resolve(vectors);
      } else fail();
    };
    worker.postMessage({ texts });
  }).finally(() => {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
    worker.onmessage = worker.onmessageerror = worker.onerror = null;
  });
}

async function saveBatch(batch: Bookmark[], vectors: number[][], signal?: AbortSignal, db = defaultDb) {
  await db.transaction('rw', db.bookmarks, db.embeddings, async () => {
    const ids = batch.map(b => b.id!);
    const current = await db.bookmarks.bulkGet(ids);
    const existing = await db.embeddings.where('bookmarkId').anyOf(ids).toArray();
    const keys = new Map(existing.map(e => [e.bookmarkId, e.id]));
    const updates = batch.map((b, i) => {
      const inputText = embeddingText(b);
      const row = current[i];
      if (!row || row.url !== b.url || inputText !== embeddingText(row)) {
        throw new Error('Library changed while indexing. Retry to continue.');
      }
      return { id: keys.get(b.id!), bookmarkId: b.id!, vector: vectors[i],
        modelName: MODEL_VERSION, createdAt: Date.now(), inputText };
    });
    signal?.throwIfAborted();
    await db.embeddings.bulkPut(updates);
    signal?.throwIfAborted();
  });
}

async function indexStatus(db = defaultDb) {
  const [rows, existing] = await Promise.all([db.bookmarks.toArray(), db.embeddings.toArray()]);
  const bookmarks = rows.filter(b => b.id != null && isSafeUrl(b.url));
  const byId = new Map(existing.map(e => [e.bookmarkId, e]));
  const pending = bookmarks.filter(b => {
    const e = byId.get(b.id!);
    return !e || !isCurrentEmbedding(e, b);
  });
  return { total: bookmarks.length, pending };
}

export async function getEmbeddingStats(db = defaultDb): Promise<{ total: number; withEmbedding: number }> {
  const { total, pending } = await indexStatus(db);
  return { total, withEmbedding: total - pending.length };
}

export async function buildIndex(onProgress?: (p: IndexingProgress) => void, signal?: AbortSignal, db = defaultDb):
  Promise<{ indexed: number; error: string | null }> {
  let total = 0;
  let pending: Bookmark[] = [];
  let indexed = 0;
  let worker: Worker | undefined;
  const progress = (error: string | null) => onProgress?.({ done: total - pending.length + indexed, total, error });
  try {
    signal?.throwIfAborted();
    ({ total, pending } = await indexStatus(db));
    signal?.throwIfAborted();
    progress(null);
    if (pending.length) worker = newWorker();
    while (indexed < pending.length) {
      const batch = pending.slice(indexed, indexed + BATCH_SIZE);
      // Different URLs can have identical model input. Keep each bookmark and
      // its own transaction checks, but infer the repeated text just once.
      const texts = batch.map(embeddingText);
      const unique = [...new Set(texts)];
      const vectors = await embed(worker!, unique, 90_000, signal);
      await saveBatch(batch, texts.map(text => vectors[unique.indexOf(text)]), signal, db);
      indexed += batch.length;
      progress(null);
    }
    return { indexed, error: null };
  } catch (err) {
    const error = signal?.aborted ? 'Indexing cancelled. Retry to continue.' :
      err instanceof Error && err.message.startsWith('Library changed') ? err.message : UNAVAILABLE;
    progress(error);
    return { indexed, error };
  } finally {
    worker?.terminate();
  }
}

// Query inference stays warm across searches. Serialize requests so responses cannot cross.
let queryWorker: Worker | undefined;
let tail = Promise.resolve();
const cache = new Map<string, number[]>();

export async function embedQuery(text: string, signal?: AbortSignal): Promise<number[]> {
  signal?.throwIfAborted();
  const key = text.trim().toLowerCase();
  const cached = cache.get(key);
  if (cached) return cached;
  const task = tail.then(async () => {
    signal?.throwIfAborted();
    try {
      queryWorker ??= newWorker();
      const [vector] = await embed(queryWorker, [text], 12_000, signal);
      if (cache.size >= 50) cache.delete(cache.keys().next().value!);
      cache.set(key, vector);
      return vector;
    } catch (err) {
      queryWorker?.terminate();
      queryWorker = undefined;
      throw err;
    }
  });
  tail = task.then(() => {}, () => {});
  return task;
}

export async function embedSingleBookmark(bookmark: Bookmark & { id: number }): Promise<void> {
  if (isSafeUrl(bookmark.url)) await saveBatch([bookmark], [await embedQuery(embeddingText(bookmark))]);
}
