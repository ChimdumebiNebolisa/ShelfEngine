import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Box, ChevronDown, Copy, Database, Download, FolderPlus, Globe, Info, Layers, Library, ListOrdered, Monitor, Pencil, Search, Sparkles, Undo2, Upload, X } from 'lucide-react';
import Duplicates from './components/Duplicates';
import ReadingList, { Evidence } from './components/ReadingList';
import { duplicateGroups, usable } from './research';
import { inExtension, isSample } from './db';
import { exportShelf } from './shelves';
import { useWorkspace, useLibrary, type Library as BookStore } from './useWorkspace';
import { useDesk, type Navigation } from './desk';
import { Tabs } from './components/Tabs';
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
const scope = inExtension ? 'Extension library' : isSample ? 'Sample library' : 'My library';

export default function App() {
  const store = useLibrary();
  if (!store.ready) return <main className="boot"><p role="status">{store.problem || 'Opening bookmarks…'}</p></main>;
  return <Desk store={store} />;
}

function Desk({store}: {store: BookStore}) {
  const { library, ids } = store;
  const nav = useDesk(library.revision, ids, library.shelves);
  const { active, open } = nav;
  const groups = useMemo(() => duplicateGroups(library.books), [library.books]);
  const [modal, show] = useState('');
  const close = () => show('');
  const progress = library.indexed + ' of ' + library.books.length + ' indexed';
  const label = library.indexed ? progress : 'Text search ready';
  const navigate = (id?: string) => { open(id ? 'shelf' : 'library', id ? { shelfId: id } : {}); close(); };
  const origin = useRef(active.id);
  useLayoutEffect(() => { origin.current = active.id; }, [active.id]);
  const imported = async () => {
    await store.refresh();
    if (origin.current !== active.id) return;
    open('library', { scroll: 0, selected: [], plan: undefined, planning: false, rows: undefined, query: '', text: '' }, active.kind === 'import');
    close();
  };
  const rail = <>
    <h2>{inExtension ? <Monitor /> : <Library />}{inExtension ? 'Extension library' : 'Library'}</h2>
    {inExtension ? <small>Stored locally in this extension</small> : <div className="scope">
      <a aria-current={isSample ? 'page' : undefined} href="/">Sample library</a>
      <a aria-current={!isSample ? 'page' : undefined} href="/?library=private">My library</a>
    </div>}
    <button className={active.kind === 'library' ? 'here' : ''} onClick={() => navigate()}><Layers />All bookmarks <span>{library.books.length}</span></button>
    {inExtension && <button onClick={() => show('chrome')}><Upload />Import Chrome bookmarks</button>}
    {isSample ? <a href="/import?library=private"><Upload />Import links</a> :
      <button className={active.kind === 'import' ? 'here' : ''} onClick={() => { close(); open('import'); }}><Upload />Import & backup</button>}
    <button onClick={() => show('duplicates')}><Copy />Possible duplicates <span>{groups.length}</span></button>
    <div className="shelves">
      <h2>Shelves</h2>
      {library.shelves.map(s => <button className={active.shelfId === s.id ? 'here' : ''} key={s.id} onClick={() => navigate(s.id)}>
        <Box /><b>{s.name}</b><span>{s.bookmarkIds.length}</span>
      </button>)}
      {!library.shelves.length && <p>Select links to create your first shelf.</p>}
    </div>
    <div className="navEnd">
      {isSample && <button className={active.kind === 'peer' ? 'here' : ''} onClick={() => {
        close(); if (active.kind !== 'peer') open('peer', { parent: active.id, selected: active.selected, proposal: active.proposal, activity: active.activity });
      }}><Globe />Find public agents</button>}
      <button title="Semantic index" onClick={() => show('index')}><Database />{label}</button>
    </div>
  </>;
  return <div className="shell">
    <Tabs nav={nav} shelves={library.shelves} menu={() => show('menu')} index={() => show('index')} progress={label} />
    <nav className="rail" aria-label="Bookmark workspace">{rail}</nav>
    <Pane key={active.id} store={store} nav={nav} groups={groups} modal={modal} show={show} imported={imported} />
    {modal === 'menu' && <Dialog title="Workspace" close={close}><nav className="drawer">{rail}</nav></Dialog>}
    {modal === 'index' && <IndexDialog progress={progress} refresh={store.refresh} close={close} />}
    {modal === 'chrome' && inExtension && <ChromeDialog close={close} refresh={imported} />}
  </div>;
}

