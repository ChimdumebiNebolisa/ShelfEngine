import { useRef, useState } from 'react';
import { atlas, findAgents, topics, type Topic, type Reference } from '../peer';
import { commitImport, previewImport } from '../import/importService';
import { buildBookmarksHtml } from '../import/exportBookmarks';
import { db, libraryRevision } from '../db';
import Dialog from './Dialog';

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
  async function run() {
    const controller = new AbortController();
    record('Allowed Agent Atlas to search its public directory once for “' + query + '”');
    ctrl.current = controller;
    setBusy(true);
    tell('Loading Agent Atlas and searching its public directory…');
    try {
      const result = await findAgents(true, controller.signal, query);
      record('Agent Atlas returned ' + result.length + ' public references');
      show(result);
      tell('Reported by Agent Atlas. Check each destination before opening.');
    } catch {
      record(controller.signal.aborted ? 'Stopped the directory lookup' : 'No usable directory response');
      tell('Directory unavailable or no compatible results. Your library is unchanged.');
    } finally { setBusy(false); }
  }
  async function add({ title, url }: Reference) {
    setBusy(true);
    try {
      const plan = await previewImport(buildBookmarksHtml([{ title, url, folderPath: 'Agent Atlas', addDate: null }]));
      if (await libraryRevision() !== revision || plan.blocked) throw new Error('Library changed.');
      if (plan.added) await commitImport(plan);
      const link = await db.bookmarks.where('url').equals(url).first();
      if (!link?.id) throw new Error('Link missing.');
      record((plan.added ? 'Saved public reference · ' : 'Reused saved reference · ') + title);
      await review(link.id, revision + plan.added);
    } catch { tell('Unable to save the reference. Refresh to check your library.'); }
    finally { setBusy(false); }
  }
  function stop() { if (busy && items.length) return; ctrl.current?.abort(); close(); }
  return <Dialog title="Find public agents" close={stop}>
    {!items.length && <>
      <p>Find a public tool to add to your reading list. Your browser will load the Agent Atlas network and search its directory once.</p>
      <fieldset disabled={busy}><label>Public topic<select value={query} onChange={e => choose(e.target.value as Topic)}>
        {topics.map(t => <option value={t} key={t}>{t === 'conformance' ? 'Check agentic websites' : t === 'research' ? 'Research' : 'Travel'}</option>)}
      </select></label></fieldset>
      <strong>{atlas}</strong>
      <pre>search_directory {JSON.stringify({ query })}</pre>
      <p>ShelfEngine’s model receives the public task, Atlas instructions, tool descriptions and result count. No library data or conversation is shared.</p>
    </>}
    <p role="status">{message}</p>
    {!!items.length && <p>Save one link to the sample library, then review it with your selection. A new link clears undo and stays in the library even if you cancel the shelf.</p>}
    {items.map(item => <section key={item.url} className="notice">
      <a className="title" href={item.url} target="_blank" rel="noreferrer">{item.title}</a><small>{item.url}</small>
      <p>{item.offering}</p>
      {item.warnings && <p>Atlas reported conformance warnings. Inspect the destination before use.</p>}
      <button className="outline" disabled={busy} onClick={() => add(item)}>Save link & review shelf</button>
    </section>)}
    <footer><button onClick={stop}>{items.length ? 'Close' : 'Cancel'}</button>
      {!items.length && <button className="primary" disabled={busy} onClick={run}>Allow once</button>}</footer>
  </Dialog>;
}
