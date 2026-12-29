import { useScope } from '../scope';
import { useLayoutEffect, useRef, useState } from 'react';
import { Box, ChevronDown, Download, File, Info, Monitor, Search, Upload } from 'lucide-react';
import { backupHtml, commitImport, previewImport, type ImportMode, type ImportPreview } from '../import/importService';
import { buildIndex } from '../embeddings/embeddingService';
import { inExtension } from '../db';
import { chromeSnapshot } from '../import/chrome';
import { Site } from './Results';
import Dialog, { download } from './Dialog';
import './libraryTools.css';

type Props = { undo?: boolean; close: () => void; refresh: (outcome?: string) => Promise<unknown> };

function importOutcome(p: ImportPreview) {
  return 'Import complete. ' + p.added + ' new, ' + p.updated + ' updated, ' + p.removed + ' removed. ' +
    p.skipped + ' skipped (' + p.duplicates + ' duplicate, ' + p.existing + ' already saved). ' +
    p.failed + ' invalid (' + p.unsupported + ' unsupported).';
}

function Review({ plan, chrome = false }: { plan: ImportPreview; chrome?: boolean }) {
  const [limit, show] = useState(3);
  const total = plan.review.length;
  const next = Math.min(limit + 50, total);
  const replace = plan.mode === 'replace';
  return <div className="import-review">
    {plan.shelfName && <div className="file-shelf">
      <strong>New shelf · {plan.shelfName}</strong>
      {plan.shelfPurpose && <p>{plan.shelfPurpose}</p>}
      <small>Source in file · {plan.provenance}. The shelf will be marked as imported.</small>
    </div>}
    <p role="status">
      <strong>{plan.added} new</strong> · {plan.existing} already saved · {plan.duplicates} duplicate{plan.duplicates === 1 ? '' : 's'} in {chrome ? 'snapshot' : 'file'}
      {' · '}{plan.unsupported} unsupported · {plan.malformed} malformed or unsafe
      {replace && <> · <strong>{plan.updated} updated · {plan.removed} removed</strong></>}
    </p>
    {total > 0 && <div className="import-preview">
      {plan.review.slice(0, limit).map(({ bookmark, action, alternative }, i) =>
        <details key={i}>
          <summary>
            {plan.shelfName ? <span className="import-position">{i + 1}</span> : <Site domain={bookmark.domain} />}
            <span className="import-link"><strong dir="auto">{bookmark.title}</strong><small>{bookmark.domain}</small></span>
            <span className="import-status" data-action={action}>{action}</span>
            <ChevronDown />
          </summary>
          <div className="import-meta">
            <bdi dir="ltr">{bookmark.url}</bdi>
            {bookmark.folderPath && <p>Folder · {bookmark.folderPath}</p>}
            {bookmark.tags && <p>Tags · {bookmark.tags}</p>}
            {bookmark.addDate && <p>Saved · {new Date(bookmark.addDate * 1000).toLocaleDateString()}</p>}
            {alternative && <p>{action === 'Update' ? 'Before' : 'Skipped'} · {alternative.title}
              {alternative.folderPath && ' · ' + alternative.folderPath}
              {alternative.tags && ' · ' + alternative.tags}
              {alternative.addDate && ' · ' + new Date(alternative.addDate * 1000).toLocaleDateString()}</p>}
          </div>
        </details>)}
      {total > 3 && <div className="import-more">
        {limit < total && <button onClick={() => show(next)}>
          {next === total ? 'View all ' + total : 'Show next 50 · ' + limit + ' of ' + total}
        </button>}
        {limit > 3 && <button onClick={() => show(3)}>Show fewer</button>}
      </div>}
    </div>}
    {plan.skipped + plan.failed > 0 && <p className="import-note"><Info />
      <span>{plan.skipped} skipped{plan.failed > 0 && ' · ' + plan.failed + ' invalid'}.
        {!!plan.duplicates && ' Only the first copy of each address is used.'}
        {!!plan.conflicts && ' ' + plan.conflicts + ' conflict' + (plan.conflicts === 1 ? '' : 's') + '. ' +
          (replace ? 'Review updates before replacing.' : 'Existing details stay unchanged.')}
      </span>
    </p>}
    {plan.blocked && <p role="alert">{plan.blocked}</p>}
  </div>;
}