function Pane({ store, nav, groups, modal, show, imported }: {
  store: BookStore; nav: Navigation; groups: ReturnType<typeof duplicateGroups>; modal: string;
  show: (name: string) => void; imported: () => Promise<void>;
}) {
  const { active: t, patch, open } = nav;
  const { library, byId } = store;
  const w = useWorkspace(nav, store);
  const { selected, history, agent, proposal, text, activity } = t;
  const shelf = library.shelves.find(s => s.id === t.shelfId);
  const [discard, warn] = useState(false);
  const [data, setData] = useState<{ json: string; html: string }>();
  const planTrigger = useRef<HTMLButtonElement>(null);
  const [sheet, expand] = useState(() => !!t.sheet && matchMedia('(max-width: 1100px)').matches);
  useEffect(() => {
    const compact = matchMedia('(max-width: 1100px)');
    const adjust = () => expand(!!t.sheet && compact.matches);
    compact.addEventListener('change', adjust);
    return () => compact.removeEventListener('change', adjust);
  }, [t.sheet]);
  const scroll = useRef<HTMLElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const close = () => show('');
  const write = (text: string) => patch({ text });
  useLayoutEffect(() => {
    if (document.activeElement?.getAttribute('role') === 'tab') return;
    if (t.kind === 'search' && !t.rows) input.current?.focus();
    else if (t.kind === 'review') scroll.current?.querySelector<HTMLInputElement>('.reviewFields input')?.focus({preventScroll:true});
    else scroll.current?.focus({preventScroll:true});
  }, []);
  useEffect(() => {
    if (!t.scroll && scroll.current) scroll.current.scrollTop = 0;
  }, [t.scroll]);
  useLayoutEffect(() => {
    if (!t.restoreSearch && scroll.current) scroll.current.scrollTop = t.scroll;
  }, [t.restoreSearch]);
  const rows = useMemo(() => {
    const result = shelf ? shelf.bookmarkIds.flatMap(id => {
      const bookmark = byId.get(id);
      return bookmark ? [{bookmark, whyMatched: ''}] : [];
    }) : t.rows?.flatMap(r => {
      const bookmark = byId.get(r.id);
      return bookmark ? [{ bookmark, whyMatched: r.why }] : [];
    }) ?? library.books.map(bookmark => ({ bookmark, whyMatched: '' }));
    if (t.sort === 'title' && !shelf) result.sort((a,b) => a.bookmark.title.localeCompare(b.bookmark.title));
    return result;
  }, [t.rows, t.sort, shelf, library.books, byId]);
  const reading = useMemo(() => (selected.length ? selected.flatMap(id => byId.get(id) ?? []) : rows.map(r => r.bookmark)).filter(usable), [rows, selected, byId]);
  const selectedOutside = selected.length > 0 && reading.some(b => !rows.some(r => r.bookmark.id === b.id));
  function reset(mode = agent) {
    w.cancel(); w.setError(''); expand(false);
    patch({ agent: mode, text: '', history: [], rows: undefined, filter: {}, query: '', selected: [], plan: undefined, planning: false, sheet: false, restoreSearch: false,
      proposal: undefined, activity: [], scroll: 0, limit: 40 });
  }
  function submit() {
    if (agent && (!text.trim() || w.busy)) return;
    if ((t.kind === 'library' && !selected.length && !t.rows) || shelf) {
      open('search', { agent, launch: text, text, query: text, filter: t.filter });
      write('');
    } else void w.run(text);
  }
  async function preview() {
    if (!shelf) return;
    try { setData(await exportShelf(shelf.id)); }
    catch (e) { w.setError((e as Error).message); }
  }
  function focusPlan() {
    scroll.current?.querySelector<HTMLInputElement>('.planner input')?.focus();
  }
  useLayoutEffect(() => {
    if (t.sheet) focusPlan();
  }, [t.sheet, sheet]);
  function plan() {
    if (t.sheet) focusPlan();
    patch({ planning: true, sheet:true });
    if (matchMedia('(max-width: 1100px)').matches) expand(true);
  }
  const stopPlan = () => {
    if (t.plan && !discard) { warn(true); return; }
    warn(false); expand(false); patch({ planning: false, sheet:false, plan: undefined });
    requestAnimationFrame(() => planTrigger.current?.focus());
  };
  const planner = t.planning && reading.length && !w.busy ? <ReadingList
    key={reading.slice(0,12).map(b => b.id).join(',') + ':' + t.query + ':' + library.revision} books={reading} plan={t.plan}
    remember={plan => patch({ plan })}
    topic={selectedOutside ? '' : shelf ? shelf.name + ' · reading list' : proposal?.name || (agent ? '' : t.query)}
    revision={library.revision} close={stopPlan} review={(draft, plan, steps) => {
      expand(false);
      const resume = t.plan?.resume;
      if (resume) {
        draft.name = resume.name;
        draft.baseRevision = resume.baseRevision;
        draft.shelfId = resume.shelfId;
        draft.source = resume.source;
        if (!resume.purpose.startsWith('Reading order · ')) draft.purpose = resume.purpose;
      }
      open('review', { draft, plan, parent: t.id, activity: [...activity, ...steps] });
    }} /> : null;
  const planAction = <button ref={planTrigger} className={shelf ? 'primary' : 'planLink'} disabled={w.busy} onClick={plan}>
    <ListOrdered />{selected.length ? 'Plan selected links (' + reading.length + ')' : 'Plan a reading list'}</button>;
  const activityLog = !!activity.length && <details className="activity">
    <summary>Activity · {activity.length} {activity.length === 1 ? 'step' : 'steps'}</summary>
    <ol>{activity.map((entry, i) => <li key={i}>{entry}</li>)}</ol>
  </details>;
  const leave = () => nav.close(t, true);
  return <main ref={scroll} tabIndex={-1} onScroll={e => patch({ scroll: e.currentTarget.scrollTop })} aria-label={scope}>
    {(store.problem || nav.notice) && <div className="warning">{store.problem || nav.notice}<button onClick={() => nav.say('')}>Dismiss</button></div>}
    {t.kind === 'review' && t.draft ? <Review draft={t.draft} plan={t.plan} books={byId} shelves={library.shelves} busy={w.saving} locked={false}
      revision={library.revision} error={w.error} change={draft => { w.setError(''); patch({draft}); }} approve={w.approve} back={() => {
        const source = nav.desk.tabs.find(v => v.id === t.parent);
        const draft = t.draft!;
        if (!draft.bookmarkIds.length || draft.bookmarkIds.length > 12) {
          w.setError('The planner needs 1–12 links. Continue editing here or cancel this review.'); return;
        }
        const ids = draft.bookmarkIds;
        const stages = ids.map(id => t.plan?.stages[t.plan.ids.indexOf(id)] ?? 'Reference');
        const plan = { ids, stages, goal: t.plan?.goal || draft.name, nano: t.plan?.nano || false, notes: t.plan?.notes ?? [], resume: draft };
        const returnTo = { planning:true, sheet:true, selected:ids, plan };
        if (source && source.revision === library.revision && source.kind !== 'review' && source.kind !== 'peer') {
          patch(returnTo,source.id); leave();
        } else open('search', returnTo, true);
      }} cancel={() => warn(true)} /> :
    t.kind === 'import' && !isSample ? <ImportDialog refresh={imported} close={leave} sample={inExtension ? undefined : () => location.assign('/')} /> :
    t.kind === 'peer' && isSample ? <PeerDialog key={library.revision} close={() => {
      if (t.parent) patch({activity:[...activity,'Closed directory. Any further lookup needs fresh approval.']},t.parent);
      leave();
    }} record={w.record} revision={library.revision} review={async (id, baseRevision) => {
      await store.refresh();
      const bookmarkIds = [...new Set([...selected, id])];
      w.setDraft({ name: 'Agent Atlas references', purpose: 'Selected public agents', source: 'manual', ...proposal, bookmarkIds, baseRevision });
    }} /> :
    t.kind === 'shelf' && !shelf ? <section className="empty"><h1>Shelf no longer available</h1>
      <button className="primary" onClick={() => open('library', {}, true)}>Browse bookmarks</button></section> :
    <div className="workspace">
      <form className="composer" onSubmit={e => { e.preventDefault(); submit(); }}>
        <div className="query"><Search />
          <input ref={input} aria-label={agent ? 'Ask the sample agent' : 'Search your library'} data-agent-check={agent ? 'input' : undefined}
            placeholder={agent ? (history.length ? 'Refine these results…' : 'What would you like to find?') : 'Search your bookmarks'}
            onKeyDown={e => {
              if (e.key === 'Enter' && w.busy && !agent && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); }
            }}
            readOnly={agent && w.busy} maxLength={500} value={text} onChange={e => write(e.target.value)} />
          {!!text && <button type="button" className="icon" aria-label="Clear input" onClick={() => { write(''); input.current?.focus(); }}><X /></button>}
        </div>
        {isSample && <div className="modes">
          <button type="button" aria-pressed={agent} onClick={() => { if (!agent) reset(true); }}><Sparkles />Ask agent</button>
          <button type="button" aria-pressed={!agent} onClick={() => { if (agent) reset(false); }}><Search />Local search</button>
        </div>}
        {w.busy ? <button key="stop" type="button" className="outline" onClick={w.cancel}>Stop</button> :
          <button key="submit" type="submit" data-agent-check={agent ? 'send' : undefined} className="primary" disabled={agent && !text.trim()}>Search</button>}
      </form>
      {agent && <div className="promptHelp">
        {!history.length && !t.rows && <div className="suggest"><span>Try</span>{tasks.map(([label, task]) =>
          <button title={task} key={label} disabled={w.busy} onClick={() => { write(task); input.current?.focus(); }}>{label}</button>)}</div>}
        <small><Info />Public sample only. This request, up to three earlier prompts and result positions go to ShelfEngine’s model. Keep personal details out.</small>
      </div>}
      <div className={'columns' + (planner ? ' split' : '')}>
        <section className="collection">
          {shelf ? <>
            <div className="resultsHead">
              <h1><Box />{shelf.name}</h1>
              <div className="actions">
                <button className="outline" onClick={() => w.review([], shelf)}><Pencil />Edit shelf</button>
                <button className="outline" onClick={preview}><Download />Export</button>
                {library.undo === shelf.id && <button onClick={() => show('undo')}><Undo2 />Undo last change</button>}
              </div>
            </div>
            <p className="purpose">{shelf.purpose}</p>
            <small>{shelf.source === 'agent' ? 'Agent suggestion reviewed by you' : shelf.source === 'import' ? 'Imported shelf' : 'Curated by you'} · {scope}</small>
            <Evidence books={rows.map(r => r.bookmark).filter(usable)} />
            {rows.length !== shelf.bookmarkIds.length && <p role="alert">Some links are unavailable. Edit the shelf to remove them.</p>}
            <div className="resultsHead shelfHead"><h2>Shelf links · {rows.length}</h2>{!!reading.length && !selected.length && planAction}</div>
          </> : <>
            <div className="resultsHead">
              <h1>{t.rows ? proposal?.name || (agent ? 'Agent results' : t.query || 'Filtered bookmarks') : 'All bookmarks'}</h1>
              <span className="count">{rows.length} {t.rows ? 'matching' : 'saved'} {rows.length === 1 ? 'link' : 'links'}</span>
              <div className="actions">
                {t.rows && <button className="outline" onClick={() => reset()}><X />Reset</button>}
                {!agent && <Filters filters={t.filter} set={filter => { void w.run(text,filter); }} books={library.books} />}
                {!!reading.length && !selected.length && planAction}
              </div>
            </div>
            {!agent && !!library.books.length && <div className="localHelp"><small>Saved metadata only. Try a quoted phrase, site:github.com or -tutorial.</small>
              <select aria-label="Sort results" value={t.sort || 'original'} onChange={e => patch({sort: e.target.value === 'title' ? 'title' : 'original', scroll:0, ...(selected.length ? {} : {plan:undefined})})}>
                <option value="original">{t.rows ? 'Relevance' : 'Date saved'}</option><option value="title">Title A–Z</option>
              </select>
            </div>}
            {agent && !!history.length && <section aria-label="Conversation" className="conversation">
              <details><summary>{history[history.length - 1].message} <ChevronDown /></summary>
                {history.map(({ message, reply }, i) => <div key={i}><strong>{message}</strong><p>{reply}</p></div>)}
              </details>
              <button onClick={() => reset()}>Clear conversation</button>
              {proposal && <button className="outline" disabled={w.busy} onClick={() => open('peer', {
                parent:t.id, selected, proposal, activity,
              })}><Globe />Add a public agent</button>}
            </section>}
          </>}
          <div role="status">{w.status}</div>
          {w.error && !w.draft && <p role="alert">{w.error}</p>}
          {!rows.length && !w.busy && <section className="empty">
            <BookOpen /><h2>{library.books.length ? 'No matching links' : 'Your library is empty'}</h2>
            {library.books.length ? <p>Try fewer words or reset the filters.</p> : <>
              <p>{inExtension ? 'Save a page from the toolbar or preview a snapshot of your Chrome bookmarks.' : 'Import a browser bookmark file or a ShelfEngine shelf to search on this device.'}</p>
              <button className="primary" onClick={() => inExtension ? show('chrome') : open('import')}>{inExtension ? 'Preview Chrome bookmarks' : 'Import bookmarks'}</button>
            </>}
          </section>}
          <Results ordered={!!shelf} rows={rows} selected={selected} toggle={w.toggle} pageSize={t.limit} more={() => patch({limit: t.limit + 40})}
            browsing={!t.rows || !!shelf} />
        </section>
        {planner && !sheet && <div className="widePlan">{planner}</div>}
      </div>
      {!!selected.length ? <div className="selection">
        <button className="icon" aria-label="Clear selection" onClick={() => w.select([])}><X /></button>
        <strong>{selected.length} selected</strong>
        <button className="outline" disabled={w.busy} onClick={() => proposal ? w.setDraft({ ...proposal, bookmarkIds: selected }) : w.review(selected)}>
          <FolderPlus />{proposal ? 'Review shelf (' + selected.length + ')' : 'Add to shelf'}
        </button>
        {planAction}{activityLog}
      </div> : activityLog}
    </div>}
    {discard && <Dialog title="Discard this draft?" close={() => warn(false)}>
      <p>This will discard your unsaved edits. Saved bookmarks and shelves will stay in place.</p>
      <footer><button onClick={() => warn(false)}>Keep editing</button>
        <button className="primary" onClick={() => {
          if (t.kind !== 'review') { stopPlan(); return; }
          if (t.parent) patch({ planning:false, sheet:false, plan:undefined }, t.parent);
          leave();
        }}>Discard draft</button></footer>
    </Dialog>}
    {sheet && planner && !w.draft && !data && !modal && <Dialog title="Plan a reading list" close={stopPlan}>{planner}</Dialog>}
    {modal === 'duplicates' && <Duplicates groups={groups} close={close} review={ids => {
      close(); w.review(ids); w.record('Compared possible duplicates. Originals stay in place.');
    }} />}
    {modal === 'undo' && shelf && <Dialog title="Undo last change?" close={close}>
      <p>Restore the state before the last change to “{shelf.name}”. If this was a new shelf, it will disappear. Bookmarks stay in your library.</p>
      <footer><button onClick={close}>Cancel</button><button className="primary" onClick={() => { close(); void w.undo(); }}>Undo change</button></footer>
    </Dialog>}
    {w.draft && <Review draft={w.draft} books={byId} shelves={library.shelves} busy={w.saving} locked={w.locked}
      revision={library.revision} error={w.error} change={draft => { w.setError(''); w.setDraft(draft); }} approve={w.approve} cancel={w.decline} />}
    {data && <ExportDialog data={data} close={() => setData(undefined)} />}
  </main>;
}
