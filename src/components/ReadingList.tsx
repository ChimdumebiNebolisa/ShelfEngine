import { useEffect, useLayoutEffect, useRef, useState, type DragEvent } from 'react';
import { ArrowDown, ArrowUp, ListOrdered, X } from 'lucide-react';
import { availability, nanoOrder, type Availability } from '../nano';
import { connections, purposeFor, readingOrder, refine, type Link } from '../research';
import type { ShelfDraft } from '../shelves';
import type { Plan } from '../desk';
import { inExtension, isSample, libraryRevision } from '../db';
import './planning.css';

export const libraryLabel = inExtension ? 'Extension library' : isSample ? 'Sample library' : 'My library';

interface Props {
  settings?: () => void;
  books: Link[];
  topic: string;
  revision: number;
  close: () => void;
  plan?: Plan;
  remember: (plan: Plan) => void;
  review: (draft: ShelfDraft, plan: Plan, steps: string[]) => void;
}

export default function ReadingList({ books, topic, revision, close, review, plan, remember, settings }: Props) {
  const [baseRevision] = useState(revision);
  const [initial] = useState(() => readingOrder(books));
  const [items, set] = useState(() => {
    if (!plan) return initial;
    const saved = plan.ids.flatMap((id, i) => {
      const book = books.find(b => b.id === id);
      return book ? [{ book, role: plan.stages[i] }] : [];
    });
    return saved.length === plan.ids.length ? saved : initial;
  });
  const [goal, rename] = useState(() => {
    const folder = initial[0]?.book.folderPath?.trim();
    const sharedFolder = folder && initial.every(({ book }) => book.folderPath?.trim() === folder);
    return plan?.goal ?? (topic.trim() || (sharedFolder ? folder : 'Reading list')).slice(0, 100);
  });
  const initialGoal = useRef(goal);
  const [value, write] = useState('');
  const [support, detect] = useState<Availability>();
  const [status, tell] = useState('');
  const [running, wait] = useState(false);
  const [steps, record] = useState<string[]>(plan?.notes ?? []);
  const [used, mark] = useState(plan?.nano ?? false);
  const [edited, edit] = useState(plan?.edited ?? false);
  const ctrl = useRef<AbortController>();
  const check = useRef(0);
  function checkSupport() {
    const id = ++check.current;
    void availability().then(state => { if (id === check.current) detect(state); });
  }
  const snapshot = (): Plan => ({ resume: plan?.resume, ids: items.map(t => t.book.id), stages: items.map(t => t.role), goal, nano: used, edited, notes: steps });
  useLayoutEffect(() => {
    checkSupport();
    return () => { check.current++; ctrl.current?.abort(); ctrl.current = undefined; };
  }, [revision]);
  useEffect(() => {
    if (steps.length || goal !== initialGoal.current || plan) remember(snapshot());
  }, [items, goal, steps, used, edited]);
  function log(message: string) {
    record(previous => [...previous.slice(-5), message]);
  }
  function narrow() {
    try {
      const next = refine(items, value);
      if (!next.length) { tell('No matches. Your list is unchanged.'); return; }
      interrupt();
      if (next.length !== items.length || next.some((row, i) => row !== items[i])) edit(true);
      set(next);
      log(value.trim() + ' · ' + next.length + ' remaining');
      write('');
      tell('');
    } catch (e) { tell((e as Error).message); }
  }
  function interrupt() {
    if (!ctrl.current) return;
    ctrl.current.abort();
    ctrl.current = undefined;
    wait(false);
    checkSupport();
    tell('Cancelled. Chrome may keep downloading. No suggestion applied.');
  }
  function update(from: number, to?: number) {
    interrupt();
    const next = items.slice();
    const [row] = next.splice(from, 1);
    if (to !== undefined) next.splice(to, 0, row);
    log(to === undefined ? 'Removed source ' + (from + 1) : 'Moved source ' + (from + 1) + ' to ' + (to + 1));
    set(next);
    edit(true);
    tell(to === undefined ? next.length + ' remaining' : 'Moved to position ' + (to + 1) + ' of ' + items.length);
  }
  const drag = useOrderDrag(update);
  async function arrange() {
    if (ctrl.current) return;
    const task = new AbortController();
    ctrl.current = task;
    wait(true);
    tell('Starting Gemini Nano…');
    try {
      const next = await nanoOrder(items.map(item => item.book), goal, task.signal, (value, step) => {
        if (task.signal.aborted || ctrl.current !== task) return;
        tell(value == null ? 'Organizing with Gemini Nano · ' + step + ' of ' + items.length : value >= 1 ? 'Download complete. Preparing the model…' : 'Preparing Gemini Nano · ' + Math.round(value * 100) + '%');
      });
      task.signal.throwIfAborted();
      if (await libraryRevision() !== baseRevision) {
        if (ctrl.current === task) tell('Your library changed. Reopen the planner to use current links.');
        return;
      }
      task.signal.throwIfAborted();
      set(next);
      edit(false);
      mark(true);
      log('Gemini Nano · verified all ' + next.length + ' source references');
      tell('Gemini Nano suggested this order. Check the reading stages.');
    } catch (e) {
      if (ctrl.current === task) {
        const detail: Record<string,string> = {
          InvalidResponseError: 'No usable answer from Gemini Nano. Invalid source or stage.',
          TimeoutError: 'Setup or inference timed out.',
          NotAllowedError: 'Chrome refused model setup.',
          QuotaExceededError: 'The list exceeds Chrome’s model limit.',
        };
        tell((detail[(e as Error).name] || 'No usable answer from Gemini Nano.') + ' Kept the previous order.');
        log('Gemini Nano did not change the list.');
      }
    } finally {
      if (ctrl.current === task) {
        ctrl.current = undefined;
        wait(false);
        checkSupport();
      }
    }
  }
  const enabled = support && support !== 'unavailable';
  const overLimit = items.length > 12;
  return <aside className="planner" aria-label="Draft reading list" onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); interrupt(); close(); } }}>
    <header><h2>Draft reading list</h2><button className="icon" aria-label="Cancel" title="Close plan" onClick={() => { interrupt(); close(); }}><X /></button></header>
    <small>{libraryLabel} · {items.length} {items.length === 1 ? 'link' : 'links'} · Limit 12</small>
    <label>Reading goal<input value={goal} maxLength={100} onChange={e => { interrupt(); rename(e.target.value); }} /></label>
    <h3>Draft order · {items.length} <small>{edited ? 'Edited by you' : used ? steps.length ? 'Gemini Nano' : 'Restored Nano order' : 'Title rules'}</small></h3>
    {overLimit && <p role="alert">Choose up to 12 links before arranging or reviewing.</p>}
    <ol className="reading">{items.map(({ book, role }, i) => <li key={book.id} {...drag(i, items.length)}>
      <span className="ordinal">{i + 1}</span><div className="grow">
        <a target="_blank" rel="noreferrer" href={book.url}>{book.title}</a>
        <small>{book.domain}</small><span className="stage">{role}</span>
      </div>
      <OrderButtons index={i} label={book.title} count={items.length} update={update} keepOne />
    </li>)}</ol>
    <form className="refine" onSubmit={e => { e.preventDefault(); narrow(); }}>
      <label className="grow">Refine reading list<input value={value} maxLength={100}
        placeholder="“only docs” or “first 3”" onChange={e => { interrupt(); write(e.target.value); }} /></label>
      <button className="refineAction" disabled={!value.trim()}>Refine</button>
    </form>
    <div className="nano">
      {!support ? <small>Checking this browser…</small> : enabled ? <>
        {running ? <button className="outline" onClick={interrupt}>Stop Gemini Nano</button> :
          <button className="outline" type="button" onClick={arrange} disabled={!goal.trim() || overLimit}>
            <ListOrdered />{support === 'available' ? 'Arrange with Gemini Nano' : 'Set up and run Gemini Nano'}</button>}
        <small>{support === 'available' ? 'Available on this device' : support === 'downloading' ? 'Chrome is downloading the model' : 'Optional download'} · Uses your goal and saved metadata</small>
        {support !== 'available' && <small>Setup may take several GB and many minutes. Chrome may continue downloading after you stop.</small>}
      </> : <small>Gemini Nano is unavailable in this browser. You can still arrange links by hand.</small>}
    </div>
    <p role="status">{status}</p>
    {!!steps.length && <div className="trail">
      <details><summary>Plan activity · {steps.length}</summary>{steps.map((entry, i) => <small key={i}>{entry}</small>)}</details>
      <button onClick={() => { interrupt(); set(initial); record([]); mark(false); edit(false); tell(''); write(''); }}>Reset order and filters</button>
    </div>}
    <Evidence books={items.map(r => r.book)} />
    {settings && <button className="planSettings" onClick={() => { interrupt(); settings(); }}>On-device AI settings</button>}
    <footer>
      <button className="primary" disabled={running || !goal.trim() || !items.length || overLimit} onClick={() => review({
        name: goal.trim(), purpose: purposeFor(items), source: used && !edited ? 'agent' : 'manual',
        orderSource: edited ? 'edited' : used ? 'nano' : 'rules',
        bookmarkIds: items.map(item => item.book.id), baseRevision,
      }, snapshot(), ['Grouped ' + initial.length + ' links using title keywords', ...steps])}>Review reading list</button></footer>
  </aside>;
}

