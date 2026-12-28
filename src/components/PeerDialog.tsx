import { useLayoutEffect, useRef, useState } from 'react';
import { atlas, findAgents, topics, type Topic, type Reference } from '../peer';
import { commitImport, previewImport } from '../import/importService';
import { buildBookmarksHtml } from '../import/exportBookmarks';
import { db, libraryRevision } from '../db';
import { Globe, CircleCheck, TriangleAlert, ArrowUpRight } from 'lucide-react';
import { Site } from './Results';

export default function PeerDialog({ close, review, revision, record }: {
  record: (text: string) => void;
  close: () => void;
  review: (id: number, nextRevision: number) => Promise<void>;
  revision: number;
}) {
  const ctrl = useRef<AbortController>();
  const [query, choose] = useState<Topic>('conformance');
  const [items, show] = useState<Reference[]>([]);
  const [message, tell] = useState('');
  const [busy, setBusy] = useState(false);
  const [index, select] = useState(0);
  const item = items[index];
  const alive = useRef(true);
  useLayoutEffect(() => {
    alive.current = true;
    return () => { alive.current = false; ctrl.current?.abort(); };
  }, []);
  async function run() {
    if (ctrl.current || busy) return;
    const controller = new AbortController();
    record('Allowed Agent Atlas to search its public directory once for “' + query + '”');
    ctrl.current = controller;
    setBusy(true);
    tell('Loading Agent Atlas and searching its public directory…');
    try {
      const result = await findAgents(true, controller.signal, query);
      controller.signal.throwIfAborted();
      record('Agent Atlas returned ' + result.length + ' public references');
      show(result);
      tell('Reported by Agent Atlas. Check each destination before opening.');
    } catch {
      record(controller.signal.aborted ? 'Stopped the directory lookup' : 'No usable directory response');
      tell('Directory unavailable or no compatible results. Your library is unchanged.');
    } finally { ctrl.current = undefined; setBusy(false); }
  }
  async function add({ title, url }: Reference) {
    setBusy(true);
    try {
      const plan = await previewImport(buildBookmarksHtml([{ title, url, folderPath: 'Agent Atlas', addDate: null }]));
      if (await libraryRevision() !== revision || plan.blocked) throw new Error('Library changed.');
      if (!alive.current) return;
      if (plan.added) await commitImport(plan);
      const link = await db.bookmarks.where('url').equals(url).first();
      if (!link?.id) throw new Error('Link missing.');
      record((plan.added ? 'Saved public reference · ' : 'Reused saved reference · ') + title);
      if (alive.current) await review(link.id, revision + plan.added);
    } catch { tell('Unable to save the reference. Refresh to check your library.'); }
    finally { setBusy(false); }
  }
  function stop() { if (busy && items.length) return; ctrl.current?.abort(); close(); }
  useLayoutEffect(() => {
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape' && !document.querySelector('dialog[open]')) stop(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  return <section className="peer">
    <div>
      <h1>Public agents</h1><p>Find a public tool to add to your reading list.</p>
      <div className="actions">
        <label className="grow">Public topic<select disabled={busy} value={query} onChange={e => {
          choose(e.target.value as Topic); show([]); select(0); tell('');
        }}>
          {topics.map(t => <option value={t} key={t}>{t === 'conformance' ? 'Check agentic websites' : t === 'research' ? 'Research' : 'Travel'}</option>)}
        </select></label>
        {item && <button className="outline" disabled={busy} onClick={() => { show([]); tell(''); select(0); }}>New lookup</button>}
      </div>
      <p role="status">{message}</p>
      {item && <><h2><CircleCheck />Last lookup · Approved once</h2>
        <p>{items.length} public {items.length === 1 ? 'reference' : 'references'} returned by Agent Atlas.</p>
        {items.map((r,i) => <section className={'listing' + (i === index ? ' selected' : '')} key={r.url}>
          <input aria-label={'Select ' + r.title} type="radio" name="reference" checked={i === index}
            disabled={busy} onChange={() => select(i)} />
          <Site domain={new URL(r.url).hostname} />
          <div className="grow"><a className="title" href={r.url} target="_blank" rel="noreferrer">{r.title} <ArrowUpRight /></a>
            <small>{r.url}</small><p>{r.offering}</p>
            {r.warnings && <p className="warning"><TriangleAlert />Atlas reported conformance warnings. Inspect before use.</p>}
          </div>
        </section>)}
      </>}
    </div>
    <aside className="permission"><h2><Globe />{item ? 'Review public link' : 'One directory lookup'}</h2>
      {item ? <><strong>{item.title}</strong><small>{item.url}</small>
        <p>Reported by Agent Atlas. Verify this listing before relying on it.</p><h3>Lookup activity</h3></> :
        <p>Allow your browser to load the Agent Atlas network and run this read-only tool once.</p>}
      <small>{atlas}/api/mcp</small>
      <pre>search_directory {JSON.stringify({ query })}</pre>
      <p>ShelfEngine’s model receives the public task, network instructions, tool descriptions and result count. No library data or conversation is shared.</p>
      {item && <p>A new link clears undo and stays in the sample library even if you cancel the shelf review.</p>}
      {item ? <button className="primary" disabled={busy} onClick={() => add(item)}>Save link & review shelf</button> :
        <button className="primary" disabled={busy} onClick={run}>{busy ? 'Looking up…' : 'Allow once'}</button>}
      <button disabled={busy && !!item} onClick={() => {
        if (!item && !busy) record('Declined the public lookup. No new request sent.');
        stop();
      }}>{busy && !item ? 'Stop lookup' : 'Cancel'}</button>
    </aside>
  </section>;
}