export function ImportDialog({ close, refresh, sample, undo }: Props & { sample?: () => void }) {
  const { db } = useScope();
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<ImportPreview>();
  const [mode, setMode] = useState<ImportMode>('merge');
  const [file, setFile] = useState<File>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [confirmed, confirm] = useState(false);
  const [backup, backedUp] = useState(false);
  const replace = mode === 'replace';
  const noChange = preview && !preview.shelfName && !preview.bookmarks.length && !preview.removed && !preview.blocked;
  const act = async (label: string, work: () => Promise<void>) => {
    setBusy(label);
    setError('');
    try { await work(); } catch (e) { setError((e as Error).message); }
    finally { setBusy(''); }
  };
  function stage(next: File, mode: ImportMode) {
    if (next !== file) setPreview(undefined);
    setMode(mode);
    setFile(next);
    confirm(false);
    backedUp(false);
    void act('Reading file…', async () => {
      setPreview(await previewImport(next, mode, db));
    });
  }
  function saveBackup() {
    void act('Preparing backup…', async () => {
      download(await backupHtml(db), 'bookmarks.html');
      backedUp(true);
    });
  }
  const backupButton = <button className="outline" disabled={!!busy} onClick={saveBackup}><Download />Back up bookmarks</button>;
  return <section aria-label="Import & backup" className="library-tools">
    <div className="import-body">
      <h1>Import your bookmarks</h1>
      <p>Bring your saved links into your {inExtension ? 'extension' : 'private'} library.</p>
      <div className="import-file">
        {file ? <File /> : <Upload />}
        <div>
          <strong>{file ? file.name : 'Choose a file to preview'}</strong>
          <small>{file ? (preview?.shelfName ? 'ShelfEngine shelf' : /\.json$/i.test(file.name) ? 'JSON file' : 'HTML bookmarks export') +
            ' · ' + Math.ceil(file.size / 1024) + ' KB' : 'Browser HTML or shelf JSON up to 12 MB, or a full ShelfEngine HTML backup'}</small>
        </div>
        <input hidden type="file" ref={input} aria-label="Choose bookmarks file" accept=".html,.htm,.json" disabled={!!busy}
          onChange={e => {
            const next = e.target.files?.[0];
            if (next) stage(next, 'merge');
            e.target.value = '';
          }} />
        <button disabled={!!busy} onClick={() => input.current?.click()}>{file ? 'Choose a different file' : 'Choose file'}</button>
      </div>
      {!file && <p>Export bookmarks from your browser’s bookmark manager or choose a shelf exported from ShelfEngine.
        You can review the links here before importing.</p>}
      {preview && <>
        <h2>Import preview</h2>
        <Review key={preview.mode} plan={preview} />
        {!preview.shelfName && <fieldset className="import-mode" disabled={!!busy}>
          <legend>Import mode</legend>
          <label>
            <input type="radio" name="mode" checked={!replace} onChange={() => stage(file!, 'merge')} />
            <span>Merge · keep existing links<small>Only add new addresses. Keep existing titles, folders and tags.</small></span>
          </label>
          <label>
            <input type="radio" name="mode" checked={replace} onChange={() => stage(file!, 'replace')} />
            <span>Replace library</span>
          </label>
          {replace && <div className="replace-warning">
            <p>Replace updates matching links and removes bookmarks missing from this file. This cannot be undone.
              Back up your bookmarks first. The HTML file includes potentially sensitive URLs and tags.</p>
            {backupButton}
            <label>
              <input type="checkbox" checked={confirmed} disabled={!backup || !!preview.blocked} onChange={e => confirm(e.target.checked)} />
              I saved my backup and understand this replaces my bookmarks and clears shelf undo.
            </label>
          </div>}
        </fieldset>}
        {preview.shelfName && <p>Merge creates a separate shelf in this order. Matching links keep their existing titles and tags.</p>}
        {undo && !noChange && !preview.blocked && <p className="import-note"><Info />Importing clears the last shelf undo.</p>}
        {noChange && <p>All valid links are already saved. No changes needed.</p>}
      </>}
      {busy && <p role="status">{busy}</p>}
      {error && <p role="alert">{error}</p>}
      <div className="import-actions">
        <button disabled={!!busy} className="outline" onClick={close}>{noChange && !replace ? 'Done' : 'Cancel'}</button>
        {!busy && !noChange && <small>No changes until you confirm.</small>}
        {preview && (!noChange || replace) && <button className={replace ? 'primary destructive' : 'primary'}
          disabled={!!busy || preview.mode !== mode || !!preview.blocked || !!noChange || (replace && (!confirmed || !backup))}
          onClick={() => act('Importing…', async () => { await commitImport(preview, confirmed); await refresh(importOutcome(preview)); close(); })}>
          {replace ? 'Replace library' : preview.shelfName ? 'Import shelf' : 'Import ' + preview.added + (preview.added === 1 ? ' link' : ' links')}
        </button>}
      </div>
    </div>
    <div className="import-guide">
      <h2>Your {inExtension ? 'extension' : 'private'} library</h2>
      <div><Monitor /><div><strong>Stored in this browser</strong>
        <p>Your bookmarks and shelves stay in this {inExtension ? 'extension' : 'browser'}. The website and extension have separate libraries. To transfer a shelf, export its JSON file and import it in the other library.</p>
      </div></div>
      <div><Search /><div><strong>Search without AI</strong>
        <p>Find links by saved title, URL, site, folder or tag.</p>
      </div></div>
      <div><Box /><div><strong>Optional local models</strong>
        <p>Search by meaning or arrange a reading list on this device. Setup may download model files.</p>
      </div></div>
      {!inExtension && sample && <div><Info /><div>
        <p>Public agent queries are limited to the sample library.</p>
        <button disabled={!!busy} onClick={sample}>Try sample library</button>
      </div></div>}
      <div><Download /><div><strong>Keep a backup</strong>
        <p>HTML includes all bookmarks, tags and potentially sensitive URLs. Export shelves separately.</p>
        {!replace && backupButton}
      </div></div>
      {!inExtension && <p>Close older ShelfEngine tabs and pause syncing in any older version before importing. If a previous version shortened links, reimport the original file.</p>}
    </div>
  </section>;
}

