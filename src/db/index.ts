import Dexie, { type EntityTable } from 'dexie';

export interface Bookmark {
  id?: number;
  url: string;
  title: string;
  domain: string;
  folderPath: string;
  folderSegments?: readonly string[];
  tags?: string;
  addDate: number | null;
  createdAt: number;
}

export interface Embedding {
  id?: number;
  bookmarkId: number;
  vector: number[];
  modelName: string;
  inputText?: string;
  createdAt: number;
}

export interface ImportRecord {
  importId?: number;
  status: 'pending' | 'success' | 'failure';
  counts: { added: number; skipped: number; failed: number };
  createdAt: number;
  error: string | null;
}

export interface Shelf {
  id: string;
  name: string;
  purpose: string;
  purposeEdited?: boolean;
  bookmarkIds: number[];
  source: 'manual' | 'agent' | 'import';
  orderSource?: 'nano' | 'rules' | 'edited';
  originalSource?: 'manual' | 'agent' | 'import';
  revision: number;
  createdAt: number;
  updatedAt: number;
}

// All library writes advance a single revision. Only the most recent edit is undoable.
interface Library {
  id: 'library';
  revision: number;
  undo?: { shelfId: string; previous?: Shelf; proposalId: string; digest: string };
}

export class ShelfDb extends Dexie {
  bookmarks!: EntityTable<Bookmark, 'id'>;
  embeddings!: EntityTable<Embedding, 'id'>;
  imports!: EntityTable<ImportRecord, 'importId'>;
  shelves!: EntityTable<Shelf, 'id'>;
  state!: EntityTable<Library, 'id'>;

  constructor(readonly sample: boolean) {
    super(sample ? 'ShelfEngine-sample' : 'ShelfEngine');
    this.version(1).stores({
      bookmarks: '++id, &url, folderPath, domain, addDate, createdAt',
      embeddings: '++id, &bookmarkId, modelName, createdAt',
      imports: '++importId, status, createdAt',
    });
    this.version(2).stores({
      shelves: 'id, updatedAt',
      state: 'id',
    });
  }
}

export const inExtension = globalThis.location?.protocol === 'chrome-extension:';
export const isSample = !inExtension && new URLSearchParams(globalThis.location?.search).get('library') !== 'private';
export const db = new ShelfDb(isSample);

export async function libraryRevision(database = db): Promise<number> {
  return (await database.state.get('library'))?.revision ?? 0;
}

export async function checkRevision(expected: number, database = db): Promise<void> {
  if ((await libraryRevision(database)) !== expected) {
    throw new Error('Your library changed. Review the latest links before saving.');
  }
}
