import { useLayoutEffect, useRef, useState } from 'react';
import { inExtension, isSample, type Shelf } from './db';
import type { SearchFilters } from './search/searchService';
import type { ShelfDraft } from './shelves';
import { roles } from './research';

export type Kind = 'library' | 'shelf' | 'search' | 'review' | 'import' | 'peer' | 'settings';
type Stage = typeof roles[number];
export type Plan = {
  edited?: boolean; resume?: ShelfDraft; ids: number[]; stages: Stage[]; goal: string; nano: boolean; notes: string[];
};
export type Tab = {
  id: string; kind: Kind; shelfId?: string; parent?: string; agent: boolean;
  text: string; query: string; filter: SearchFilters; sort?: 'title' | 'original';
  restoreSearch?: boolean; status?: string; pendingQuery?: string; outcome?: string;
  rows?: { id: number; why: string }[]; selected: number[]; scroll: number; limit: number;
  history: { message: string; reply: string }[]; activity: string[]; proposal?: ShelfDraft;
  draft?: ShelfDraft; pinned?: number[]; plan?: Plan; planning?: boolean; sheet?: boolean; launch?: string; topic?: string;
  revision: number;
};
export type Desk = { tabs: Tab[]; current: string };
export const scope = inExtension ? 'extension' : isSample ? 'sample' : 'private';
export const sessionKey = 'shelfengine:tabs:v1:' + scope;
const max = 12;
const savedResultLimit = 5000;
const ttl = 7 * 86400000;

// Match only validated, unexpired tabs within this document. Never serialize
// editable text, model turns, pending callbacks or consent.
type Live = Pick<Tab, 'id' | 'revision' | 'kind' | 'agent' | 'text' | 'outcome'> & Partial<Pick<Tab,
  'history' | 'query' | 'rows' | 'proposal' | 'status' | 'activity'>>;
const live = new Map<string, Live[]>();
const unsaved = new Map<string, string>();

function interrupted(t: Tab): Tab {
  if (t.pendingQuery === undefined) return t;
  const outcome = 'Search interrupted. No automatic retry.' + (t.agent ? ' Sent data cannot be recalled.' : '');
  return { ...t, pendingQuery: undefined, restoreSearch: false, outcome, activity: [...t.activity.slice(-18), outcome] };
}

