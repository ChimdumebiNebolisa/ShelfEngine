import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { libraryRevision, type Bookmark, type Shelf } from './db';
import { getEmbeddingStats } from './embeddings/embeddingService';
import { ensureSample } from './import/importService';
import { approveProposal, createProposal, undoShelf, type ShelfDraft } from './shelves';
import { search, type SearchResult } from './search/searchService';
import { restriction } from './agent/restrictions';
import { runAgent } from './agent/run';

import { useScope } from './scope';
import type { Navigation, Tab } from './desk';

type Approval = (action: (() => Promise<void>) | null) => void;
const empty = { books: [] as Bookmark[], shelves: [] as Shelf[], revision: 0, undo: '', indexed: 0 };


export function useLibrary() {
  const { db, isSample } = useScope();
  const [library, setLibrary] = useState(empty);
  const [ready, setReady] = useState(false);
  const [problem, report] = useState('');
  const byId = useMemo(() => new Map(library.books.map(b => [b.id!, b])), [library.books]);
  const ids = useMemo(() => new Set(byId.keys()), [byId]);
  async function refresh() {
    const snapshot = await db.transaction('r', db.bookmarks, db.shelves, db.state, async () => {
      const state = await db.state.get('library');
      return {
        books: (await db.bookmarks.toArray()).sort((a, b) => (b.addDate ?? 0) - (a.addDate ?? 0)),
        shelves: await db.shelves.orderBy('updatedAt').reverse().toArray(),
        revision: state?.revision ?? 0, undo: state?.undo?.shelfId ?? '',
      };
    });
    const stats = await getEmbeddingStats(db);
    setLibrary(current => current.revision > snapshot.revision ? current : { ...snapshot, indexed: stats.withEmbedding });
    setReady(true);
    return snapshot.revision;
  }
  useEffect(() => {
    async function start() {
      if (isSample && !(await db.bookmarks.count())) {
        const response = await fetch('/sample-bookmarks.html');
        if (!response.ok) throw new Error('Sample unavailable');
        await ensureSample(await response.text(), db);
      }
      await refresh();
    }
    start().catch(() => report('Unable to open this library. Check storage permissions and reload.'));
  }, []);
  useEffect(() => {
    async function sync() {
      if (ready && await libraryRevision(db) !== library.revision) await refresh();
    }
    const current = () => { void sync().catch(() => report('Unable to update this library. Reload to retry.')); };
    window.addEventListener('focus', current);
    window.addEventListener('pageshow', current);
    return () => { window.removeEventListener('focus', current); window.removeEventListener('pageshow', current); };
  }, [ready, library.revision]);
  return { db, library, byId, ids, refresh, ready, problem };
}
export type Library = ReturnType<typeof useLibrary>;

