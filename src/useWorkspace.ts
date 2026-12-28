import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { db, libraryRevision, isSample, type Bookmark, type Shelf } from './db';
import { getEmbeddingStats } from './embeddings/embeddingService';
import { ensureSample } from './import/importService';
import { approveProposal, createProposal, undoShelf, type ShelfDraft } from './shelves';
import { search, type SearchResult } from './search/searchService';
import { runAgent } from './agent/run';

import type { Navigation } from './desk';

type Approval = (action: (() => Promise<void>) | null) => void;
const empty = { books: [] as Bookmark[], shelves: [] as Shelf[], revision: 0, undo: '', indexed: 0 };


export function useLibrary() {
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
    const stats = await getEmbeddingStats();
    setLibrary(current => current.revision > snapshot.revision ? current : { ...snapshot, indexed: stats.withEmbedding });
    setReady(true);
  }
  useEffect(() => {
    async function start() {
      if (isSample) {
        const response = await fetch('/sample-bookmarks.html');
        if (!response.ok) throw new Error('Sample unavailable');
        await ensureSample(await response.text());
      }
      await refresh();
    }
    start().catch(() => report('Unable to open this library. Check storage permissions and reload.'));
  }, []);
  useEffect(() => {
    async function sync() {
      if (ready && await libraryRevision() !== library.revision) await refresh();
    }
    const current = () => { void sync().catch(() => report('Unable to update this library. Reload to retry.')); };
    window.addEventListener('focus', current);
    window.addEventListener('pageshow', current);
    return () => { window.removeEventListener('focus', current); window.removeEventListener('pageshow', current); };
  }, [ready, library.revision]);
  return { library, byId, ids, refresh, ready, problem };
}
export type Library = ReturnType<typeof useLibrary>;