export function tab(kind: Kind, revision: number, init: Partial<Tab> = {}): Tab {
  return { kind, id: crypto.randomUUID(), revision, agent: false,
    text: '', query: '', filter: {}, selected: [], scroll: 0, limit: 40, history: [], activity: [], ...init };
}
export function title(t: Tab, shelves: Shelf[]) {
  switch (t.kind) {
    case 'shelf': return shelves.find(s => s.id === t.shelfId)?.name || 'Missing shelf';
    case 'library': return 'All bookmarks';
    case 'import': return 'Import & backup';
    case 'review': return 'Reading list';
    case 'settings': return 'Settings';
    case 'peer': return 'Public agents';
    case 'search': return t.agent ? t.proposal?.name || t.query || 'Ask sample agent' : t.query || 'New search';
  }
}
export function fresh(revision: number) {
  const home = tab('library', revision);
  return { tabs: [home], current: home.id };
}
export function encode(desk: Desk, stamp: string, namespace = scope) {
  // Only references to bookmarks, never copies of their contents. Agent turns never enter storage.
  const tabs = desk.tabs.map(t => ({
    id: t.id, kind: t.kind, shelfId: t.shelfId, revision: t.revision, parent: t.parent,
    scroll: t.scroll, limit: t.limit, selected: t.selected, agent: t.agent, sort: t.sort,
    query: t.agent ? '' : t.query, filter: t.agent ? {} : t.filter,
    rows: !t.agent && t.rows && t.rows.length <= savedResultLimit ? t.rows.map(r => r.id) : undefined,
    restoreSearch: !t.agent && (t.restoreSearch || (t.rows?.length ?? 0) > savedResultLimit),
    evidence: t.agent ? undefined : t.rows?.slice(0, 100).map(r => r.why.slice(0, 180)),
    draft: t.kind === 'review' ? t.draft : undefined,
    pinned: t.pinned, plan: t.plan && { ...t.plan, notes: [] }, planning: t.planning, sheet: t.sheet,
  }));
  return JSON.stringify({ v: 1, scope: namespace, stamp, at: Date.now(), current: desk.current, tabs });
}
function string(x: unknown, n: number): x is string { return typeof x === 'string' && x.length <= n; }
function validIds(ids: unknown, books: Set<number>, bound = 100): ids is number[] {
  return Array.isArray(ids) && ids.length <= bound && ids.every(id => books.has(id)) && new Set(ids).size === ids.length;
}
function readDraft(d: ShelfDraft | undefined, revision: number, books: Set<number>, shelves: Shelf[]): ShelfDraft | undefined {
  // A draft can combine two sets of 100 links before the user trims it for approval.
  if (!d || !string(d.name, 100) || !string(d.purpose, 500) || !['agent','manual'].includes(d.source) ||
      !Number.isSafeInteger(d.baseRevision) || d.baseRevision < 0 || d.baseRevision > revision ||
      !Array.isArray(d.bookmarkIds) || d.bookmarkIds.length > 200 || new Set(d.bookmarkIds).size !== d.bookmarkIds.length ||
      d.bookmarkIds.some(id => !Number.isSafeInteger(id) || id <= 0) ||
      (d.shelfId !== undefined && !string(d.shelfId, 100))) return;
  // Missing references are visible in stale reviews, which cannot be saved until rechecked.
  if (d.baseRevision === revision && (d.bookmarkIds.some(id => !books.has(id)) ||
      (d.shelfId !== undefined && !shelves.some(s => s.id === d.shelfId)))) return;
  const { name, purpose, baseRevision, bookmarkIds, source, shelfId } = d;
  const orderSource = d.orderSource && ['nano','rules','edited'].includes(d.orderSource) ? d.orderSource : undefined;
  return { name, purpose, baseRevision, bookmarkIds, source, shelfId, orderSource,
    ...(d.purposeEdited === true && { purposeEdited: true }) };
}

