import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Box, CircleQuestionMark, ChevronDown, Copy, Settings as Cog, Download, FolderPlus, Globe, Info, Layers, ListOrdered, Laptop, Pencil, Search, Sparkles, Undo2, Upload, X } from 'lucide-react';
import { Settings } from './components/Settings';
import Duplicates from './components/Duplicates';
import ReadingList, { Evidence } from './components/ReadingList';
import { duplicateGroups, usable } from './research';
import { inExtension } from './db';
import { useScope } from './scope';
import Help from './components/Help';
import { exportShelf, hasAutomaticPurpose } from './shelves';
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

export default function App() {
  const store = useLibrary();
  if (!store.ready) return <main className="boot"><p role="status">{store.problem || 'Opening bookmarks…'}</p></main>;
  return <Desk store={store} />;
}

function Desk({store}: {store: BookStore}) {
  const { library, ids } = store;
  const { isSample, label: scope, go } = useScope();
  function switchLibrary(event: React.MouseEvent<HTMLAnchorElement>) {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    close();
    const anchor = event.currentTarget;
    if (!anchor.hasAttribute('aria-current')) go(anchor.pathname + anchor.search);
  }
  const nav = useDesk(library.revision, ids, library.shelves, isSample);
  const { active, open } = nav;
  const groups = useMemo(() => duplicateGroups(library.books), [library.books]);
  const [modal, show] = useState('');
  const close = () => show('');
  const helpOpen = useRef(false);
  useLayoutEffect(() => {
    if (helpOpen.current && !modal && document.activeElement === document.body) {
      const fallback = document.querySelector<HTMLButtonElement>('.mobile[aria-label="Open navigation"]');
      const trigger = document.querySelector<HTMLButtonElement>('.rail .navEnd button');
      (trigger?.getClientRects().length ? trigger : fallback)?.focus({ preventScroll: true });
    }
    helpOpen.current = modal === 'help';
  }, [modal]);
  const progress = library.indexed + ' of ' + library.books.length + ' indexed';
  const label = library.indexed ? progress : 'Text search ready';
  const navigate = (id?: string) => { open(id ? 'shelf' : 'library', id ? { shelfId: id } : {}); close(); };
  const origin = useRef(active.id);
  useLayoutEffect(() => { origin.current = active.id; }, [active.id]);
  const imported = async (outcome?: string) => {
    const revision = await store.refresh();
    if (origin.current !== active.id) return;
    open('library', { scroll: 0, selected: [], rows: undefined, query: '', outcome, status: undefined, revision, filter: {}, restoreSearch: false }, active.kind === 'import');
    close();
  };
  const preference = 'shelfengine:sidebar:' + scope;
  const [expanded, expand] = useState(() => {
    try { return localStorage.getItem(preference) === 'wide'; } catch { return false; }
  });
  function toggle(reset = false) {
    expand(!reset && !expanded);
    try { localStorage.setItem(preference, !reset && !expanded ? 'wide' : 'compact'); }
    catch { nav.say('Sidebar preference could not be saved.'); }
  }
  function switchMode(agent: boolean) {
    close();
    if (active.agent === agent && (active.kind === 'search' || active.kind === 'library')) return;
    const existing = nav.desk.tabs.find(t => agent ? t.agent && t.parent === active.id : t.id === active.parent && !t.agent)
      ?? (!agent && nav.desk.tabs.find(t => t.kind === 'library'));
    if (existing) nav.focus(existing.id);
    else open('search', { agent, parent: active.id });
  }
  function files() {
    close();
    if (isSample) go('/import?library=private');
    else open('import');
  }
  const settings = (ai = false) => { close(); open('settings', { topic: ai ? 'ai' : undefined }); };
  const wide = expanded || modal === 'menu';
  function destination(label: string, Icon: typeof Layers, action: () => void, current = false, count?: number) {
    return <button className={'dest' + (current ? ' here' : '')} title={label}
      aria-current={current ? 'page' : undefined} onClick={action}>
      <Icon /><span className="destLabel">{label}</span>{wide && count !== undefined && <span>{count}</span>}
    </button>;
  }
  const rail = <>
    {wide && (inExtension ? <h2>Extension library</h2> : <div className="scope" role="group" aria-label="Choose library">
      <a onClick={switchLibrary} aria-current={isSample ? 'page' : undefined} href="/">Sample library</a>
      <a onClick={switchLibrary} aria-current={!isSample ? 'page' : undefined} href="/?library=private">My library</a>
    </div>)}
    {destination('All bookmarks', Layers, () => navigate(), active.kind === 'library', library.books.length)}
    {wide && <>
      {inExtension && destination('Import Chrome bookmarks', Upload, () => show('chrome'))}
      {destination(isSample ? 'Import links' : 'Import & backup', Upload, files, active.kind === 'import')}
      <div className="shelves">
        <h2>Shelves</h2>
        {library.shelves.map(s => <button className={active.shelfId === s.id ? 'here' : ''} key={s.id} onClick={() => navigate(s.id)}>
          <Box /><b>{s.name}</b><span>{s.bookmarkIds.length}</span>
        </button>)}
        {!library.shelves.length && <p>Select links to create your first shelf.</p>}
      </div>
    </>}
    {isSample && <>
      {destination('Ask sample agent', Sparkles, () => switchMode(true), active.agent)}
      {destination('Find public agents', Globe, () => {
        close();
        const peer = nav.desk.tabs.find(t => t.kind === 'peer');
        if (peer) nav.focus(peer.id); else open('peer', { parent: active.id });
      }, active.kind === 'peer')}
    </>}
    {destination('Reading planner', ListOrdered, () => {
      close();
      if (!['library','search','shelf'].includes(active.kind)) navigate();
      requestAnimationFrame(() => document.querySelector<HTMLButtonElement>('main .planLink')?.click());
    }, !!active.planning)}
    {destination('Possible duplicates', Copy, () => show('duplicates'), false, groups.length || undefined)}
    <div className="navEnd">
      <button className="dest" aria-haspopup="dialog" aria-expanded={modal === 'help'} onClick={() => show('help')}>
        <CircleQuestionMark /><span className="destLabel">Help &amp; getting started</span>
      </button>
      <a className={'dest' + (active.kind === 'settings' ? ' here' : '')} title="Settings"
      aria-current={active.kind === 'settings' ? 'page' : undefined} href={isSample || inExtension ? '?view=settings' : '?library=private&view=settings'}
      onClick={event => {
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault(); settings();
      }}><Cog /><span className="destLabel">Settings</span></a></div>
  </>;
  return <div className={'shell' + (expanded ? ' expanded' : '')}>
    <Tabs nav={nav} shelves={library.shelves} menu={() => show('menu')} settings={settings} expanded={expanded} toggle={toggle} />
    <nav className="rail" id="libraryRail" aria-label="Bookmark workspace">{rail}</nav>
    <Pane key={active.id} store={store} nav={nav} groups={groups} modal={modal} show={show} imported={imported}
      label={label} files={files} switchMode={switchMode} settings={settings} />
    {modal === 'menu' && <Dialog title="ShelfEngine" close={close}><nav className="drawer">{rail}</nav></Dialog>}
    {modal === 'help' && <Help close={close} />}
    {modal === 'index' && <IndexDialog progress={progress} refresh={store.refresh} close={close} />}
    {modal === 'chrome' && inExtension && <ChromeDialog undo={!!library.undo} close={close} refresh={imported} />}
  </div>;
}