type Update = (from: number, to?: number) => void;

export function useOrderDrag(update: Update) {
  const from = useRef<number>();
  return (index: number, count: number, locked = false) => ({
    draggable: !locked && count > 1,
    onDragStart: (e: DragEvent) => {
      if (e.target !== e.currentTarget) { e.preventDefault(); return; }
      from.current = index;
      e.dataTransfer.effectAllowed = 'move';
    },
    onDragEnd: () => { from.current = undefined; },
    onDragOver: (e: DragEvent) => { if (!locked && from.current !== undefined) e.preventDefault(); },
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      const source = from.current;
      from.current = undefined;
      if (!locked && source !== undefined && source !== index) update(source, index);
    },
  });
}

export function OrderButtons({ index, label, count, update, keepOne, busy }: {
  index: number; label: string; count: number; update: Update; keepOne?: boolean; busy?: boolean;
}) {
  function apply(button: HTMLButtonElement, to?: number) {
    const list = button.closest('ol');
    update(index, to);
    requestAnimationFrame(() => {
      if (!list?.isConnected || (button.isConnected && !button.disabled)) return;
      const row = list.children[to ?? Math.min(index, count - 2)];
      const target = row?.querySelector<HTMLElement>('button:enabled') ?? row?.querySelector('a') ??
        list.closest('dialog')?.querySelector<HTMLInputElement>('input');
      target?.focus();
    });
  }
  return <div className="group orderButtons">
    <button aria-label={'Move up ' + label} disabled={busy || index === 0} onClick={e => apply(e.currentTarget, index - 1)}><ArrowUp /></button>
    <button aria-label={'Move down ' + label} disabled={busy || index === count - 1} onClick={e => apply(e.currentTarget, index + 1)}><ArrowDown /></button>
    <button aria-label={'Remove ' + label} disabled={busy || (keepOne && count === 1)} onClick={e => apply(e.currentTarget)}><X /></button>
  </div>;
}