export function restore(raw: string | null, revision: number, books: Set<number>, shelves: Shelf[], sample = isSample): Desk {
  const isSample = !inExtension && sample;
  const scope = inExtension ? 'extension' : isSample ? 'sample' : 'private';
  if (!raw || raw.length > 2e6) return fresh(revision);
  try {
    const obj = JSON.parse(raw);
    if (obj.v !== 1 || obj.scope !== scope || !Number.isFinite(obj.at) || obj.at > Date.now() + 60000 ||
        Date.now() - obj.at > ttl || !Array.isArray(obj.tabs) || obj.tabs.length > max) return fresh(revision);
    const tabs: Tab[] = [];
    for (const r of obj.tabs) {
      if (!r || !string(r.id, 40) || !/^[a-f0-9-]{36}$/.test(r.id) || tabs.some(t => t.id === r.id)) continue;
      if (!['library','search','shelf','review','import','peer','settings'].includes(r.kind) ||
        (r.kind === 'peer' && !isSample) || (r.kind === 'import' && (isSample || r.revision !== revision)) ||
        (r.kind === 'shelf' && !shelves.some(s => s.id === r.shelfId))) continue;
      const t = tab(r.kind, revision, { id: r.id, agent: isSample && r.agent === true && r.kind === 'search' });
      if (r.kind === 'shelf') t.shelfId = r.shelfId;
      if (string(r.parent, 36)) t.parent = r.parent;
      if (r.kind === 'review') {
        t.draft = readDraft(r.draft, revision, books, shelves);
        if (!t.draft) continue;
        t.activity.push('Restored draft. Review this list again before saving.');
      }
      if (!t.agent && string(r.query, 500)) t.text = t.query = r.query;
      const local = !t.agent && (t.kind === 'library' || t.kind === 'search') && string(r.query, 500);
      // Recompute submitted searches after an import or when a relative date window moves.
      const rolling = r.filter?.dateRange === '7d' || r.filter?.dateRange === '30d';
      if (local && (r.restoreSearch === true || ((rolling || r.revision !== revision) && Array.isArray(r.rows)) ||
          (r.restoreSearch === undefined && r.rows?.length === savedResultLimit))) {
        t.restoreSearch = true;
        t.rows = [];
      }
      if (local && r.filter && (r.revision === revision || t.restoreSearch)) {
        if (string(r.filter.folder, 500)) t.filter.folder = r.filter.folder;
        if (string(r.filter.domain, 500)) t.filter.domain = r.filter.domain;
        if (['any','7d','30d'].includes(r.filter.dateRange)) t.filter.dateRange = r.filter.dateRange;
      }
      if (r.revision === revision) {
        if (r.sort === 'title') t.sort = 'title';
        if (Number.isFinite(r.scroll)) t.scroll = Math.max(0, Math.min(r.scroll, 1e6));
        if (Number.isInteger(r.limit)) t.limit = Math.max(40, Math.min(r.limit, books.size));
        if (validIds(r.selected, books)) t.selected = r.selected;
        if (local && !t.restoreSearch && validIds(r.rows, books, savedResultLimit)) t.rows = r.rows.map((id: number, i: number) => ({
          id, why: Array.isArray(r.evidence) && string(r.evidence[i], 180) ? r.evidence[i] : '',
        }));
        if (validIds(r.pinned, books, 12) && r.pinned.length) {
          t.pinned = r.pinned; t.planning = r.planning === true; t.sheet = t.planning;
        }
        const p = r.plan;
        if (p && validIds(p.ids, books, 12) && p.ids.length && string(p.goal, 100) &&
            Array.isArray(p.stages) && p.stages.length === p.ids.length && p.stages.every((s: Stage) => roles.includes(s))) {
          const resume = readDraft(p.resume, revision, books, shelves);
          t.plan = { ids: p.ids, goal: p.goal, stages: p.stages, nano: p.nano === true, edited: p.edited === true, notes: [], resume };
          t.pinned ??= p.ids;
          t.planning = r.planning === true && r.sheet === true;
          t.sheet = t.planning;
        }
      }
      if (r.revision !== revision && r.planning && r.plan && r.kind !== 'review' &&
          validIds(r.plan.ids, books, 12) && r.plan.ids.length && string(r.plan.goal, 100) &&
          Array.isArray(r.plan.stages) && r.plan.stages.length === r.plan.ids.length &&
          r.plan.stages.every((stage: Stage) => roles.includes(stage))) {
        t.pinned = r.plan.ids;
        t.plan = { ids: r.plan.ids, goal: r.plan.goal, stages: r.plan.stages, nano: false, edited: true, notes: [],
          resume: readDraft(r.plan.resume, revision, books, shelves) };
        t.planning = t.sheet = true;
        t.activity.push('Library changed. Recheck the restored draft before saving.');
      }
      tabs.push(t);
    }
    if (tabs.length) return { tabs, current: tabs.find(t => t.id === obj.current)?.id || tabs[0].id };
  } catch { /* A corrupt session never alters the library. */ }
  return fresh(revision);
}
export type TabPatch = Partial<Tab> | ((t: Tab) => Partial<Tab>);

