import { db as defaultDb, type ShelfDb, checkRevision, type Shelf } from '../db';
import { isSafeUrl } from '../import/normalizeUrl';

export { libraryRevision } from '../db';
export { exportShelf } from './portable';

export interface ShelfDraft {
  name: string;
  purpose: string;
  purposeEdited?: boolean;
  bookmarkIds: number[];
  shelfId?: string;
  baseRevision: number;
  source: 'manual' | 'agent';
  orderSource?: Shelf['orderSource'];
}

export function hasAutomaticPurpose(shelf: Pick<ShelfDraft, 'purpose' | 'purposeEdited' | 'orderSource'>) {
  return !!shelf.orderSource && !shelf.purposeEdited && shelf.purpose.startsWith('Reading order · ');
}

export interface Proposal {
  id: string;
  draft: ShelfDraft;
  digest: string;
}

// Only allow the actual in-memory snapshot produced for review. Agent-supplied
// objects, including serialized copies with a valid digest, cannot approve edits.
const proposals = new WeakMap<Proposal, ShelfDb>();

async function validate(draft: ShelfDraft, db: ShelfDb): Promise<Shelf | undefined> {
  const keys = ['name', 'purpose', 'purposeEdited', 'bookmarkIds', 'shelfId', 'baseRevision', 'source', 'orderSource'];
  if (Object.keys(draft).some(key => !keys.includes(key)) ||
      (draft.purposeEdited !== undefined && typeof draft.purposeEdited !== 'boolean') ||
      (draft.orderSource !== undefined && !['nano','rules','edited'].includes(draft.orderSource)) ||
      !['manual', 'agent'].includes(draft.source) ||
      (draft.shelfId !== undefined && (typeof draft.shelfId !== 'string' || !draft.shelfId))) {
    throw new Error('Unsupported shelf change.');
  }
  if (typeof draft.name !== 'string' || !draft.name.trim() || draft.name.length > 100 ||
      typeof draft.purpose !== 'string' || draft.purpose.length > 500) {
    throw new Error('Use a name of 1–100 characters and a purpose up to 500 characters.');
  }
  const ids = draft.bookmarkIds;
  if (!Array.isArray(ids) || !ids.length || ids.length > 100 ||
      ids.some(id => !Number.isSafeInteger(id) || id <= 0) || new Set(ids).size !== ids.length) {
    throw new Error('Choose 1–100 distinct saved links.');
  }
  await checkRevision(draft.baseRevision, db);
  const current = draft.shelfId ? await db.shelves.get(draft.shelfId) : undefined;
  if (draft.shelfId && !current) throw new Error('Shelf no longer exists.');
  const links = await db.bookmarks.bulkGet(ids);
  if (links.some(link => !link || !isSafeUrl(link.url))) throw new Error('A selected link is unavailable.');
  return current;
}

export async function createProposal(input: ShelfDraft, db = defaultDb): Promise<Proposal> {
  const draft = structuredClone(input);
  Object.freeze(draft.bookmarkIds);
  Object.freeze(draft);
  await db.transaction('r', db.state, db.shelves, db.bookmarks, async () => {
    await validate(draft, db);
  });
  const id = crypto.randomUUID();
  const data = new TextEncoder().encode(JSON.stringify([db.name, id, draft]));
  const hash = await crypto.subtle.digest('SHA-256', data);
  const digest = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
  const proposal = Object.freeze({ id, draft, digest });
  proposals.set(proposal, db);
  return proposal;
}

/** Called only from the review UI. Never register this function as a model tool. */
export async function approveProposal(proposal: Proposal): Promise<Shelf> {
  const db = proposals.get(proposal);
  if (!db) throw new Error('Review this shelf change before saving.');
  const { draft, id, digest } = proposal;
  const result = await db.transaction('rw', db.state, db.shelves, db.bookmarks, async () => {
    const previous = await validate(draft, db);
    const revision = draft.baseRevision + 1;
    const now = Date.now();
    const shelf: Shelf = {
      id: previous?.id ?? id, name: draft.name.trim(), purpose: draft.purpose.trim(),
      ...(draft.purposeEdited && { purposeEdited: true }),
      bookmarkIds: draft.bookmarkIds, source: draft.source, revision,
      ...(draft.orderSource && { orderSource: draft.orderSource }),
      ...(previous?.originalSource && { originalSource: previous.originalSource }),
      createdAt: previous?.createdAt ?? now, updatedAt: now,
    };
    if (previous) await db.shelves.put(shelf);
    else await db.shelves.add(shelf);
    await db.state.put({ id: 'library', revision, undo: { shelfId: shelf.id, previous, proposalId: id, digest } });
    return shelf;
  });
  proposals.delete(proposal);
  return result;
}

export async function undoShelf(revision: number, db = defaultDb): Promise<void> {
  await db.transaction('rw', db.state, db.shelves, async () => {
    const state = await db.state.get('library');
    if (!state?.undo || revision !== state.revision) throw new Error('That change can no longer be undone.');
    const { shelfId, previous } = state.undo;
    const current = await db.shelves.get(shelfId);
    if (current?.revision !== revision) throw new Error('Shelf has changed.');
    if (previous) await db.shelves.put({ ...previous, revision: revision + 1, updatedAt: Date.now() });
    else await db.shelves.delete(shelfId);
    await db.state.put({ id: 'library', revision: revision + 1 });
  });
}
