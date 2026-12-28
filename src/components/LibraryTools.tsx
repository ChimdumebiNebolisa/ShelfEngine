import { useRef, useState } from 'react';
import { Download } from 'lucide-react';
import { backupHtml, commitImport, previewImport, type ImportPreview } from '../import/importService';
import { buildIndex } from '../embeddings/embeddingService';
import { isSample } from '../db';
import Dialog, { download } from './Dialog';

type Props = { close: () => void; refresh: () => Promise<void> };

export function ImportDialog({ close, refresh }: Props) {
  const [preview, setPreview] = useState<ImportPreview>();
  const [mode, setMode] = useState<'merge' | 'replace'>('merge');
  const [file, setFile] = useState<File>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmed, confirm] = useState(false);
  const act = async (work: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try { await work(); } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };
  function stage(next: File | undefined, choice: typeof mode) {
    setPreview(undefined);
    setMode(choice);
    setFile(next);
    confirm(false);
    if (next) void act(async () => {
      if (next.size > 12 * 1024 * 1024) throw new Error('Choose a file smaller than 12 MB.');
      setPreview(await previewImport(await next.text(), choice));
    });
  }
  return <Dialog title="Import & backup" close={() => !busy && close()}>
    <p>Import a browser bookmarks HTML file or ShelfEngine shelf JSON into My library. Files stay in this browser. Importing clears the last shelf undo.</p>
    <p>Close older ShelfEngine tabs and pause the legacy sync extension before importing. Older tabs can still change this library.</p>
    <fieldset disabled={busy}>
      <legend>Import method</legend>
      {(['merge', 'replace'] as const).map(option => <label key={option} className="inline">
        <input type="radio" checked={mode === option} onChange={() => stage(file, option)} name="mode" />
        {option === 'merge' ? 'Merge · keep existing titles and folders' : 'Replace library · HTML only'}
      </label>)}
      <input type="file" aria-label="Choose bookmarks file" accept=".html,.htm,.json" onChange={e => stage(e.target.files?.[0], mode)} />
    </fieldset>
    {preview && <section className="notice">
      <strong>{preview.shelfName ? 'New shelf · ' + preview.shelfName : 'Import preview'}</strong>
      <p>{preview.added} new · {preview.updated} updated · {preview.skipped} skipped · {preview.conflicts} conflicts · {preview.failed} invalid · {preview.removed} removed</p>
      {preview.blocked && <p role="alert">{preview.blocked}</p>}
      {mode === 'replace' && <label className="inline"><input type="checkbox" checked={confirmed} onChange={e => confirm(e.target.checked)} />I understand this replaces my bookmark library and clears undo.</label>}
      <button className="primary" disabled={busy || !!preview.blocked || (mode === 'replace' && !confirmed)}
        onClick={() => act(async () => { await commitImport(preview, confirmed); await refresh(); close(); })}>
        {mode === 'replace' ? 'Replace library' : 'Confirm import'}
      </button>
    </section>}
    {error && <p role="alert">{error}</p>}
    <p>Earlier versions shortened some links. Reimport the original file to recover those addresses. Backups include all bookmark URLs, which may be sensitive. Export shelves separately.</p>
    <footer><button disabled={busy} className="outline" onClick={() => act(async () => download(await backupHtml(), 'bookmarks.html'))}><Download />Back up bookmarks</button>
    <button disabled={busy} onClick={close}>Cancel</button></footer>
  </Dialog>;
}

export function IndexDialog({ close, refresh, progress }: Props & { progress: string }) {
  const [status, setStatus] = useState('');
  const [working, setWorking] = useState(false);
  const ctrl = useRef<AbortController>();
  async function index() {
    ctrl.current = new AbortController();
    setWorking(true);
    setStatus('Preparing the local model…');
    try {
      const result = await buildIndex(p => setStatus(p.done + ' of ' + p.total + ' processed'), ctrl.current.signal);
      setStatus(result.error || 'Index ready.');
    } catch { setStatus('Indexing unavailable. Text search still works.'); }
    finally { setWorking(false); await refresh(); }
  }
  return <Dialog title="Local search" close={() => { ctrl.current?.abort(); close(); }}>
    <p>Text search is ready. Enable related matches by downloading MiniLM and indexing titles, domains and folders here in your browser. Your links stay on this device.</p>
    <strong>{progress}</strong>
    <p role="status">{status}</p>
    {working ? <button className="outline" onClick={() => ctrl.current?.abort()}>Cancel indexing</button> :
      <button className="primary" onClick={index}>Build local index</button>}
    <p>Chrome extension sync is paused to protect local changes. Use a bookmark file to update My library.</p>
    {isSample && <p>The <a href="/agent-manifest.json" target="_blank" rel="noreferrer">published agent</a> can only work with the sample. Local search never calls it.</p>}
  </Dialog>;
}