export function useDesk(revision: number, ids: Set<number>, shelves: Shelf[], isSample: boolean) {
  const scope = inExtension ? 'extension' : isSample ? 'sample' : 'private';
  const sessionKey = 'shelfengine:tabs:v1:' + scope;
  const returnPlanFocus = useRef<string>();
  const [undone, reportUndo] = useState<{ owner: string; revision: number }>();
  const flush = useRef<() => void>();
  const previous = useRef<string | null>(null);
  const localOnly = useRef(false);
  const closed = useRef<Tab>();
  const [notice, say] = useState('');
  const [desk, set] = useState<Desk>(() => {
    try { previous.current = localStorage.getItem(sessionKey); } catch { /* storage unavailable */ }
    let isolated: string | null = null;
    try { isolated = sessionStorage.getItem(sessionKey); } catch { /* no window storage */ }
    localOnly.current = !!isolated;
    const saved = restore(unsaved.get(scope) ?? isolated ?? previous.current, revision, ids, shelves, isSample);
    for (const t of saved.tabs) {
      const prior = live.get(scope)?.find(v => v.id === t.id && v.revision === revision && v.kind === t.kind && v.agent === t.agent);
      if (prior && (!prior.rows || prior.rows.every(row => ids.has(row.id)))) Object.assign(t, prior);
    }
    const add = (t: Tab) => {
      if (!saved.tabs.includes(t)) {
        if (saved.tabs.length >= max) {
          say('Close a tab before opening another. You can keep up to 12. Your saved links are unchanged.');
          return;
        }
        saved.tabs.push(t);
      }
      saved.current = t.id;
    };
    if (inExtension && location.hash.startsWith('#capture=')) {
      const id = Number(location.hash.slice(9));
      if (ids.has(id)) {
        const t = saved.tabs.find(t => t.kind === 'library') ?? tab('library', revision);
        t.selected = [id]; t.scroll = 0;
        add(t);
      }
    } else if (!isSample && location.pathname === '/import') {
      const t = saved.tabs.find(t => t.kind === 'import') ?? tab('import', revision);
      add(t);
    }
    if (new URLSearchParams(location.search).get('view') === 'settings') {
      const current = saved.tabs.find(t => t.kind === 'settings');
      add(current ?? tab('settings', revision));
    }
    return saved;
  });
  const active = desk.tabs.find(t => t.id === desk.current)!;
  useLayoutEffect(() => {
    if (new URLSearchParams(location.search).get('view') === 'settings') {
      window.history.replaceState(null, '', location.pathname + (isSample || inExtension ? '' : '?library=private'));
    }
    if (inExtension && location.hash.startsWith('#capture=')) window.history.replaceState(null, '', location.pathname);
    if (!isSample && location.pathname === '/import') window.history.replaceState(null, '', '/?library=private');
  }, []);
  useLayoutEffect(() => () => flush.current?.(), []);
  useLayoutEffect(() => {
    if (desk.tabs.some(t => t.id !== desk.current && t.pendingQuery !== undefined)) {
      set(old => ({ ...old, tabs: old.tabs.map(t => t.id === old.current ? t : interrupted(t)) }));
    }
    live.set(scope, desk.tabs.filter(t => ['library','search','shelf'].includes(t.kind)).map(interrupted)
      .map(({ id, kind, agent, text, revision, outcome, history, query, rows, proposal, status, activity }) =>
        ({ id, kind, agent, text, revision, outcome, activity, ...(agent && { history, query, rows, proposal, status }) })));
    // Don't let an old, background browser window overwrite a newer session.
    const persist = () => {
      const next = encode(desk, crypto.randomUUID(), scope);
      try {
        const current = localStorage.getItem(sessionKey);
        if (localOnly.current || current !== previous.current) {
          sessionStorage.setItem(sessionKey, next);
          unsaved.delete(scope);
          localOnly.current = true;
          say('Another window is keeping the shared tab session. These tabs last until this window closes.');
          return;
        }
        localStorage.setItem(sessionKey, next);
        previous.current = next;
        unsaved.delete(scope);
      } catch { unsaved.set(scope, next); say('Tab storage unavailable. Keep this window open to preserve your drafts.'); }
    };
    flush.current = persist;
    const timer = window.setTimeout(persist, 120);
    window.addEventListener('pagehide', persist);
    return () => { window.clearTimeout(timer); window.removeEventListener('pagehide', persist); };
  }, [desk]);
  useLayoutEffect(() => {
    if (!desk.tabs.some(t => t.kind === 'shelf' && t.revision <= revision && !shelves.some(s => s.id === t.shelfId))) return;
    set(old => {
      const tabs = old.tabs.filter(t => t.kind !== 'shelf' || t.revision > revision || shelves.some(s => s.id === t.shelfId));
      const next = tabs.find(t => t.id === old.current) ?? tabs.find(t => t.id === active.parent) ?? tabs[tabs.length - 1];
      return next ? { tabs, current: next.id } : fresh(revision);
    });
  }, [desk.tabs, shelves, revision]);
  function patch(value: TabPatch, id = active.id) {
    set(old => ({ ...old, tabs: old.tabs.map(t => t.id === id ? { ...t, ...(typeof value === 'function' ? value(t) : value) } : t) }));
  }
  function focus(id: string) {
    set(old => old.tabs.some(t => t.id === id) ? { ...old, current: id } : old);
  }
  function close(t: Tab, discard = false) {
    if (!discard && !t.agent && t.kind !== 'review' && t.kind !== 'peer') closed.current = { ...t, text: t.query, pendingQuery: undefined, outcome: undefined };
    set(old => {
      const tabs = old.tabs.filter(item => item.id !== t.id);
      if (!tabs.length) return fresh(revision);
      const neighbor = tabs.find(v => v.id === t.parent) ?? tabs[Math.max(0, old.tabs.findIndex(v => v.id === t.id) - 1)];
      return { tabs, current: old.current === t.id ? neighbor.id : old.current };
    });
  }
  function open(kind: Kind, fields: Partial<Tab> = {}, replace = false) {
    const exists = desk.tabs.find(t => kind === t.kind && (kind === 'library' || kind === 'import' || kind === 'settings' || (kind === 'shelf' && t.shelfId === fields.shelfId)));
    if (!exists && !replace && desk.tabs.length >= max) { say('Close a tab before opening another. You can keep up to 12.'); return; }
    const next = exists ? { ...exists, ...fields } : tab(kind, revision, fields);
    set(old => {
      if (old.current !== active.id) return old;
      const tabs = old.tabs.filter(t => !replace || t.id !== active.id || next.id === t.id);
      return { current: next.id, tabs: exists ? tabs.map(t => t.id === next.id ? next : t) : [...tabs, next] };
    });
  }
  // A shelf-only write doesn't change search results. Keep drafts bound to their original snapshot.
  function advance(next: number) {
    reportUndo(undefined);
    set(old => ({ ...old, tabs: old.tabs.map(t => t.revision === next - 1 && t.kind !== 'review' && t.kind !== 'peer'
      ? { ...t, revision: next, proposal: undefined,
          ...(active.kind === 'review' && t.id === active.parent ? { plan: undefined, planning: false, sheet: false, pinned: undefined } : {}) }
      : t) }));
  }
  function reset() {
    closed.current = undefined;
    live.delete(scope);
    unsaved.delete(scope);
    try {
      sessionStorage.removeItem(sessionKey);
      if (!localOnly.current) { localStorage.removeItem(sessionKey); previous.current = null; }
    } catch { /* keep memory usable */ }
    say(''); set(fresh(revision));
  }
  function reopen() {
    if (!closed.current || desk.tabs.length >= max) return;
    const t = closed.current; closed.current = undefined;
    if (t.revision === revision && (!t.shelfId || shelves.some(s => s.id === t.shelfId))) open(t.kind, t);
    else say('The library changed. Open a new search instead.');
  }
  return { desk, active, patch, focus, close, open, advance, reset, notice, say, reportUndo, returnPlanFocus,
    showUndo: undone?.owner === active.id && undone.revision === revision, reopen, canReopen: !!closed.current };
}
export type Navigation = ReturnType<typeof useDesk>;