// Each active pane owns its asynchronous operations. Unmount cancels the pane and revokes pending callbacks.
export function useWorkspace(nav: Navigation, { library, refresh }: Library) {
  const { active, patch } = nav;
  const { agent, history, selected, filter } = active;
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [draft, setDraft] = useState<ShelfDraft>();
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const running = useRef<AbortController>();
  const approval = useRef<Approval>();
  const didSave = useRef(false);
  const alive = useRef(true);
  const committing = useRef(false);
  const record = (entry: string) => patch(t => ({ activity: [...t.activity.slice(-18), entry] }));
  const select = (ids: number[]) => patch({ selected: ids });
  function cancel() {
    running.current?.abort();
    if (agent && running.current) patch({ rows: undefined, proposal: undefined, query: '' });
    if (active.restoreSearch && running.current) patch({ restoreSearch: false });
    running.current = undefined;
    if (approval.current) setDraft(undefined);
    approval.current?.(null);
    approval.current = undefined;
    setBusy(false);
    setStatus('');
  }
  useLayoutEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (running.current && agent) patch({ rows: undefined, query: '', proposal: undefined });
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
    if (active.revision === library.revision || active.kind === 'review') return;
    if (running.current && !committing.current) cancel();
    const valid = new Set(library.books.map(b => b.id));
    const keep = active.planning && active.pinned?.every(id => valid.has(id));
    patch({ revision: library.revision, rows: undefined, restoreSearch: false, selected: selected.filter(id => valid.has(id)), proposal: undefined,
      ...(!keep && { plan: undefined, planning: false, pinned: undefined, sheet: false }), history: [], filter: {}, query: '', scroll: 0 });
    if (!committing.current) setStatus(active.planning && !keep ? 'A reading source was removed. Select the remaining links to plan again.' : 'Library updated. Review your sources again.');
  }, [library.revision, active.revision]);

  async function save(change: ShelfDraft) {
    const immutable = await createProposal(change);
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
      active.kind === 'review' || nav.desk.tabs.length === 12);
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
      await undoShelf(library.revision);
      nav.advance(library.revision + 1);
      await refresh();
      if (alive.current) {
        const parent = nav.desk.tabs.find(t => t.id === active.parent && t.id !== active.id);
        const next = parent ?? nav.desk.tabs.find(t => t.kind === 'library');
        if (next) {
          nav.patch(t => ({ activity: [...t.activity, 'Restored the previous shelf state'] }), next.id);
          nav.focus(next.id);
        } else nav.open('library', { activity: ['Restored the previous shelf state'] }, true);
        nav.say('Last shelf change undone.');
      }
    } catch (e) { setError((e as Error).message); }
  }
  function review(ids: number[], edit?: Shelf) {
    setError('');
    if (busy) cancel();
    setDraft(edit ? { shelfId: edit.id, source: edit.source === 'agent' ? 'agent' : 'manual',
      name: edit.name, purpose: edit.purpose, orderSource: edit.orderSource, bookmarkIds: edit.bookmarkIds, baseRevision: library.revision }
      : { name: '', purpose: '', bookmarkIds: ids, baseRevision: library.revision, source: 'manual' });
  }

  async function run(input: string, filters = filter, restoring = false) {
    cancel();
    const message = input.trim();
    if (!agent || !history.length) patch({ activity: [] });
    if (!message && agent) return;
    setError('');
    patch({ query: message, text: agent ? '' : message, rows: [], proposal: undefined,
      ...(!restoring && { scroll: 0, limit: 40 }),
      revision: library.revision, launch: undefined, restoreSearch: restoring,
      selected: agent ? [] : selected, filter: filters });
    didSave.current = false;
    const controller = new AbortController();
    running.current = controller;
    const { signal } = controller;
    setBusy(true);
    if (restoring) setStatus('Restoring search results…');
    const step = (text: string) => {
      if (!signal.aborted) {
        setStatus(text);
        if (text) record(text.replace(/…$/, ''));
      }
    };
    const show = (items: SearchResult[]) => { if (!signal.aborted) patch({ rows: items.map(r => ({ id: r.bookmark.id!, why: r.whyMatched })) }); };
    let warning = '';
    let candidates: SearchResult[] = [];
    async function find(text: string) {
      signal.throwIfAborted();
      if (!agent) patch({ query: text });
      const items = await search(text, filters, {
        signal, onLexical: show, onFallback: reason => { warning = reason; }, limit: agent ? 10 : library.books.length,
      });
      signal.throwIfAborted();
      show(items);
      candidates = items;
      record('Found ' + items.length + ' links for “' + text + '” in ' + (isSample ? 'the sample' : 'your local library'));
      return items.map(r => ({ id: r.bookmark.id!, title: r.bookmark.title, reason: r.whyMatched }));
    }
    async function validated(ids: (number | string)[], name: string, purpose: string) {
      signal.throwIfAborted();
      if (ids.some(id => !candidates.some(r => r.bookmark.id === id))) throw new Error('Unknown saved link.');
      const p = await createProposal({ name, purpose, bookmarkIds: ids as number[], source: 'agent', baseRevision: library.revision });
      signal.throwIfAborted();
      return p.draft;
    }
    try {
      if (agent && isSample) {
        step('Starting the sample agent…');
        // Publish a suggestion only when its turn is complete and ready to refine.
        let pending: ShelfDraft | undefined;
        const reply = await runAgent({
          scope: 'sample', message, history: history.map(t => t.message).slice(-3), signal, search: find, onStep: step,
          propose: async (ids, name, purpose) => {
            pending = await validated(ids, name, purpose);
          },
          requestApproval: async ({ ids, name, purpose }) => {
            pending = undefined;
            const change = await validated(ids, name, purpose);
            signal.throwIfAborted();
            return new Promise<(() => Promise<void>) | null>(resolve => {
              approval.current = resolve;
              setDraft(change);
            });
          },
        });
        signal.throwIfAborted();
        if (pending) {
          select(pending.bookmarkIds);
          patch({ proposal: pending });
          record('Checked ' + pending.bookmarkIds.length + ' proposed links against search results');
        }
        patch(t => ({ history: [...t.history.slice(-2), { message, reply }] }));
      } else await find(message);
      signal.throwIfAborted();
      const current = await libraryRevision();
      signal.throwIfAborted();
      if (current !== library.revision && !didSave.current) {
        patch({ rows: undefined, proposal: undefined, selected: [], plan: undefined, planning: false });
        throw new Error('Library changed during search.');
      }
      if (!signal.aborted) step(warning);
    } catch (e) {
      if (signal.aborted) return;
      if ((e as Error).message.startsWith('Library changed')) { setError('Library changed. Run your search again.'); return; }
      if (agent) {
        if (approval.current) decline();
        if ((e as Error).message.includes('save may have completed')) {
          await refresh();
          setError('Save unconfirmed. Check your shelves before trying again.');
          return;
        }
        setStatus('Sample agent unavailable. Showing local search instead.');
        try { await find(message); } catch { setError('Try a shorter search or change the filters.'); }
      } else setError((e as Error).message);
    } finally {
      if (running.current === controller) {
        if (restoring) patch({ restoreSearch: false });
        running.current = undefined;
        committing.current = false;
        setSaving(false);
        setBusy(false);
      }
    }
  }

  return { error, setError, status, busy, cancel, record, run, select,
    toggle: (id: number) => select(selected.includes(id) ? selected.filter(n => n !== id) : [...selected, id]),
    review, draft, setDraft, saving, approve, decline, locked: !!approval.current, undo };
}
