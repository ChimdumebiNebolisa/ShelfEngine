import { useRef, useState } from 'react';
import { atlas, findAgents, payload, type Reference } from '../peer';
import { commitImport, previewImport } from '../import/importService';
import Dialog from './Dialog';

export default function PeerDialog({ close, refresh }: { close: () => void; refresh: () => Promise<void> }) {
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
      const input = JSON.stringify({ version: 1, name: 'Agent Atlas references', purpose: 'Public conformance tools',
        provenance: 'import', links: [{ title, url }] });
      const plan = await previewImport(input);
      await commitImport(plan);
      await refresh();
    } catch { tell('Unable to save the reference. Refresh to check your library.'); }
    finally { setBusy(false); }
  }
  function stop() { ctrl.current?.abort(); close(); }
  return <Dialog title="Find public agents" close={stop}>
    {!items.length && <>
      <p>Find tools for checking agentic websites. Your browser will load the Agent Atlas network and use its read-only directory once.</p>
      <strong>{atlas}</strong>
      <pre>search_directory {JSON.stringify(payload)}</pre>
      <p>ShelfEngine’s model receives the public task, Atlas instructions, tool descriptions and result count. No library data or conversation is shared.</p>
    </>}
    <p role="status">{message}</p>
    {!!items.length && <p>Each save adds one public link to a new sample shelf called “Agent Atlas references” and clears the last undo.</p>}
    {items.map(item => <section key={item.url} className="notice">
      <a className="title" href={item.url} target="_blank" rel="noreferrer">{item.title}</a><small>{item.url}</small>
      <button className="outline" disabled={busy} onClick={() => add(item)}>Save in sample shelf</button>
    </section>)}
    <footer><button onClick={stop}>{items.length ? 'Close' : 'Cancel'}</button>
      {!items.length && <button className="primary" disabled={busy} onClick={run}>Allow once</button>}</footer>
  </Dialog>;
}
