import { useRef, useState } from 'react';
import { atlas, findAgents, payload, type Reference } from '../peer';
import { commitImport, previewImport } from '../import/importService';
import { buildBookmarksHtml } from '../import/exportBookmarks';
import { db, libraryRevision } from '../db';
import Dialog from './Dialog';

export default function PeerDialog({ close, review, revision }: {
  close: () => void;
  review: (id: number, nextRevision: number) => Promise<void>;
  revision: number;
}) {
  const ctrl = useRef<AbortController>();
  const [items, show] = useState<Reference[]>([]);
  const [message, tell] = useState('');
  const [busy, setBusy] = useState(false);
  async function run() {
    const controller = new AbortController();
    ctrl.current = controller;
    setBusy(true);
    tell('Loading Agent Atlas and searching its public directory…');
    try {
      const result = await findAgents(true, controller.signal);
      show(result);
      tell('Reported by Agent Atlas. Check each destination before opening.');
    } catch {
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
      await review(link.id, revision + plan.added);
    } catch { tell('Unable to save the reference. Refresh to check your library.'); }
    finally { setBusy(false); }
  }
  function stop() { if (busy && items.length) return; ctrl.current?.abort(); close(); }
  return <Dialog title="Find public agents" close={stop}>
    {!items.length && <>
      <p>Find tools for checking agentic websites. Your browser will load the Agent Atlas network and use its read-only directory once.</p>
      <strong>{atlas}</strong>
      <pre>search_directory {JSON.stringify(payload)}</pre>
      <p>ShelfEngine’s model receives the public task, Atlas instructions, tool descriptions and result count. No library data or conversation is shared.</p>
    </>}
    <p role="status">{message}</p>
    {!!items.length && <p>Save one link to the sample library, then review it with your selection. A new link clears undo and stays in the library even if you cancel the shelf.</p>}
    {items.map(item => <section key={item.url} className="notice">
      <a className="title" href={item.url} target="_blank" rel="noreferrer">{item.title}</a><small>{item.url}</small>
      <button className="outline" disabled={busy} onClick={() => add(item)}>Save link & review shelf</button>
    </section>)}
    <footer><button onClick={stop}>{items.length ? 'Close' : 'Cancel'}</button>
      {!items.length && <button className="primary" disabled={busy} onClick={run}>Allow once</button>}</footer>
  </Dialog>;
}
