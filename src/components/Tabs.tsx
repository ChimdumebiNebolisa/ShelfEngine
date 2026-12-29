import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { PanelLeftOpen, PanelLeftClose, Settings, Sparkles, Bookmark, Box, ChevronDown, Globe, Layers, Menu, Plus, RotateCcw, Search, Upload, X } from 'lucide-react';
import { type Shelf } from '../db';
import { title, type Navigation, type Tab } from '../desk';
import { Brand } from './Brand';
import Dialog from './Dialog';

export function Tabs({ nav, shelves, menu, settings, expanded, toggle }: {
  nav: Navigation; shelves: Shelf[]; menu: () => void; settings: () => void; expanded: boolean; toggle: (reset?: boolean) => void;
}) {
  const { active, desk: { tabs }, focus, open } = nav;
  const label = (t:Tab) => {
    const name = title(t,shelves);
    return tabs.some(other => t !== other && title(other,shelves) === name) ? describe(t) : name;
  };
  const context = (t: Tab) => t.agent ? 'Agent' : t.planning ? 'Planner' : ({
    library: 'Library', settings: 'Settings', import: 'Import', shelf: 'Shelf', review: 'Review', peer: 'Directory', search: 'Search',
  })[t.kind];
  const describe = (t: Tab) => {
    const same = tabs.filter(other => context(t) === context(other) && title(other,shelves) === title(t,shelves));
    return context(t) + (same.length > 1 ? ' ' + (same.indexOf(t) + 1) : '') + ': ' + title(t,shelves);
  };
  const [popup, set] = useState<'new' | 'tabs' | 'shelves'>();
  const [discard, ask] = useState<Tab | 'all'>();
  const scroller = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [more, setMore] = useState(false);
  const close = (t: Tab) => {
    set(undefined);
    if (t.draft || (t.plan && t.planning)) ask(t);
    else {
      nav.close(t);
      requestAnimationFrame(() => {
        const current = scroller.current?.querySelector<HTMLButtonElement>('[aria-selected=true]');
        if (current?.offsetWidth) current.focus();
        else document.querySelector<HTMLButtonElement>('.tabPicker')?.focus();
      });
    }
  };
  useLayoutEffect(() => {
    const strip = scroller.current!;
    const current = strip.querySelector('.current');
    const update = () => {
      setMore(strip.scrollWidth > strip.clientWidth + 2);
      current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    };
    const observer = new ResizeObserver(update);
    observer.observe(strip);
    if (current) observer.observe(current);
    update();
    return () => observer.disconnect();
  }, [tabs.length, active.id, title(active, shelves)]);
  function key(e: KeyboardEvent, t: Tab, i: number) {
    if (e.key === 'Delete') { e.preventDefault(); close(t); return; }
    const next = ({ ArrowRight: (i + 1) % tabs.length, ArrowLeft: (i + tabs.length - 1) % tabs.length,
      Home: 0, End: tabs.length - 1 } as Record<string,number>)[e.key];
    if (next === undefined) return;
    e.preventDefault();
    focus(tabs[next].id);
    scroller.current?.querySelectorAll<HTMLButtonElement>('[role=tab]')[next].focus();
  }
  return <header className="mast">
    <div className="identity">
      <button className="mobile icon" aria-label="Open navigation" onClick={menu}><Menu /></button>
      <button className="railToggle icon" aria-expanded={expanded} aria-controls="libraryRail"
        aria-label={expanded ? 'Collapse sidebar' : 'Expand sidebar'} title={expanded ? 'Collapse sidebar' : 'Expand sidebar'}
        onClick={() => toggle()}>{expanded ? <PanelLeftClose /> : <PanelLeftOpen />}</button>
      <Brand />
      <button className="mobile icon state" aria-label="Settings" onClick={settings}><Settings /></button>
    </div>
    <div className="tabArea">
      <div ref={scroller} className="tabs" role="tablist" aria-label="Workspaces">
        {tabs.map((t, i) => {
          const here = t.id === active.id;
          const Icon = t.agent ? Sparkles : ({ settings: Settings, library: Layers, import: Upload, shelf: Box, review: Bookmark, peer: Globe, search: Search })[t.kind];
          return <div className={'tab' + (here ? ' current' : '')} role="presentation" key={t.id}>
            <button role="tab" aria-keyshortcuts="Delete" id={'tab-' + t.id} title={describe(t)} aria-selected={here} tabIndex={here ? 0 : -1}
              onClick={() => focus(t.id)} onKeyDown={e => key(e,t,i)}>
              <Icon /><span className="tabLabel">{label(t)}</span>{(t.draft || t.plan && t.planning) && <i aria-label="Unsaved draft" />}
              <span className="dismiss" title={'Close ' + describe(t) + ' (Delete)'} aria-hidden="true" onClick={e => { e.stopPropagation(); close(t); }}><X /></span>
            </button>
          </div>;
        })}
      </div>
      <button className="tabPicker outline" onClick={() => set('tabs')}><Bookmark /><span>{label(active)}</span><span className="tabTotal">· {tabs.length} {tabs.length === 1 ? 'tab' : 'tabs'}</span><ChevronDown /></button>
      {more && <button className="icon overflow" aria-label="List open tabs" onClick={() => set('tabs')}><ChevronDown /></button>}
      <div className="trigger"><button className="outline newTab icon" ref={trigger} aria-label="New tab" aria-description="Opens the workspace menu" title="New tab and workspace menu" aria-controls={popup === 'new' ? 'newWorkspace' : undefined} aria-expanded={popup === 'new'} onClick={() => set('new')}><Plus /></button>
      {popup === 'new' && <div className="popover" id="newWorkspace" onKeyDown={e => { if (e.key === 'Escape') { set(undefined); trigger.current?.focus(); } }}
          onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) set(undefined); }}>
        <button autoFocus onClick={() => set('shelves')}><Layers />Open a shelf</button>
        <button onClick={() => { set(undefined); open('search'); }}><Search />New search</button>
        {!more && <button onClick={() => set('tabs')}><ChevronDown />Manage tabs</button>}
        {nav.canReopen && <button onClick={() => { set(undefined); nav.reopen(); }}><RotateCcw />Reopen closed tab</button>}
        <button onClick={() => { set(undefined); ask('all'); }}>Reset tab session</button>
      </div>}</div>
    </div>
    {popup === 'shelves' && <Dialog title="Open a shelf" close={() => set(undefined)}>
      {shelves.length ? shelves.map(s => <button className="navRow" key={s.id} onClick={() => { set(undefined); open('shelf', { shelfId: s.id }); }}>
        <Box />{s.name}<span>{s.bookmarkIds.length}</span></button>) :
        <><p>Select bookmarks and choose Add to shelf to create your first shelf.</p>
          <button className="primary" onClick={() => { set(undefined); open('library'); }}>All bookmarks</button></>}
    </Dialog>}
    {popup === 'tabs' && <Dialog title="Open tabs" close={() => set(undefined)}>
      {tabs.map(t => <div key={t.id} className="actions">
        <button className="grow" aria-pressed={t === active} onClick={() => { set(undefined); focus(t.id); }}>{describe(t)}{t.draft && ' · Draft'}</button>
        <button className="icon" aria-label={'Close tab · ' + describe(t)} onClick={() => close(t)}><X /></button>
      </div>)}
    </Dialog>}
    {discard && <Dialog title={discard === 'all' ? 'Reset tab session?' : 'Discard this draft?'} close={() => ask(undefined)}>
      <p>{discard === 'all' ? 'Close these tabs and clear remembered searches and drafts in this library.' : 'Close this tab and discard its unsaved work.'} Saved shelves and bookmarks stay in place.</p>
      <footer><button onClick={() => ask(undefined)}>Cancel</button><button className="primary" onClick={() => {
        if (discard === 'all') { nav.reset(); toggle(true); } else nav.close(discard, true);
        ask(undefined);
      }}>{discard === 'all' ? 'Reset tabs' : 'Discard draft'}</button></footer>
    </Dialog>}
  </header>;
}
