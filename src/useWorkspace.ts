import { useEffect, useRef, useState } from 'react';
import { db, inExtension, isSample, type Bookmark, type Shelf } from './db';
import { getEmbeddingStats } from './embeddings/embeddingService';
import { ensureSample } from './import/importService';
import { approveProposal, createProposal, undoShelf, type ShelfDraft } from './shelves';
import { search, type SearchResult, type SearchFilters } from './search/searchService';
import { runAgent } from './agent/run';

type Approval = (action: (() => Promise<void>) | null) => void;
type Turn = { message: string; reply: string };
const empty = { books: [] as Bookmark[], shelves: [] as Shelf[], revision: 0, undo: '', indexed: 0 };

export function useWorkspace() {
  const [library, setLibrary] = useState(empty);
  const [ready, setReady] = useState(false);
  const [active, setActive] = useState('');
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [activity, trace] = useState<string[]>([]);
  const record = (entry: string) => trace(prev => [...prev.slice(-11), entry]);
  const [filter, setFilter] = useState<SearchFilters>({});
  const [rows, setRows] = useState<SearchResult[]>();
  const [query, setQuery] = useState('');
  const [history, setHistory] = useState<Turn[]>([]);
  const [agent, setAgent] = useState(isSample && location.pathname !== '/search');
  const [selected, select] = useState<number[]>([]);
  const [draft, setDraft] = useState<ShelfDraft>();
  const [proposal, suggest] = useState<ShelfDraft>();
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const running = useRef<AbortController>();
  const approval = useRef<Approval>();
  const shelf = library.shelves.find(s => s.id === active);
  const byId = new Map(library.books.map(b => [b.id!, b]));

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
    setLibrary({ ...snapshot, indexed: stats.withEmbedding });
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
      if (inExtension && location.hash.startsWith('#capture=')) {
        const id = Number(location.hash.slice(9));
        if (Number.isSafeInteger(id) && await db.bookmarks.get(id)) select([id]);
        window.history.replaceState(null, '', location.pathname);
      }
    }
    start().catch(() => setError('Unable to open this library. Check site storage permissions and reload.'));
    return () => running.current?.abort();
  }, []);
  useEffect(() => {
    if (!inExtension || !ready || busy || draft || saving) return;
    const onFocus = async () => {
      if (((await db.state.get('library'))?.revision ?? 0) === library.revision) return;
      await refresh();
      open();
      setStatus('Updated with changes from another window.');
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [ready, busy, draft, saving, library.revision]);

  function cancel() {
    running.current?.abort();
    running.current = undefined;
    if (approval.current) setDraft(undefined);
    approval.current?.(null);
    approval.current = undefined;
    setBusy(false);
    setStatus('');
  }
  function open(id = '') {
    cancel();
    trace([]);
    setActive(id);
    select([]);
    setRows(undefined);
    setQuery('');
    setFilter({});
    setHistory([]);
    suggest(undefined);
    setError('');
    window.scrollTo(0, 0);
  }
  async function save(change: ShelfDraft) {
    const immutable = await createProposal(change);
    const saved = await approveProposal(immutable);
    setDraft(undefined);
    await refresh();
    open(saved.id);
    trace([...activity.slice(-10), 'Validated the reviewed order and library version',
      'Saved ' + saved.bookmarkIds.length + ' links to “' + saved.name + '” in this browser']);
    setStatus('Shelf saved in this browser.');
  }
  async function approve() {
    if (saving || !draft) return;
    setSaving(true);
    try {
      if (approval.current) {
        approval.current(() => save(draft));
        approval.current = undefined;
        setDraft(undefined);
      } else await save(draft);
    } catch (e) { setError((e as Error).message); }
    finally { setSaving(false); }
  }
  function decline() {
    if (saving) return;
    record('Declined the shelf. No shelf changes saved.');
    approval.current?.(null);
    approval.current = undefined;
    setDraft(undefined);
    setError('');
  }
  async function undo() {
    try {
      await undoShelf(library.revision);
      await refresh();
      open();
      record('Restored the previous shelf state');
      setStatus('Last shelf change undone.');
    } catch (e) { setError((e as Error).message); }
  }
  function review(ids: number[], edit?: Shelf) {
    setError('');
    if (busy) cancel();
    setDraft(edit ? { shelfId: edit.id, source: edit.source === 'agent' ? 'agent' : 'manual',
      name: edit.name, purpose: edit.purpose, bookmarkIds: edit.bookmarkIds, baseRevision: library.revision }
      : { name: '', purpose: '', bookmarkIds: ids, baseRevision: library.revision, source: 'manual' });
  }

  async function run(input: string, filters = filter) {
    cancel();
    const message = input.trim();
    if (!agent || !history.length) trace([]);
    if (!message && agent) return;
    setError('');
    setQuery(message);
    setRows([]);
    suggest(undefined);
    if (agent) select([]);
    const controller = new AbortController();
    running.current = controller;
    const { signal } = controller;
    setBusy(true);
    const step = (text: string) => {
      if (!signal.aborted) {
        setStatus(text);
        if (text) record(text.replace(/…$/, ''));
      }
    };
    const show = (items: SearchResult[]) => { if (!signal.aborted) setRows(items); };
    let warning = '';
    let candidates: SearchResult[] = [];
    async function find(text: string) {
      signal.throwIfAborted();
      setQuery(text);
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
          suggest(pending);
          record('Checked ' + pending.bookmarkIds.length + ' proposed links against search results');
        }
        setHistory(prev => [...prev.slice(-2), { message, reply }]);
      } else await find(message);
      step(warning);
    } catch (e) {
      if (signal.aborted) return;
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
        running.current = undefined;
        setBusy(false);
      }
    }
  }

  return { library, refresh, ready, open, shelf, byId, error, setError, status, busy, cancel, agent, activity, record,
    switchMode: (value: boolean) => { open(); setAgent(value); }, history, run, rows, query, filter,
    filterBy: (next: SearchFilters, input: string) => { setFilter(next); void run(input, next); },
    selected, select, toggle: (id: number) => select(selected.includes(id) ? selected.filter(n => n !== id) : [...selected, id]),
    review, draft, setDraft, proposal, saving, approve, decline, locked: !!approval.current, undo };
}