export function IndexDialog({ close, refresh, progress }: Props & { progress: string }) {
  const { db, isSample } = useScope();
  const [status, setStatus] = useState('');
  const [working, setWorking] = useState(false);
  const ctrl = useRef<AbortController>();
  useLayoutEffect(() => () => ctrl.current?.abort(), []);
  async function index() {
    ctrl.current = new AbortController();
    setWorking(true);
    setStatus('Preparing the local model…');
    try {
      const result = await buildIndex(p => setStatus(p.done + ' of ' + p.total + ' processed'), ctrl.current.signal, db);
      setStatus(result.error || 'Index ready.');
    } catch { setStatus('Indexing unavailable. Text search still works.'); }
    finally { setWorking(false); await refresh(); }
  }
  return <Dialog title="Local search" close={() => { ctrl.current?.abort(); close(); }}>
    <p>Text search is ready. Enable related matches by downloading MiniLM and indexing titles, tags, domains and folders here in your browser. Your links stay on this device.</p>
    <strong>{progress}</strong>
    <p role="status">{status}</p>
    {working ? <button className="outline" onClick={() => ctrl.current?.abort()}>Cancel indexing</button> :
      <button className="primary" onClick={index}>Build local index</button>}
    <p>Refresh the index after adding links. Search stays available without it.</p>
    {isSample && <p>The <a href="/agent-manifest.json" target="_blank" rel="noreferrer">published agent</a> can only work with the sample. Local search never calls it.</p>}
  </Dialog>;
}


export function ChromeDialog({ close, refresh, undo }: Props) {
  const [preview, set] = useState<ImportPreview>();
  const [busy, wait] = useState(false);
  const [error, tell] = useState('');
  async function proceed() {
    wait(true);
    tell('');
    try {
      if (!preview) set(await chromeSnapshot());
      else {
        await commitImport(preview);
        await refresh(importOutcome(preview));
        close();
      }
    } catch (e) { tell((e as Error).message); }
    finally { wait(false); }
  }
  return <Dialog title="Import Chrome bookmarks" close={() => !busy && close()}>
    <div className="chrome-review">
      <p>{preview ? 'Chrome access released. Review this snapshot before importing.' : 'Read your Chrome bookmarks once and preview new links.'}</p>
      <p>Chrome grants read and write access together. ShelfEngine only reads, then releases access. It never changes your Chrome bookmarks.</p>
      {preview && <Review plan={preview} chrome />}
      <p>Existing titles and tags stay unchanged. No automatic updates or deletions.{undo && ' Importing clears shelf undo.'}</p>
      {error && <p role="alert">{error}</p>}
    </div>
    <footer><button disabled={busy} onClick={close}>Cancel</button>
      <button className="primary" disabled={busy || (!!preview && (!preview.added || !!preview.blocked))} onClick={proceed}>
        {busy ? 'Working…' : preview ? 'Import new links' : 'Preview Chrome bookmarks'}</button></footer>
  </Dialog>;
}
