import { ArrowDown, ArrowUp, Download, X } from 'lucide-react';
import { Site } from './Results';
import { Evidence } from './ReadingList';
import { usable } from '../research';
import type { Plan } from '../desk';
import { useState } from 'react';
import type { ShelfDraft } from '../shelves';
import type { Bookmark, Shelf } from '../db';
import Dialog, { download } from './Dialog';

interface ReviewProps {
  draft: ShelfDraft;
  revision: number;
  books: Map<number, Bookmark>;
  shelves: Shelf[];
  locked: boolean;
  busy: boolean;
  error: string;
  change: (draft: ShelfDraft) => void;
  approve: () => void;
  cancel: () => void;
  back?: () => void;
  plan?: Plan;
}

export function Review({ draft, revision, books, shelves, change, approve, cancel, busy, locked, error, back, plan }: ReviewProps) {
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
  const links = ids.flatMap(id => books.get(id) ?? []).filter(usable);
  const stale = !locked && draft.baseRevision !== revision;
  const newTarget = !!shelfId && (!original || original.revision > draft.baseRevision);
  const missing = ids.length - links.length;
  const content = <>
    {back && <h1>Review reading list</h1>}
    <p>{source === 'agent' ? 'Agent suggestion' : 'Your selection'} · {ids.length} {ids.length === 1 ? 'link' : 'links'} in order. Original bookmarks stay in place.</p>
    {locked && <p>Save to the sample library on {location.origin}</p>}
    <fieldset className={back ? 'reviewFields' : ''} disabled={locked || busy}>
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
    {back && <aside className="evidence"><strong>{plan?.nano ? 'Gemini Nano suggested the initial order on this device' : 'Review the proposed order'}</strong>
      <small>Based on saved titles, sites, tags and folders. Check each source and adjust the list below.</small></aside>}
    <ol className="review">
      {ids.map((id, i) => {
        const link = books.get(id);
        const label = link?.title ?? 'missing link ' + (i + 1);
        return <li key={id}>
          <span className="ordinal">{i + 1}</span>
          {link && <Site domain={link.domain} />}
          <div className="grow">
            {link && usable(link) ? <a className="title" href={link.url} target="_blank" rel="noreferrer">{link.title}</a> : <strong>Missing link</strong>}
            <small>{original?.bookmarkIds.includes(id) ? 'Keep' : 'Add'} · {link?.domain} · {link?.folderPath || 'Unfiled'}</small>
            <details><summary>Address</summary>{link?.url}</details>
          </div>
          {plan?.ids.includes(id) && <span className="stage">{plan.stages[plan.ids.indexOf(id)]}</span>}
          {!locked && <div className="group">
            <button aria-label={'Move up ' + label} disabled={busy || i === 0} onClick={() => move(i, i - 1)}><ArrowUp /></button>
            <button aria-label={'Move down ' + label} disabled={busy || i === ids.length - 1} onClick={() => move(i, i + 1)}><ArrowDown /></button>
            <button aria-label={'Remove ' + label} disabled={busy} onClick={() => reorder(ids.filter(v => v !== id))}><X /></button>
          </div>}
        </li>;
      })}
    </ol>
    {removed.map(id => <p key={id}>Remove from {original?.name} · {books.get(id)?.title || 'Missing link'}</p>)}
    {back && <Evidence books={links} />}
    <footer>
      {stale ? <p role="alert">Your library changed. Your edits are still here. Check the current links before saving.
        {missing > 0 && ' Remove missing links to continue.'}
        {newTarget && ' The destination changed. This draft will create a new shelf.'}
      </p> : error && <p role="alert">{error}</p>}
      {back && !stale && <button className="outline" onClick={back} disabled={busy}>Back to plan</button>}
      <button onClick={cancel} disabled={busy}>Cancel</button>
      {stale ? <button className="primary" disabled={busy || !!missing} onClick={event => {
        change({ ...draft, baseRevision: revision, shelfId: newTarget ? undefined : shelfId });
        event.currentTarget.closest('dialog, .reviewPage')?.querySelector<HTMLInputElement>('input')?.focus();
      }}>Review current links</button> :
        <button className="primary" onClick={approve} disabled={busy || !name.trim() || !ids.length}>
          {original ? 'Save changes' : 'Create shelf'}
        </button>}
    </footer>
  </>;
  return back ? <section className="reviewPage">{content}</section> :
    <Dialog title={original ? 'Review changes' : 'Review new shelf'} close={cancel}>{content}</Dialog>;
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
