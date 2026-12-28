import { ArrowDown, ArrowUp, Download, X } from 'lucide-react';
import { useState } from 'react';
import type { ShelfDraft } from '../shelves';
import type { Bookmark, Shelf } from '../db';
import Dialog, { download } from './Dialog';

interface ReviewProps {
  draft: ShelfDraft;
  books: Map<number, Bookmark>;
  shelves: Shelf[];
  locked: boolean;
  busy: boolean;
  error: string;
  change: (draft: ShelfDraft) => void;
  approve: () => void;
  cancel: () => void;
}

export function Review({ draft, books, shelves, change, approve, cancel, busy, locked, error }: ReviewProps) {
  const { name, purpose, bookmarkIds: ids, shelfId, source } = draft;
  const original = shelves.find(s => s.id === shelfId);
  const removed = original?.bookmarkIds.filter(id => !ids.includes(id)) ?? [];
  const [initialPurpose] = useState(purpose);
  const [customPurpose, customize] = useState(false);
  function reorder(bookmarkIds: number[]) {
    const automatic = !customPurpose && initialPurpose.startsWith('Reading order · ');
    change({ ...draft, bookmarkIds, purpose: automatic ? '' : purpose });
  }
  function move(from: number, to: number) {
    const bookmarkIds = ids.slice();
    bookmarkIds.splice(to, 0, ...bookmarkIds.splice(from, 1));
    reorder(bookmarkIds);
  }
  return <Dialog title={original ? 'Review changes' : 'Review new shelf'} close={cancel}>
    <p>{source === 'agent' ? 'Agent suggestion' : 'Your selection'} · {ids.length} {ids.length === 1 ? 'link' : 'links'} in order. Original bookmarks stay in place.</p>
    {locked && <p>Save to the sample library on {location.origin}</p>}
    <fieldset disabled={locked || busy}>
      {!locked && !original && !!shelves.length && <label>Destination
        <select value="" onChange={e => {
          const target = shelves.find(s => s.id === e.target.value);
          if (target) change({ ...draft, shelfId: target.id, name: target.name,
            purpose: target.purpose.startsWith('Reading order · ') ? '' : target.purpose,
            bookmarkIds: [...new Set([...target.bookmarkIds, ...ids])] });
        }}>
          <option value="">New shelf</option>{shelves.map(s => <option key={s.id} value={s.id}>Add to {s.name}</option>)}
        </select>
      </label>}
      <label>Shelf name<input value={name} maxLength={100} placeholder="Give this shelf a name" onChange={e => change({ ...draft, name: e.target.value })} /></label>
      <label>Purpose<input value={purpose} maxLength={500} placeholder="What will you use it for?" onChange={e => { customize(true); change({ ...draft, purpose: e.target.value }); }} /></label>
    </fieldset>
    <ol className="review">
      {ids.map((id, i) => {
        const link = books.get(id);
        return <li key={id}>
          <span className="ordinal">{i + 1}</span>
          <div className="grow">
            <strong>{link?.title || 'Missing link'}</strong>
            <small>{original?.bookmarkIds.includes(id) ? 'Keep' : 'Add'} · {link?.domain} · {link?.folderPath || 'Unfiled'}</small>
            <details><summary>Address</summary>{link?.url}</details>
          </div>
          {!locked && <div className="group">
            <button aria-label={'Move up ' + link?.title} disabled={busy || i === 0} onClick={() => move(i, i - 1)}><ArrowUp /></button>
            <button aria-label={'Move down ' + link?.title} disabled={busy || i === ids.length - 1} onClick={() => move(i, i + 1)}><ArrowDown /></button>
            <button aria-label={'Remove ' + link?.title} disabled={busy} onClick={() => reorder(ids.filter(v => v !== id))}><X /></button>
          </div>}
        </li>;
      })}
    </ol>
    {removed.map(id => <p key={id}>Remove from {original?.name} · {books.get(id)?.title || 'Missing link'}</p>)}
    {error && <p role="alert">{error}</p>}
    <footer><button onClick={cancel} disabled={busy}>Cancel</button>
      <button className="primary" onClick={approve} disabled={busy || !name.trim() || !ids.length}>
        {original ? 'Save changes' : 'Create shelf'}
      </button></footer>
  </Dialog>;
}

export function ExportDialog({ data, close }: { data: { json: string; html: string }; close: () => void }) {
  const [format, setFormat] = useState<'json' | 'html'>('json');
  return <Dialog title="Export shelf" close={close}>
    <p>Only this shelf is included. Check the addresses for sensitive information before sharing.</p>
    <select aria-label="File format" value={format} onChange={e => setFormat(e.target.value as typeof format)}>
      <option value="json">Shelf JSON · includes purpose & source</option>
      <option value="html">Browser bookmarks · HTML</option>
    </select>
    <pre tabIndex={0}>{data[format]}</pre>
    <footer><button onClick={close}>Close</button>
      <button className="primary" onClick={() => download(data[format], 'shelf.' + format)}><Download />Download {format.toUpperCase()}</button></footer>
  </Dialog>;
}