// Each active pane owns its asynchronous operations. Unmount cancels the pane and revokes pending callbacks.
export function useWorkspace(nav: Navigation, { library, refresh, db }: Library) {
  const isSample = db.sample;
  const { active, patch } = nav;
  const { agent, history, selected, filter } = active;
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [draft, setDraft] = useState<ShelfDraft>();
  const [saving, setSaving] = useState(false);
  const [pending, setPending] = useState<Pick<Tab, 'query' | 'filter' | 'rows'>>();
  const busy = !!pending;
  const running = useRef<AbortController>();
  const approval = useRef<Approval>();
  const didSave = useRef(false);
  const alive = useRef(true);
  const committing = useRef(false);
  const record = (entry: string) => patch(t => ({ activity: [...t.activity.slice(-18), entry] }));
  const select = (ids: number[]) => patch({ selected: ids });
  function cancel() {
    running.current?.abort();
    setPending(undefined);
    if (running.current) {
      const outcome = 'Search stopped.' + (agent ? ' Sent data cannot be recalled.' : '');
      patch(t => ({ pendingQuery: undefined, outcome, activity: [...t.activity.slice(-18), outcome] }));
    }
    if (active.restoreSearch && running.current) patch({ restoreSearch: false });
    running.current = undefined;
    if (approval.current) setDraft(undefined);
    approval.current?.(null);
    approval.current = undefined;
    setStatus('');
  }
  useLayoutEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      running.current?.abort();
      approval.current?.(null);
      approval.current = undefined;
    };
  }, []);
  useEffect(() => {
    if (active.restoreSearch && !agent && active.revision === library.revision) void run(active.query, filter, true);
    else if (!agent && active.launch !== undefined) void run(active.launch);
  }, []);
  useEffect(() => {
    if (active.revision >= library.revision || active.kind === 'review') return;
    if (running.current && !committing.current) cancel();
    const valid = new Set(library.books.map(b => b.id));
    const keep = active.planning && active.pinned?.every(id => valid.has(id));
    const rerun = !agent && (active.kind === 'library' || active.kind === 'search') && !!(active.rows || active.restoreSearch);
    patch({ revision: library.revision, rows: rerun ? [] : undefined, restoreSearch: rerun,
      selected: selected.filter(id => valid.has(id)), proposal: undefined,
      ...(!keep && { plan: undefined, planning: false, pinned: undefined, sheet: false }), history: [], status: undefined, outcome: undefined,
      ...(!rerun && { filter: {}, query: '' }), scroll: 0 });
    if (rerun) void run(active.query, filter, true);
    if (!committing.current) setStatus(active.planning && !keep ? 'A reading source was removed. Select the remaining links to plan again.' : 'Library updated.');
  }, [library.revision, active.revision]);

  async function save(change: ShelfDraft) {
    if (active.kind !== 'review' && nav.desk.tabs.length >= 12 &&
        !nav.desk.tabs.some(t => t.kind === 'shelf' && t.shelfId === change.shelfId)) {
      throw new Error('Close a tab before creating a shelf. No changes saved.');
    }
    const immutable = await createProposal(change, db);
    if (!alive.current) return;
    const saved = await approveProposal(immutable);
    didSave.current = true;
    nav.advance(saved.revision);
    setDraft(undefined);
    await refresh();
    if (!alive.current) return;
    const activity = [...active.activity.slice(-14), 'Validated the reviewed order and library version',
      'Saved ' + saved.bookmarkIds.length + ' links to “' + saved.name + '” in this browser'];
    nav.open('shelf', { shelfId: saved.id, parent: active.kind === 'review' ? active.parent : active.id, activity, revision: saved.revision, scroll: 0, selected: [] },
      active.kind === 'review');
  }
  async function approve() {
    const target = draft ?? active.draft;
    if (committing.current || !target) return;
    committing.current = true;
    setSaving(true);
    setError('');
    try {
      if (approval.current) {
        const allow = approval.current;
        approval.current = undefined;
        allow(async () => { try { await save(target); } finally { committing.current = false; setSaving(false); } });
      } else await save(target);
    } catch (e) {
      setError((e as Error).message);
      if ((e as Error).message.startsWith('Your library changed')) {
        await refresh().catch(() => setError('Could not refresh the library. Keep this draft open and retry.'));
      }
    } finally { if (!running.current) { committing.current = false; setSaving(false); } }
  }
  function decline() {
    if (committing.current) return;
    record('Declined the shelf. No shelf changes saved.');
    approval.current?.(null);
    approval.current = undefined;
    setDraft(undefined);
    setError('');
  }
  async function undo() {
    try {
      await undoShelf(library.revision, db);
      nav.advance(library.revision + 1);
      await refresh();
      if (alive.current) {
        const parent = nav.desk.tabs.find(t => t.id === active.parent && t.id !== active.id);
        const next = parent ?? nav.desk.tabs.find(t => t.kind === 'library');
        if (next) {
          nav.patch(t => ({ activity: [...t.activity, 'Restored the previous shelf state'] }), next.id);
          nav.focus(next.id);
        } else nav.open('library', { activity: ['Restored the previous shelf state'] }, true);
        if (next) nav.reportUndo({ owner: next.id, revision: library.revision + 1 });
      }
    } catch (e) { setError((e as Error).message); }
  }
  function review(ids: number[], edit?: Shelf) {
    setError('');
    if (busy) cancel();
    nav.reportUndo(undefined);
    setDraft(edit ? { shelfId: edit.id, source: edit.source === 'agent' ? 'agent' : 'manual',
      name: edit.name, purpose: edit.purpose, purposeEdited: edit.purposeEdited, orderSource: edit.orderSource,
      bookmarkIds: edit.bookmarkIds, baseRevision: library.revision }
      : { name: '', purpose: '', bookmarkIds: ids, baseRevision: library.revision, source: 'manual' });
  }

  async function run(input: string, filters = filter, restoring = false) {
    cancel();
    const message = input.trim();
    if (!agent || !history.length) patch({ activity: [] });
    if (!message && agent) return;
    setError('');
    if (!restoring) nav.reportUndo(undefined);
    const rule = restriction(agent ? message : '', !!active.rows);
    if (agent && rule.problem) {
      setError(rule.problem);
      record('Restriction unclear. Nothing sent.');
      return;
    }
    const constrained = agent && rule.requested;
    const prior = constrained && rule.within ? active.rows : undefined;
    const priorOrder = new Map(prior?.map((row,i) => [row.id,i]));
    // Pending results belong to this request, never to a restored tab.
    patch({ pendingQuery: message, outcome: undefined, launch: undefined });
    setPending({ query: message, filter: filters, rows: [] });
    didSave.current = false;
    const controller = new AbortController();
    running.current = controller;
    const { signal } = controller;
    setStatus(restoring ? 'Restoring search results…' : 'Searching…');
    const step = (text: string) => {
      if (!signal.aborted) {
        setStatus(text);
        if (text) record(text.replace(/…$/, ''));
      }
    };
    let rows: NonNullable<Tab['rows']> = [];
    const show = (items: SearchResult[]) => {
      if (signal.aborted) return;
      rows = items.map(r => ({ id: r.bookmark.id!, why: r.whyMatched }));
      setPending({ query: message, filter: filters, rows });
    };
    const complete = (status: string, reply?: string, proposal?: ShelfDraft) => {
      signal.throwIfAborted();
      if (proposal) record('Checked ' + proposal.bookmarkIds.length + ' proposed links against search results');
      const outcome = !searched ? 'No search performed.' : rows.length ? rows.length + (rows.length === 1 ? ' link found.' : ' links found.') : 'No matching links.';
      record(outcome);
      patch(t => ({ query: message, rows, filter: filters, status, proposal, outcome, pendingQuery: undefined,
        ...(agent && t.text.trim() === message && { text: '' }),
        ...(!restoring && { scroll: 0, limit: 40 }),
        ...(agent && { selected: proposal?.bookmarkIds ?? [] }),
        ...(reply && { history: [...t.history.slice(-2), { message, reply }] }),
      }));
      setStatus(status);
    };
    let warning = '';
    let candidates: SearchResult[] = [];
    let searched = false;
    async function find(text: string) {
      signal.throwIfAborted();
      const query = constrained ? rule.topic : text;
      const found = await search(query, constrained && rule.domain ? { ...filters, domain: rule.domain } : filters, {
        db, signal, onLexical: constrained ? undefined : show, onFallback: reason => { warning = reason; },
        limit: agent && !constrained ? 10 : library.books.length,
      });
      let items = found;
      if (constrained) {
        items = found.filter(({ bookmark }) => (!prior || priorOrder.has(bookmark.id!)) &&
          (!rule.domain || new URL(bookmark.url).hostname === rule.domain));
        if (prior && !query) items.sort((a,b) => priorOrder.get(a.bookmark.id!)! - priorOrder.get(b.bookmark.id!)!);
        items = items.slice(0, rule.limit ?? 10);
      }
      signal.throwIfAborted();
      show(items);
      candidates = items;
      searched = true;
      record('Found ' + items.length + ' links for “' + (query || rule.domain || 'current results') + '” in ' + (isSample ? 'the sample' : 'your local library'));
      return items.map(r => ({ id: r.bookmark.id!, title: r.bookmark.title, reason: r.whyMatched }));
    }
    async function validated(ids: (number | string)[], name: string, purpose: string) {
      signal.throwIfAborted();
      if (ids.some(id => !candidates.some(r => r.bookmark.id === id))) throw new Error('Unknown saved link.');
      const p = await createProposal({ name, purpose, bookmarkIds: ids as number[], source: 'agent', baseRevision: library.revision }, db);
      signal.throwIfAborted();
      return p.draft;
    }
    let reviewed = false;
    const applied = [prior ? 'Previous results' : 'Sample library', rule.domain, rule.limit && 'up to ' + rule.limit].filter(Boolean).join(' · ');
    let proposal: ShelfDraft | undefined;
    let reply: string | undefined;
    try {
      if (agent && isSample) {
        step('Starting the sample agent…');
        // Publish a suggestion only when its turn is complete and ready to refine.
        reply = await runAgent({
          scope: 'sample', message, history: history.map(t => t.message).slice(-3), signal, search: find, onStep: step,
          propose: async (ids, name, purpose) => {
            proposal = await validated(ids, name, purpose);
          },
          requestApproval: async ({ ids, name, purpose }) => {
            reviewed = true;
            proposal = undefined;
            const change = await validated(ids, name, purpose);
            signal.throwIfAborted();
            return new Promise<(() => Promise<void>) | null>(resolve => {
              approval.current = resolve;
              setDraft(change);
            });
          },
        });
        signal.throwIfAborted();
        if (constrained && !proposal && !reviewed) {
          if (!searched) throw new Error('Search unavailable.');
          reply = applied + '. ' + (rows.length ? rows.length + (rows.length === 1 ? ' link.' : ' links.') : 'No matching links.');
        }
      } else await find(message);
      signal.throwIfAborted();
      const current = await libraryRevision(db);
      signal.throwIfAborted();
      if (current !== library.revision && !didSave.current) {
        patch({ rows: undefined, proposal: undefined, selected: [], plan: undefined, planning: false });
        throw new Error('Library changed during search.');
      }
      complete(warning, reply, proposal);
    } catch (e) {
      if (signal.aborted) return;
      patch({ pendingQuery: undefined });
      record('Search interrupted: ' + (agent ? 'sample agent unavailable.' : 'local search failed.'));
      if ((e as Error).message.startsWith('Library changed')) { setError('Library changed. Run your search again.'); return; }
      if (agent) {
        if (approval.current) decline();
        if ((e as Error).message.includes('save may have completed')) {
          await refresh();
          setError('Save unconfirmed. Check your shelves before trying again.');
          return;
        }
        setStatus('Sample agent unavailable. Searching locally…');
        try {
          patch({ pendingQuery: message });
          await find(message);
          if (await libraryRevision(db) !== library.revision) throw new Error('Library changed.');
          complete('Sample agent unavailable. Showing local search instead.' + (constrained ? ' ' + applied : ''));
        } catch {
          if (!signal.aborted) {
            patch({ pendingQuery: undefined });
            record('Local search failed.');
            setError('Search unavailable. Check your library and try again.');
          }
        }
      } else setError((e as Error).message);
    } finally {
      if (running.current === controller) {
        if (restoring) patch({ restoreSearch: false });
        running.current = undefined;
        committing.current = false;
        setSaving(false);
        setPending(undefined);
        setStatus('');
      }
    }
  }

  return { error, setError, status: busy || status ? status : error ? '' : active.status, pending, busy, cancel, record, run, select,
    toggle: (id: number) => select(selected.includes(id) ? selected.filter(n => n !== id) : [...selected, id]),
    review, draft, setDraft, saving, approve, decline, locked: !!approval.current, undo };
}
