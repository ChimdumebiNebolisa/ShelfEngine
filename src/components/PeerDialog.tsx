import { useScope } from '../scope';
import { useLayoutEffect, useRef, useState } from 'react';
import { atlas, declineLookup, findAgents, reviewLookup, topics, type Lookup, type Topic, type Reference } from '../peer';
import { commitImport, previewSnapshot, type ImportPreview } from '../import/importService';
import { checkRevision } from '../db';
import { CircleCheck, TriangleAlert, ArrowUpRight } from 'lucide-react';
import { Site } from './Results';
import Dialog from './Dialog';

const labels = { conformance: 'Check agentic websites', research: 'Research', travel: 'Travel' };

export default function PeerDialog({ close, review, revision, record, undo }: {
  record: (text: string) => void;
  close: () => void;
  review: (id: number, nextRevision: number) => Promise<void>;
  revision: number;
  undo?: boolean;
}) {
  const { db } = useScope();
  const ctrl = useRef<AbortController>();
  const writing = useRef(false);
  const alive = useRef(true);
  const [query, choose] = useState<Topic>('conformance');
  const [items, show] = useState<Reference[]>([]);
  const [message, tell] = useState('');
  const [busy, setBusy] = useState(false);
  const [index, select] = useState(-1);
  const [consent, confirm] = useState<Lookup>();
  const [preview, setPreview] = useState<ImportPreview>();
  const item = items[index];

  useLayoutEffect(() => {
    alive.current = true;
    return () => { alive.current = false; ctrl.current?.abort(); };
  }, []);
  useLayoutEffect(() => {
    if (!consent) return;
    const timer = window.setTimeout(() => {
      confirm(undefined);
      tell('Review expired. Review this lookup again before sending.');
    }, Math.max(0, consent.expires - Date.now()));
    return () => { clearTimeout(timer); declineLookup(consent); };
  }, [consent]);
  function deny() {
    confirm(undefined);
    record('Declined the public lookup. No new request sent.');
    tell('Lookup declined. No request sent.');
  }
  async function run() {
    if (!consent || ctrl.current || busy || query !== consent.args.query || revision !== consent.revision) return;
    const controller = new AbortController();
    ctrl.current = controller;
    setBusy(true);
    confirm(undefined);
    record('Allowed Agent Atlas to search its public directory once for “' + query + '”');
    tell('Looking up public agents. Stopping cannot recall data already sent.');
    try {
      const result = await findAgents(consent, controller.signal);
      await checkRevision(revision, db);
      controller.signal.throwIfAborted();
      record('Agent Atlas returned ' + result.length + ' public references');
      show(result);
      tell('Reported by Agent Atlas. Check each destination before opening.');
    } catch (error) {
      if (!alive.current || ctrl.current !== controller) return;
      record('No usable directory response. A new lookup requires a new review.');
      const detail = (error as Error).message;
      if (detail === 'Permission required.') tell('Review expired. Review the lookup again.');
      else if (detail.startsWith('Your library changed')) tell('Your library changed. Reload and review the lookup again.');
      else tell('Directory unavailable or no compatible results. Continue locally or review a new lookup.');
    } finally {
      if (alive.current && ctrl.current === controller) {
        ctrl.current = undefined;
        setBusy(false);
      }
    }
  }
  function stop() {
    if (ctrl.current) {
      ctrl.current.abort();
      ctrl.current = undefined;
      setBusy(false);
      record('Stopped waiting for the public lookup.');
      tell('Stopped. Data already sent cannot be recalled. Review again to retry.');
    } else if (!busy) close();
  }
  useLayoutEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('dialog[open]')) stop();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  async function reviewLink() {
    if (!item || busy) return;
    setBusy(true);
    try {
      const plan = await previewSnapshot([{ title: item.title, url: item.url, folderPath: 'Agent Atlas', addDate: null }], db);
      await checkRevision(revision, db);
      if (plan.blocked) throw new Error();
      if (alive.current) setPreview(plan);
    } catch { if (alive.current) tell('Unable to preview. Reload and review the public link again.'); }
    finally { if (alive.current) setBusy(false); }
  }
  async function add() {
    if (!preview || writing.current) return;
    writing.current = true;
    setBusy(true);
    let saved = false;
    try {
      await checkRevision(revision, db);
      if (!alive.current) return;
      const url = preview.review[0].bookmark.url;
      if (preview.added) { await commitImport(preview); saved = true; }
      const link = await db.bookmarks.where('url').equals(url).first();
      if (!link?.id) throw new Error();
      await checkRevision(revision + preview.added, db);
      if (!alive.current) return;
      record((saved ? 'Saved public reference · ' : 'Reused saved reference · ') + link.title);
      setPreview(undefined);
      await review(link.id, revision + preview.added);
    } catch {
      if (alive.current) {
        setPreview(undefined);
        tell(saved ? 'Link saved. Reload to review your shelf.' : 'Unable to use this reference. Reload to check your library.');
      }
    } finally {
      writing.current = false;
      if (alive.current) setBusy(false);
    }
  }

  return <section className="peer">
    <div>
      <h1>Public agents</h1>
      <p>Find a public reference through Agent Atlas.</p>
      <small className="stage">Sample library only</small>
      <div className="actions">
        <label className="grow">Public topic<select disabled={busy} value={query} onChange={e => {
          choose(e.target.value as Topic); show([]); select(-1); tell('');
        }}>
          {topics.map(t => <option value={t} key={t}>{labels[t]}</option>)}
        </select></label>
        {items.length ? <button className="outline" disabled={busy} onClick={() => { show([]); select(-1); tell(''); }}>New lookup</button> :
          ctrl.current ? <button className="outline" onClick={stop}>Stop lookup</button> :
          <button className="primary" onClick={() => confirm(reviewLookup(query, revision, db))}>Review lookup</button>}
      </div>
      <p role="status">{message || 'Review your topic and give permission before any lookup.'}</p>
      {!!items.length && <>
        <h2><CircleCheck />Last lookup · Permission used</h2>
        <p>{items.length} public {items.length === 1 ? 'reference' : 'references'} returned by Agent Atlas.</p>
        {items.map((r,i) => <section className={'listing' + (i === index ? ' selected' : '')} key={r.url}>
          <label><input aria-label={'Select ' + r.title} type="radio" name="reference" checked={i === index}
            disabled={busy} onChange={() => select(i)} /></label>
          <Site domain={new URL(r.url).hostname} />
          <div className="grow"><a className="title" href={r.url} target="_blank" rel="noreferrer">{r.title} <ArrowUpRight /></a>
            <small>{r.url}</small><p>{r.offering}</p>
            {r.warnings && <p className="warning"><TriangleAlert />Atlas reported conformance warnings. Inspect before use.</p>}
          </div>
        </section>)}
        <button className="primary" disabled={busy || !item} onClick={reviewLink}>Review selected public link</button>
      </>}
    </div>
    {consent && <Dialog title="Allow one public lookup?" close={deny}>
      <div className="lookupDetails">
        <p>Load Agent Atlas and search its public directory once. This cannot save a link or change a shelf.</p>
        <p>ShelfEngine’s off-device model receives the public task, network instructions, tool descriptions and result count. No library data or conversation is shared.</p>
        <dl>
          <dt>Destination</dt><dd>Agent Atlas<small>{consent.endpoint}</small></dd>
          <dt>Purpose</dt><dd>{labels[consent.args.query]}</dd>
          <dt>Directory search · read-only tool</dt><dd>{consent.tool}</dd>
          <dt>Public query</dt><dd><pre>{JSON.stringify(consent.args)}</pre></dd>
        </dl>
      </div>
      <footer><button onClick={deny}>Cancel</button><button className="primary" onClick={run}>Allow once &amp; search</button></footer>
    </Dialog>}
    {preview && <Dialog title="Review public link" close={() => { if (!writing.current) setPreview(undefined); }}>
      <div className="lookupDetails">
        <strong>{preview.review[0].bookmark.title}</strong><small>{preview.review[0].bookmark.url}</small>
        <p>Reported by Agent Atlas at {atlas}. Verify this listing before relying on it.</p>
        {item?.warnings && <p className="warning">Atlas reported conformance warnings.</p>}
        {preview.added ? <p>This link stays in the sample library even if you cancel shelf review.{undo && ' Saving it clears your last shelf undo.'}</p>
          : <p>This link is already in the sample library. Your saved title will be kept.</p>}
        <p>Shelf changes require separate approval.</p>
      </div>
      <footer><button disabled={busy} onClick={() => setPreview(undefined)}>Cancel</button>
        <button className="primary" disabled={busy} onClick={add}>{busy ? 'Checking library…' :
          preview.added ? 'Save link & review shelf' : 'Use saved link & review shelf'}</button></footer>
    </Dialog>}
  </section>;
}
