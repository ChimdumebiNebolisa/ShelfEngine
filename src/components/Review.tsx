import { useScope } from '../scope';
import { Download } from 'lucide-react';
import { Site } from './Results';
import { Evidence, OrderButtons, useOrderDrag } from './ReadingList';
import { usable } from '../research';
import type { Plan } from '../desk';
import { useEffect, useRef, useState } from 'react';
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
  const { label: libraryLabel } = useScope();
  const { name, purpose, bookmarkIds: ids, shelfId, source } = draft;
  const original = shelves.find(s => s.id === shelfId);
  const removed = original?.bookmarkIds.filter(id => !ids.includes(id)) ?? [];
  const nameField = useRef<HTMLInputElement>(null);
  useEffect(() => { if (!locked) nameField.current?.focus({preventScroll:true}); }, []);
  const [customPurpose, customize] = useState(false);
  const [movement, announce] = useState('');
  function update(from: number, to?: number) {
    const bookmarkIds = ids.slice();
    const [id] = bookmarkIds.splice(from, 1);
    if (to !== undefined) bookmarkIds.splice(to, 0, id);
    const automatic = !customPurpose && purpose.startsWith('Reading order · ');
    change({ ...draft, bookmarkIds, purpose: automatic ? '' : purpose, source: 'manual', orderSource: 'edited' });
    announce(to === undefined ? bookmarkIds.length + ' remaining.' : 'Moved to position ' + (to + 1) + ' of ' + ids.length + '.');
  }
  const drag = useOrderDrag(update);
  const links = ids.flatMap(id => books.get(id) ?? []).filter(usable);
  const stale = !locked && draft.baseRevision !== revision;
  const newTarget = !!shelfId && (!original || original.revision > draft.baseRevision);
  const missing = ids.length - links.length;
  const order = draft.orderSource === 'edited' ? 'Order edited by you' : draft.orderSource === 'nano' ? 'Gemini Nano suggestion'
    : draft.orderSource === 'rules' ? 'Order based on title rules' : source === 'agent' ? 'Agent suggestion' : 'Your selection';
  const title = back ? 'Review reading list' : original ? 'Review changes' : 'Review new shelf';
  return <Dialog title={title} page={!!back} close={() => { if (!busy) cancel(); }}>
    <p>{libraryLabel} · {ids.length} {ids.length === 1 ? 'link' : 'links'} in order. Original bookmarks stay in place.</p>
    {locked && <p>Save to the sample library on {location.origin}</p>}
    <fieldset className={back ? 'reviewFields' : ''} disabled={locked || busy}>
      {original && <p>Updating “{original.name}”</p>}
      {!locked && !stale && !original && !!shelves.length && <label>Destination
        <select value="" onChange={e => {
          const target = shelves.find(s => s.id === e.target.value);
          if (!target) return;
          customize(false);
          change({ ...draft, shelfId: target.id, name: target.name, source: 'manual', orderSource: 'edited',
            purpose: target.purpose.startsWith('Reading order · ') ? '' : target.purpose,
            bookmarkIds: [...new Set([...target.bookmarkIds, ...ids])] });
          nameField.current?.focus();
        }}>
          <option value="">New shelf</option>{shelves.map(s => <option key={s.id} value={s.id}>Add to {s.name}</option>)}
        </select>
        <small>Choosing a shelf loads its own name, purpose and links first.</small>
      </label>}
      <label>Shelf name<input ref={nameField} value={name} maxLength={100} placeholder="Give this shelf a name" onChange={e => change({ ...draft, name: e.target.value })} /></label>
      <label>Purpose<input value={purpose} maxLength={500} placeholder="What will you use it for?" onChange={e => { customize(true); change({ ...draft, purpose: e.target.value }); }} /></label>
    </fieldset>
    <p className="orderSummary" aria-live="polite">{order}{movement && ' · ' + movement}</p>
    <ol className="review">
      {ids.map((id, i) => {
        const link = books.get(id);
        const label = link?.title ?? 'missing link ' + (i + 1);
        return <li key={id} {...drag(i, ids.length, locked || busy)}>
          <span className="ordinal">{i + 1}</span>
          {link && <Site domain={link.domain} />}
          <div className="grow">
            {link && usable(link) ? <a className="title" href={link.url} target="_blank" rel="noreferrer">{link.title}</a> : <strong>Missing link</strong>}
            <small>{original?.bookmarkIds.includes(id) ? 'Keep' : 'Add'} · {link?.domain} · {link?.folderPath || 'Unfiled'}</small>
            <details><summary>Address</summary>{link?.url}</details>
          </div>
          {plan?.ids.includes(id) && <span className="stage">{plan.stages[plan.ids.indexOf(id)]}</span>}
          {!locked && <OrderButtons label={label} index={i} count={ids.length} busy={busy} update={update} />}
        </li>;
      })}
    </ol>
    {removed.map(id => <p key={id}>Remove from {original?.name} · {books.get(id)?.title || 'Missing link'}</p>)}
    {back && !missing && <Evidence books={links} />}
    <footer>
      {stale ? <p role="alert">Your library changed. Your edits are still here. Check the current links before saving.
        {missing > 0 && ' Remove missing links to continue.'}
        {newTarget && ' The destination changed. This draft will create a new shelf.'}
      </p> : error ? <p role="alert">{error}</p> : ids.length > 100 ? <p role="alert">Remove links to keep this shelf within 100.</p> :
        !ids.length && <p role="alert">A shelf needs at least one link.</p>}
      {back && !stale && <button className="outline" onClick={back} disabled={busy}>Back to plan</button>}
      <button onClick={cancel} disabled={busy}>Cancel</button>
      {stale ? <button className="primary" disabled={busy || !!missing} onClick={event => {
        change({ ...draft, baseRevision: revision, shelfId: newTarget ? undefined : shelfId });
        event.currentTarget.closest('dialog, .reviewPage')?.querySelector<HTMLInputElement>('input')?.focus();
      }}>Review current links</button> :
        <button className="primary" onClick={approve} disabled={busy || !name.trim() || !ids.length || ids.length > 100 || !!missing}>
          {busy ? 'Saving…' : original ? 'Save changes' : 'Create shelf'}
        </button>}
    </footer>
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
