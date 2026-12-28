import { useMemo, useState } from 'react';
import Duplicates from './components/Duplicates';
import ReadingList, { Evidence } from './components/ReadingList';
import { duplicateGroups, usable } from './research';
import { BookMarked, Download, Globe, LibraryBig, LockKeyhole, Menu, Pencil, Undo2, Upload, X } from 'lucide-react';
import { inExtension, isSample } from './db';
import { exportShelf } from './shelves';
import { useWorkspace } from './useWorkspace';
import { ChromeDialog, ImportDialog, IndexDialog } from './components/LibraryTools';
import { ExportDialog, Review } from './components/Review';
import { Filters, Results } from './components/Results';
import PeerDialog from './components/PeerDialog';
import Dialog from './components/Dialog';

const tasks = [
  ['Browser agents', 'Make a shelf for building agentic websites in the browser'],
  ['Accessibility', 'Make a shelf about web accessibility'],
  ['Async testing', 'Find the resources I saved about testing async code'],
];

export default function App() {
  const w = useWorkspace();
  const { library, ready, shelf, selected, history, agent, proposal } = w;
  const groups = useMemo(() => duplicateGroups(library.books), [library.books]);
  const [text, write] = useState('');
  const [modal, show] = useState(!isSample && location.pathname === '/import' ? 'import' : '');
  const [data, setData] = useState<{ json: string; html: string }>();
  const close = () => show('');
  const navigate = (id?: string) => { w.open(id); write(''); close(); };
  const scope = isSample ? 'Sample library' : 'My library';
  const progress = library.indexed + ' of ' + library.books.length + ' indexed';
  const rows = shelf ? shelf.bookmarkIds.flatMap(id => {
    const bookmark = w.byId.get(id);
    return bookmark ? [{ bookmark, whyMatched: '' }] : [];
  }) : w.rows ?? library.books.map(bookmark => ({ bookmark, whyMatched: '' }));
  const reading = (selected.length ? selected.flatMap(id => w.byId.get(id) ?? []) : rows.map(r => r.bookmark)).filter(usable);
  const selectedOutside = selected.length > 0 && reading.some(b => !rows.some(r => r.bookmark.id === b.id));
  function submit(message: string) {
    if (!ready || (w.busy && agent)) return;
    write(agent ? '' : message);
    void w.run(message);
  }
  async function preview() {
    if (!shelf) return;
    try { setData(await exportShelf(shelf.id)); }
    catch (e) { w.setError((e as Error).message); }
  }
  const nav = <>
    <div className="brand"><LibraryBig />ShelfEngine</div>
    {inExtension ? <p className="scope">Private extension library</p> : <div className="scope">
      <a className={isSample ? 'here' : ''} href="/">Sample library</a>
      <a className={isSample ? '' : 'here'} href="/?library=private">My library</a>
    </div>}
    <button className={!shelf ? 'here' : ''} onClick={() => navigate()}>All bookmarks <span>{library.books.length}</span></button>
    {inExtension && <button onClick={() => show('chrome')}>Sync from Chrome</button>}
    {isSample ? <a href="/import?library=private"><Upload />Import my links</a> :
      <button onClick={() => show('import')}><Upload />Import & backup</button>}
    <button disabled={!ready || w.busy} onClick={() => show('duplicates')}>Possible duplicates <span>{groups.length}</span></button>
    <h2>Shelves</h2>
    {library.shelves.map(s => <button className={shelf?.id === s.id ? 'here' : ''} key={s.id} onClick={() => navigate(s.id)}>
      <BookMarked /><b>{s.name}</b><span>{s.bookmarkIds.length}</span>
    </button>)}
    {!library.shelves.length && <p>Tick the links you want to keep together, then choose Add to shelf.</p>}
    <div className="navEnd">
      {isSample && <button disabled={w.busy || !ready} onClick={() => show('peer')}><Globe />Find public agents</button>}
      <button disabled={w.busy} onClick={() => show('index')}>Semantic index <span>{library.indexed}/{library.books.length}</span></button>
    </div>
  </>;
  return <div className="shell">
    <nav aria-label="Bookmark workspace">{nav}</nav>
    <main>
      <div className="topbar">
        <button className="mobile" aria-label="Open navigation" onClick={() => { if (w.busy) w.cancel(); show('menu'); }}><Menu /></button>
        <span>{!isSample && <LockKeyhole />}{shelf ? scope : 'ShelfEngine'}</span>
        <button className="quiet" disabled={w.busy} onClick={() => show('index')}>{library.indexed ? progress : 'Text search ready'}</button>
      </div>
      <div className="workspace">
        {shelf ? <>
          <button className="back" onClick={() => navigate()}>All bookmarks</button>
          <h1>{shelf.name}</h1>
          <p>{shelf.purpose}</p>
          <p className="caption">{shelf.source === 'agent' ? 'Agent suggestion reviewed by you' : shelf.source === 'import' ? 'Imported shelf' : 'Curated by you'} · {scope}</p>
          <div className="actions">
            <button className="primary" onClick={() => w.review([], shelf)}><Pencil />Edit shelf</button>
            <button className="outline" onClick={preview}><Download />Export</button>
            {library.undo === shelf.id && <button onClick={() => show('undo')}><Undo2 />Undo last change</button>}
          </div>
          <Evidence books={rows.map(r => r.bookmark).filter(usable)} />
          {rows.length !== shelf.bookmarkIds.length && <p role="alert">Some links are unavailable. Edit the shelf to remove them.</p>}
        </> : <>
          <h1>{isSample ? 'Sample library' : 'My bookmarks'}</h1>
          {!isSample && <p className="lede">{inExtension ? 'Saved on this device. Transfer shelves to the web app with a JSON export.' : 'Search titles, folders and domains on this device.'}</p>}
          {isSample && <div className="modes">
            <button aria-pressed={agent} onClick={() => { w.switchMode(true); write(''); }}>Ask agent</button>
            <button aria-pressed={!agent} onClick={() => { w.switchMode(false); write(''); }}>Local search</button>
          </div>}
          <form className="composer" onSubmit={e => { e.preventDefault(); submit(text); }}>
            <input aria-label={agent ? 'Ask the sample agent' : 'Search bookmarks'} data-agent-check={agent ? 'input' : undefined}
              placeholder={agent ? (history.length ? 'Refine these results…' : 'Which links do you need?') : 'Title, folder, domain or phrase…'}
              onKeyDown={e => {
                if (e.key === 'Enter' && w.busy && !agent && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  submit(text);
                }
              }}
              readOnly={agent && w.busy} maxLength={500} value={text} onChange={e => write(e.target.value)} />
            {w.busy ? <button key="stop" type="button" className="outline" onClick={w.cancel}>Stop</button> :
              <button key="submit" type="submit" data-agent-check={agent ? 'send' : undefined} className="primary" disabled={!ready || (agent && !text.trim())}>
                {agent ? 'Send' : 'Search'}
              </button>}
          </form>
          {agent ? <>
            <p className="caption">ShelfEngine’s model gets this request, up to three prior requests and result positions. Keep personal details out.</p>
            {!history.length && <div className="suggest"><span>Try</span>{tasks.map(([label, task]) =>
              <button title={task} key={label} disabled={!ready || w.busy} onClick={() => write(task)}>{label}</button>)}</div>}
            {!!history.length && <section aria-label="Conversation" className="conversation">
              {history.map(({ message, reply }, i) => <div key={i}><strong>{message}</strong><p>{reply}</p></div>)}
              <div className="actions">
                {proposal && <button className="primary" onClick={() => w.setDraft({ ...proposal, bookmarkIds: selected })} disabled={!selected.length || w.busy}>Review shelf ({selected.length})</button>}
                {proposal && <button className="outline" disabled={w.busy} onClick={() => show('peer')}><Globe />Add a public agent</button>}
                <button onClick={() => navigate()}>Clear conversation</button>
              </div>
            </section>}
          </> : <p className="caption">Try a quoted phrase, site:github.com or -tutorial. Search uses saved metadata only.</p>}
        </>}
        <div role="status">{!ready && !w.error ? 'Opening bookmarks…' : w.status}</div>
        {!!w.activity.length && <details className="activity"><summary>Activity · {w.activity.length} {w.activity.length === 1 ? 'step' : 'steps'}</summary>
          <ol>{w.activity.map((entry, i) => <li key={i}>{i + 1}. {entry}</li>)}</ol>
        </details>}
        {w.error && !w.draft && <p role="alert">{w.error}</p>}
        <header className="resultsHead">
          <h2>{shelf ? 'Shelf links' : w.rows ? 'Results' : 'All bookmarks'} <span>{rows.length}</span></h2>
          {reading.length > 0 && <button className="planLink" disabled={w.busy} onClick={() => show('reading')}>
            {selected.length ? 'Plan selected links (' + reading.length + ')' : 'Plan a reading list'}</button>}
          {w.rows && <button className="clear" onClick={() => navigate()}><X />Reset</button>}
          {!shelf && !agent && <Filters filters={w.filter} set={next => w.filterBy(next, text)} books={library.books} />}
        </header>
        {w.query && w.rows && <p className="caption">Matching saved metadata against <strong>{w.query}</strong></p>}
        {!!selected.length && !proposal && <div className="selection">
          <button aria-label="Clear selection" onClick={() => w.select([])}><X /></button>
          <strong>{selected.length} selected</strong>
          <button className="primary" onClick={() => w.review(selected)}>
            Add to shelf
          </button>
        </div>}
        {ready && !rows.length && !w.busy && <section className="empty">
          <h2>{library.books.length ? 'No matching links' : 'Your library is empty'}</h2>
          {library.books.length ? <p>Try fewer words or reset the filters.</p> :
            !isSample && <button className="primary" onClick={() => show(inExtension ? 'chrome' : 'import')}>{inExtension ? 'Preview Chrome bookmarks' : 'Import bookmarks'}</button>}
        </section>}
        <Results ordered={!!shelf} rows={rows} selected={selected} toggle={w.toggle} review={ids => proposal ? w.setDraft({ ...proposal, bookmarkIds: ids }) : w.review(ids)} browsing={!w.query || !!shelf} />
      </div>
    </main>
    {modal === 'menu' && <Dialog title="Workspace" close={close}><nav className="drawer">{nav}</nav></Dialog>}
    {modal === 'duplicates' && <Duplicates groups={groups} close={close} review={ids => {
      close(); w.review(ids); w.record('Compared possible duplicates. Originals stay in place.');
    }} />}
    {modal === 'reading' && <ReadingList books={reading} topic={selectedOutside ? '' : shelf ? shelf.name + ' · reading list' : proposal?.name || w.query}
      revision={library.revision} close={close} review={(draft, steps) => {
        close(); w.setDraft(draft); steps.forEach(w.record);
      }} />}
    {modal === 'index' && <IndexDialog progress={progress} refresh={w.refresh} close={close} />}
    {modal === 'chrome' && inExtension && <ChromeDialog close={close} refresh={async () => { await w.refresh(); navigate(); }} />}
    {modal === 'import' && !isSample && <ImportDialog close={close} refresh={async () => { await w.refresh(); navigate(); }} />}
    {modal === 'undo' && shelf && <Dialog title="Undo last change?" close={close}>
      <p>Restore the state before the last change to “{shelf.name}”. If this was a new shelf, it will disappear. Bookmarks stay in your library.</p>
      <footer><button onClick={close}>Cancel</button><button className="primary" onClick={() => { close(); void w.undo(); }}>Undo change</button></footer>
    </Dialog>}
    {modal === 'peer' && isSample && <PeerDialog close={close} record={w.record} revision={library.revision} review={async (id, baseRevision) => {
      await w.refresh();
      const bookmarkIds = [...new Set([...selected, id])];
      w.setDraft({ name: 'Agent Atlas references', purpose: 'Selected public agents', source: 'manual',
        ...proposal, bookmarkIds, baseRevision });
      close();
    }} />}
    {w.draft && <Review draft={w.draft} books={w.byId} shelves={library.shelves} busy={w.saving} locked={w.locked}
      error={w.error} change={w.setDraft} approve={w.approve} cancel={w.decline} />}
    {data && <ExportDialog data={data} close={() => setData(undefined)} />}
  </div>;
}
