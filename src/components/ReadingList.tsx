import { useEffect, useRef, useState } from 'react';
import { BookOpen, ListOrdered, Monitor, X } from 'lucide-react';
import { availability, nanoOrder, type Availability } from '../nano';
import { connections, purposeFor, readingOrder, refine, type Link } from '../research';
import type { ShelfDraft } from '../shelves';
import type { Plan } from '../desk';

interface Props {
  books: Link[];
  topic: string;
  revision: number;
  close: () => void;
  plan?: Plan;
  remember: (plan: Plan) => void;
  review: (draft: ShelfDraft, plan: Plan, steps: string[]) => void;
}

export default function ReadingList({ books, topic, revision, close, review, plan, remember }: Props) {
  const [baseRevision] = useState(revision);
  const [initial] = useState(() => readingOrder(books.slice(0, 12)));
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
  const ctrl = useRef<AbortController>();
  const snapshot = (): Plan => ({ resume: plan?.resume, ids: items.map(t => t.book.id), stages: items.map(t => t.role), goal, nano: used, notes: steps });
  useEffect(() => {
    void availability().then(detect);
    return () => { ctrl.current?.abort(); ctrl.current = undefined; };
  }, []);
  useEffect(() => {
    if (steps.length || goal !== initialGoal.current || plan) remember(snapshot());
  }, [items, goal, steps, used]);
  function log(message: string) {
    record(previous => [...previous.slice(-5), message]);
  }
  function narrow() {
    try {
      const next = refine(items, value);
      if (!next.length) { tell('No matches. Your list is unchanged.'); return; }
      set(next);
      log(value.trim() + ' · ' + next.length + ' remaining');
      write('');
      tell('');
    } catch (e) { tell((e as Error).message); }
  }
  function cancel() {
    ctrl.current?.abort();
    ctrl.current = undefined;
    wait(false);
    tell('Cancelled. Your list is unchanged.');
    void availability().then(detect);
  }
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
      set(next);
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
        void availability().then(detect);
      }
    }
  }
  const enabled = support && support !== 'unavailable';
  return <aside className="planner" aria-label="Draft reading list" onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); close(); } }}>
    <header><BookOpen /><h2>Draft reading list</h2><button className="icon" aria-label="Cancel" title="Close plan" onClick={close}><X /></button></header>
    <fieldset disabled={running}>
      <label>Reading goal<input value={goal} maxLength={100} onChange={e => rename(e.target.value)} /></label>
      {books.length > initial.length && <small>Using the first 12 of {books.length} links.</small>}
      <div className="nano">
        {!support ? <small>Checking this browser…</small> : enabled ? <>
          <button className="outline" type="button" onClick={arrange} disabled={!goal.trim()}>
            <ListOrdered />{support === 'available' ? 'Arrange with Gemini Nano' : 'Set up and run Gemini Nano'}</button>
          <small><Monitor />{support === 'available' ? 'Available on this device' : support === 'downloading' ? 'Chrome is downloading the model' : 'Optional download'} · Uses saved metadata</small>
          {support !== 'available' && <small>Setup may take several GB and many minutes. Chrome may continue downloading after you stop.</small>}
        </> : <small>Gemini Nano is unavailable in this browser. You can still refine and save this list.</small>}
      </div>
    </fieldset>
    {running && <button className="outline" onClick={cancel}>Stop Gemini Nano</button>}
    <p role="status">{status}</p>
    <h3>Draft order · {items.length} <small>{used ? 'Gemini Nano' : plan && !steps.length ? 'Current order' : 'Title rules'}</small></h3>
    <ol className="reading">{items.map(({ book, role }, i) => <li key={book.id}>
      <span className="ordinal">{i + 1}</span><div className="grow">
        <a target="_blank" rel="noreferrer" href={book.url}>{book.title}</a>
      </div><small className="stage">{role}</small>
    </li>)}</ol>
    <form className="refine" onSubmit={e => { e.preventDefault(); narrow(); }}>
      <input value={value} maxLength={100} aria-label="Refine reading list" disabled={running}
        placeholder="“only docs” or “first 3”" onChange={e => write(e.target.value)} />
      <button disabled={!value.trim() || running}>Refine</button>
    </form>
    {!!steps.length && <div className="trail">{steps.map((entry, i) => <small key={i}>{entry}</small>)}
      <button disabled={running} onClick={() => { set(initial); record([]); mark(false); tell(''); write(''); }}>Reset order and filters</button></div>}
    <Evidence books={items.map(r => r.book)} />
    <footer>
      <button className="primary" disabled={running || !goal.trim()} onClick={() => review({
        name: goal.trim(), purpose: purposeFor(items), source: used ? 'agent' : 'manual',
        bookmarkIds: items.map(item => item.book.id), baseRevision,
      }, snapshot(), ['Grouped ' + initial.length + ' links using title keywords', ...steps])}>Review reading list</button></footer>
  </aside>;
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