// Every comparison and citation is rebuilt from the current order, including after manual edits.
export function Evidence({ books }: { books: Link[] }) {
  const shared = connections(books.map(book => ({book})));
  if (!shared.length) return null;
  const [term, refs] = shared[0];
  const domains = new Set(refs.map(n => books[n - 1].domain));
  const labels = (indexes: number[]) => indexes.slice(0, 6).map(n =>
    <button key={n} type="button" title={books[n - 1].title} onClick={event => {
      const scope = event.currentTarget.closest('.planner, .reviewPage, .collection');
      const link = scope?.querySelectorAll<HTMLAnchorElement>('.reading a, .bookmarks a, .review a')[n - 1];
      link?.scrollIntoView({block: 'center'});
      link?.focus({preventScroll: true});
    }} aria-label={'Show source ' + n + ' · ' + books[n - 1].title}>[{n}]</button>);
  return <aside className="evidence" aria-label="Connections across saved links">
    <strong>What connects these links</strong>
    <p>“{term}” appears in the titles or tags of {refs.length} links across {domains.size === 1 ? 'one site' : domains.size + ' sites'}. {labels(refs)}</p>
    {shared.slice(1,2).map(([word, ids]) => <span key={word}>{word} {labels(ids)}</span>)}
  </aside>;
}