function Pane({ store, nav, groups, modal, show, imported, files, label, switchMode, settings }: {
  files: () => void; label: string; switchMode: (agent: boolean) => void; settings: (ai: boolean) => void;
  store: BookStore; nav: Navigation; groups: ReturnType<typeof duplicateGroups>; modal: string;
  show: (name: string) => void; imported: (outcome?: string) => Promise<void>;
}) {
  const { isSample, label: scope, go } = useScope();
  const { active, patch, open } = nav;
  const { library, byId } = store;
  const w = useWorkspace(nav, store);
  const t = w.pending ? { ...active, ...w.pending, proposal: undefined } : active;
  const { selected, history, agent, proposal, text, activity } = t;
  const shelf = library.shelves.find(s => s.id === t.shelfId);
  const [discard, warn] = useState(false);
  const [data, setData] = useState<{ json: string; html: string }>();
  // A running task can reach review while a guide is open. Replace the guide
  // before mounting the approval so a single Escape only dismisses that review.
  useLayoutEffect(() => {
    if ((w.draft || data) && modal) show('');
  }, [w.draft, data, modal]);
  const planTrigger = useRef<HTMLButtonElement>(null);
  const [modes, reveal] = useState(false);
  const modeTrigger = useRef<HTMLButtonElement>(null);
  const scroll = useRef<HTMLElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const close = () => show('');
  const write = (text: string) => patch({ text });
  useLayoutEffect(() => {
    if (nav.returnPlanFocus.current === t.id) {
      nav.returnPlanFocus.current = undefined;
      if (planTrigger.current && !planTrigger.current.disabled && planTrigger.current.getClientRects().length) {
        planTrigger.current.focus({ preventScroll: true });
        return;
      }
    }
    if (planTrigger.current && document.activeElement === planTrigger.current) return;
    if (document.activeElement?.getAttribute('role') === 'tab') return;
    if (t.planning) return;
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
  useLayoutEffect(() => {
    const main = scroll.current;
    const bar = main?.querySelector<HTMLElement>('.selection, .workspace > .activity');
    if (!main || !bar) return;
    const controls = bar.querySelector<HTMLElement>('.selectionControls');
    const revealFocusedRow = () => {
      const focused = document.activeElement;
      if (!(focused instanceof HTMLElement) || !main.contains(focused) || !focused.closest('.bookmarks')) return;
      const overlap = focused.getBoundingClientRect().bottom + 10 - (controls?.offsetHeight ? controls : bar).getBoundingClientRect().top;
      if (overlap > 0) main.scrollTop += overlap;
    };
    const observer = new ResizeObserver(revealFocusedRow);
    observer.observe(bar);
    if (controls) observer.observe(controls);
    observer.observe(main);
    main.addEventListener('focusin', revealFocusedRow);
    revealFocusedRow();
    return () => { observer.disconnect(); main.removeEventListener('focusin', revealFocusedRow); };
  }, [selected.length, !!activity.length]);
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
  const visible = new Set(rows.slice(0, shelf ? rows.length : t.limit).map(row => row.bookmark.id));
  const hidden = selected.filter(id => !visible.has(id)).length;
  const selectedOutside = selected.length > 0 && reading.some(b => !rows.some(r => r.bookmark.id === b.id));
  function reset(mode = agent) {
    w.cancel(); w.setError(''); nav.reportUndo(undefined);
    patch({ agent: mode, text: '', sort: 'original', pendingQuery: undefined, outcome: undefined, history: [], rows: undefined, filter: {}, query: '', selected: [], restoreSearch: false,
      proposal: undefined, status: undefined, activity: [], scroll: 0, limit: 40 });
  }
  function submit() {
    if (agent && (!text.trim() || w.busy)) return;
    if ((t.kind === 'library' && !selected.length && !t.rows) || shelf) {
      if (nav.desk.tabs.length >= 12) { nav.say('Close a tab before starting a search.'); return; }
      nav.reportUndo(undefined);
      open('search', { agent, launch: text, text, filter: t.filter });
      write('');
    } else void w.run(text);
  }
  async function preview() {
    if (!shelf) return;
    try { setData(await exportShelf(shelf.id, store.db)); }
    catch (e) { w.setError((e as Error).message); }
  }
  const pinned = (t.pinned ?? []).flatMap(id => byId.get(id) ?? []).filter(usable);
  function startPlan() {
    close();
    patch({ planning: true, sheet:true, pinned: reading.slice(0,12).map(book => book.id!), plan: undefined });
  }
  function plan() {
    if (t.planning) scroll.current?.querySelector<HTMLInputElement>('.planner input')?.focus();
    else if (!reading.length || reading.length > 12) show('subset');
    else startPlan();
  }
  const stopPlan = () => {
    if (t.plan && !discard) { warn(true); return; }
    warn(false); patch({ planning: false, sheet:false, pinned: undefined, plan: undefined });
    requestAnimationFrame(() => planTrigger.current?.focus());
  };
  const planner = t.planning && !!pinned.length && pinned.length === t.pinned?.length ? <ReadingList
    key={pinned.map(b => b.id).join(',') + ':' + library.revision} books={pinned} plan={t.plan} settings={() => settings(true)}
    remember={plan => patch({ plan })}
    topic={selectedOutside ? '' : shelf ? shelf.name + ' · reading list' : proposal?.name || (agent ? '' : t.query)}
    revision={library.revision} close={stopPlan} review={(draft, plan, steps) => {
      const resume = t.plan?.resume;
      if (resume) {
        draft.name = resume.name;
        draft.baseRevision = resume.baseRevision;
        draft.shelfId = resume.shelfId;
        if (!hasAutomaticPurpose(resume)) {
          draft.purpose = resume.purpose;
          draft.purposeEdited = resume.purposeEdited;
        }
      }
      open('review', { draft, plan, parent: t.id, activity: [...activity, ...steps] });
    }} /> : null;
  const different = t.planning && !!selected.length && t.pinned?.join() !== selected.join();
  const planAction = <button ref={planTrigger} className="planLink" disabled={w.busy} onClick={plan}>
    <ListOrdered />{different ? 'Return to pinned plan' : selected.length ? <><span className="fullPlan">Plan selected links ({reading.length})</span><span className="shortPlan">Plan links<span className="srOnly"> ({reading.length})</span></span></> : 'Plan a reading list'}</button>;
  const activityLog = !!activity.length && <details className="activity">
    <summary>Activity · {activity.length} {activity.length === 1 ? 'step' : 'steps'}</summary>
    <ol tabIndex={0} aria-label="Activity steps">{activity.map((entry, i) => <li key={i}>{entry}</li>)}</ol>
  </details>;
  const leave = () => nav.close(t, true);
  return <main ref={scroll} tabIndex={-1} onScroll={e => patch({ scroll: e.currentTarget.scrollTop })} aria-label={scope}>
    {(store.problem || nav.notice) && <div className="warning">{store.problem || nav.notice}<button onClick={() => nav.say('')}>Dismiss</button></div>}
    {nav.showUndo && <div className="warning" role="status">Last shelf change undone.<button onClick={() => nav.reportUndo(undefined)}>Dismiss</button></div>}
    {t.kind === 'settings' ? <Settings scope={scope} index={label} open={show} files={files} ai={t.topic === 'ai'} /> :
    t.kind === 'review' && t.draft ? !discard && <Review draft={t.draft} plan={t.plan} books={byId} shelves={library.shelves} busy={w.saving} locked={false}
      revision={library.revision} error={w.error} change={draft => { w.setError(''); patch({draft}); }} approve={w.approve} back={() => {
        const source = nav.desk.tabs.find(v => v.id === t.parent);
        const draft = t.draft!;
        if (!draft.bookmarkIds.length || draft.bookmarkIds.length > 12) {
          w.setError('The planner needs 1–12 links. Continue editing here or cancel this review.'); return;
        }
        const ids = draft.bookmarkIds;
        const stages = ids.map(id => t.plan?.stages[t.plan.ids.indexOf(id)] ?? 'Reference');
        const plan = { ids, stages, edited: t.plan?.edited || ids.join() !== t.plan?.ids.join(), goal: t.plan?.goal || draft.name, nano: t.plan?.nano || false, notes: t.plan?.notes ?? [], resume: draft };
        const returnTo = { planning:true, sheet:true, pinned:ids, plan };
        if (source && source.revision === library.revision && source.kind !== 'review' && source.kind !== 'peer') {
          patch(returnTo,source.id); leave();
        } else open('search', returnTo, true);
      }} cancel={() => warn(true)} /> :
    t.kind === 'import' && !isSample ? <ImportDialog undo={!!library.undo} refresh={imported} close={leave} sample={inExtension ? undefined : () => go('/')} /> :
    t.kind === 'peer' && isSample ? <PeerDialog undo={!!library.undo} key={library.revision} close={() => {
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
            placeholder={agent ? (history.length ? 'Refine results…' : 'Ask a question…') : 'Find saved links…'}
            onKeyDown={e => {
              if (e.key === 'Enter' && w.busy && !agent && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); }
            }}
            readOnly={agent && w.busy} maxLength={500} value={text} onChange={e => write(e.target.value)} />
          {!!text && !(agent && w.busy) && <button type="button" className="icon" aria-label="Clear input" onClick={() => { write(''); input.current?.focus(); }}><X /></button>}
          {isSample && <div className="mode" onKeyDown={e => {
            if (e.key === 'Escape') { reveal(false); modeTrigger.current?.focus(); }
          }} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) reveal(false); }}>
            <button type="button" ref={modeTrigger} aria-expanded={modes} onClick={() => reveal(!modes)}>
              {agent ? 'Ask sample agent' : 'Local search'}<ChevronDown />
            </button>
            {modes && <div className="modeOptions">
              <button type="button" aria-label="Local search" aria-pressed={!agent} onClick={() => { reveal(false); modeTrigger.current?.focus(); switchMode(false); }}>
                <Laptop /><span>Local search<small>Search saved metadata on this device</small></span></button>
              <button type="button" aria-label="Ask sample agent" aria-pressed={agent} onClick={() => { reveal(false); modeTrigger.current?.focus(); switchMode(true); }}>
                <Sparkles /><span>Ask sample agent<small>Use ShelfEngine’s public sample model</small></span></button>
              <small><Info />Choosing a mode sends nothing.</small>
            </div>}
          </div>}
        </div>
        {w.busy ? <button key="stop" type="button" className="outline" onClick={() => { w.cancel(); input.current?.focus(); }}>Stop</button> :
          <button key="submit" type="submit" data-agent-check={agent ? 'send' : undefined} className="primary" disabled={agent && !text.trim()}>{agent ? 'Ask agent' : 'Search'}</button>}
      </form>
      {!agent && <small className="scopeCue">{inExtension ? <><Info />{scope}</> :
        <>{scope} · <button onClick={() => go(isSample ? '/?library=private' : '/')}>Switch to {isSample ? 'My library' : 'Sample library'}</button></>}<span>On-device search</span></small>}
      {agent && <div className="promptHelp">
        <small><Info />Ask agent sends your question, up to 3 prior prompts from this tab ({history.length} now), tool instructions, actions and result positions to ShelfEngine’s off-device MiniLM. Sample only. Omit private details.</small>
        {!history.length && !t.rows && <div className="suggest"><span>Try</span>{tasks.map(([label, task]) =>
          <button title={task} key={label} disabled={w.busy} onClick={() => { write(task); input.current?.focus(); }}>{label}</button>)}</div>}
      </div>}
      <div className={'columns' + (planner ? ' split' : '')}>
        <section className={'collection' + (agent && t.rows ? ' agentResults' : '')}>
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
            <small>{shelf.orderSource === 'edited' ? 'Order edited by you' : shelf.orderSource === 'nano' ? 'Ordered with Gemini Nano' : shelf.orderSource === 'rules' ? 'Ordered using title rules' : shelf.source === 'agent' ? 'Agent suggestion reviewed by you' : shelf.source === 'import' ? 'Imported shelf' : 'Curated by you'} · {scope}</small>
            <Evidence books={rows.map(r => r.bookmark).filter(usable)} />
            {rows.length !== shelf.bookmarkIds.length && <p role="alert">Some links are unavailable. Edit the shelf to remove them.</p>}
            <div className="resultsHead shelfHead"><h2>Shelf links · {rows.length}</h2>{!!reading.length && !selected.length && planAction}</div>
          </> : <>
            <div className="resultsHead">
              <h1>{t.rows ? proposal?.name || (agent ? (w.busy ? 'Searching the sample…' : 'Sample results') : t.query ? (text === t.query ? t.query : 'Results for “' + t.query + '”') : 'Filtered bookmarks') : agent ? 'Sample library' : 'All bookmarks'}</h1>
              {!w.busy && !w.error && <span className="count">{rows.length} {t.rows ? 'matching' : 'saved'} {rows.length === 1 ? 'link' : 'links'}</span>}
              <div className="actions">
                {t.rows && <button className="outline" title={agent ? 'Clear this conversation and its selection' : 'Clear this search, filters, sort and selection'} onClick={() => reset()}><X />Reset</button>}
                {!agent && <Filters filters={t.filter} set={filter => { void w.run(t.query,filter); }} books={library.books} />}
                {!agent && <label className="sort">Sort
                  <select aria-label="Sort results" value={t.sort || 'original'} onChange={e => patch({sort: e.target.value === 'title' ? 'title' : 'original', scroll:0})}>
                    <option value="original">{t.rows ? 'Relevance' : 'Date saved'}</option><option value="title">Title A–Z</option>
                  </select></label>}
                {!selected.length && planAction}
              </div>
            </div>
            {agent && t.query && <p className="submitted">{w.busy ? 'Searching' : 'Results for'} · {t.query}</p>}
            {agent && !!history.length && !w.busy && t.query === history[history.length-1].message &&
              <p className="answer">{history[history.length-1].reply}</p>}
            {agent && !!history.length && <section aria-label="Conversation" className="conversation">
              <details><summary>Conversation ({history.length}) <ChevronDown /></summary>
                {history.map(({ message, reply }, i) => <div key={i}><strong>{message}</strong><p>{reply}</p></div>)}
              </details>
              <button onClick={() => reset()}>Clear conversation</button>
              {proposal && <button className="outline" disabled={w.busy} onClick={() => open('peer', {
                parent:t.id, selected, proposal, activity,
              })}><Globe />Add a public agent</button>}
            </section>}
          </>}
          <div role="status" className={!w.status && (!active.outcome || /found\.|^No matching/.test(active.outcome)) ? 'srOnly' : undefined}>
            {w.status}{!w.busy && !w.error && active.outcome && ' ' + active.outcome}
          </div>
          {w.error && !w.draft && <p role="alert">{w.error}</p>}
          {!rows.length && !w.busy && !w.error && <section className="empty">
            <BookOpen /><h2>{library.books.length ? 'No matching links' : 'Your library is empty'}</h2>
            {library.books.length ? <p>Try fewer words{t.filter.domain || t.filter.folder || (t.filter.dateRange && t.filter.dateRange !== 'any') ? ' or reset the filters' : ''}.</p> : <>
              <p>{inExtension ? 'Save a page from the toolbar or preview a snapshot of your Chrome bookmarks.' : 'Import a browser bookmark file or a ShelfEngine shelf to search on this device.'}</p>
              <button className="primary" onClick={() => inExtension ? show('chrome') : open('import')}>{inExtension ? 'Preview Chrome bookmarks' : 'Import bookmarks'}</button>
              {!inExtension && !isSample && <a href="/" onClick={e => { if (!e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) { e.preventDefault(); go('/'); } }}>Try the sample library</a>}
            </>}
          </section>}
          <Results ordered={!!shelf} rows={rows} selected={selected} toggle={w.toggle} pageSize={t.limit} more={() => patch({limit: t.limit + 40})}
            browsing={!t.rows || !!shelf} />
        </section>
        {planner && !discard && (!modal || modal === 'help') && !w.draft && !data && <PlanHost close={stopPlan} suspended={modal === 'help'}>{planner}</PlanHost>}
      </div>
      {!!selected.length ? <div className="selection">
        <div className="selectionControls">
          <button className="icon" aria-label="Clear selection" onClick={() => w.select([])}><X /></button>
          <button className="selectedCount" onClick={() => show('selected')}><strong>{selected.length} selected</strong>
            {!!hidden && <small>{hidden} out of view</small>}</button>
          <button className="primary" disabled={w.busy} onClick={() => proposal ? w.setDraft({ ...proposal, bookmarkIds: selected }) : w.review(selected)}>
            <FolderPlus />{proposal ? 'Review shelf (' + selected.length + ')' : 'Add to shelf'}
          </button>
          {planAction}{different && <small>Close the current plan to use a new selection.</small>}
        </div>
        {activityLog}
      </div> : activityLog}
    </div>}
    {t.kind === 'peer' && activityLog}
    {discard && <Dialog title="Discard this draft?" close={() => warn(false)}>
      <p>This will discard your unsaved edits. Saved bookmarks and shelves will stay in place.</p>
      <footer><button onClick={() => warn(false)}>Keep editing</button>
        <button className="primary" onClick={() => {
          if (t.kind !== 'review') { stopPlan(); return; }
          if (t.parent && nav.desk.tabs.some(v => v.id === t.parent)) {
            nav.returnPlanFocus.current = t.parent;
            patch({ planning:false, sheet:false, plan:undefined, pinned:undefined }, t.parent);
          }
          leave();
        }}>Discard draft</button></footer>
    </Dialog>}
    {modal === 'selected' && <Dialog title="Selected links" close={close}>
      <p>{selected.length} selected · {hidden} outside the visible results</p>
      {reading.map(book => <label className="inline" key={book.id}><input type="checkbox" checked
        onChange={() => w.toggle(book.id!)} />{book.title} · {book.domain}</label>)}
      <footer><button onClick={() => { w.select([]); close(); }}>Clear selection</button><button className="primary" onClick={close}>Done</button></footer>
    </Dialog>}
    {modal === 'subset' && <Dialog title="Choose reading sources" close={close}>
      {reading.length ? <>
        <p>One plan holds up to 12 links. Use the first 12 of {reading.length} {selected.length ? 'selected links' : 'results'} below, or go back and select a smaller group.</p>
        <ol className="subset">{reading.slice(0,12).map(b => <li key={b.id}>{b.title} · {b.domain}</li>)}</ol>
        <footer><button onClick={close}>Go back</button><button className="primary" onClick={startPlan}>Plan first 12 links</button></footer>
      </> : <p>Find or import links first, then select the ones you want to read.</p>}
    </Dialog>}
    {modal === 'duplicates' && <Duplicates groups={groups} close={close} review={ids => {
      close(); w.review(ids); w.record('Compared possible duplicates. Originals stay in place.');
    }} />}
    {modal === 'undo' && shelf && <Dialog title="Undo last change?" close={close}>
      <p>Restore the state before the last change to “{shelf.name}”. If this was a new shelf, it will disappear. Bookmarks stay in your library.</p>
      <footer><button onClick={close}>Cancel</button><button className="primary" onClick={() => { close(); void w.undo(); }}>Undo change</button></footer>
    </Dialog>}
    {w.draft && !modal && <Review draft={w.draft} books={byId} shelves={library.shelves} busy={w.saving} locked={w.locked}
      revision={library.revision} error={w.error} change={draft => { w.setError(''); w.setDraft(draft); }} approve={w.approve} cancel={w.decline} />}
    {data && !modal && <ExportDialog data={data} close={() => setData(undefined)} />}
  </main>;
}

function PlanHost({ children, close, suspended }: { children: React.ReactNode; close: () => void; suspended: boolean }) {
  const resume = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    // Keep planner inputs mounted, but never open a second modal over Help on resize.
    if (suspended) { resume.current = true; return; }
    const element = dialog.current!;
    const compact = matchMedia('(max-width: 1100px)');
    const update = () => {
      const previous = document.activeElement;
      const within = previous instanceof HTMLElement && element.contains(previous);
      element.close();
      if (compact.matches) element.showModal();
      else element.show();
      if (resume.current && !compact.matches && previous instanceof HTMLElement) previous.focus({preventScroll:true});
      else if (within) previous.focus({preventScroll:true});
      else element.querySelector('input')?.focus({preventScroll:true});
    };
    update();
    resume.current = false;
    compact.addEventListener('change', update);
    return () => { compact.removeEventListener('change', update); element.close(); };
  }, [suspended]);
  return <dialog className="planHost" ref={dialog} aria-label="Plan a reading list"
    onCancel={e => { e.preventDefault(); close(); }}>{children}</dialog>;
}
