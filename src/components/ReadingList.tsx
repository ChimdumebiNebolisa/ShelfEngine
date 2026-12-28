import { useEffect, useRef, useState } from 'react';
import { availability, nanoOrder, type Availability } from '../nano';
import { connections, purposeFor, readingOrder, refine, type Link } from '../research';
import type { ShelfDraft } from '../shelves';
import Dialog from './Dialog';

interface Props {
  books: Link[];
  topic: string;
  revision: number;
  close: () => void;
  review: (draft: ShelfDraft, steps: string[]) => void;
}

export default function ReadingList({ books, topic, revision, close, review }: Props) {
  const [baseRevision] = useState(revision);
  const [initial] = useState(() => readingOrder(books.slice(0, 12)));
  const [items, set] = useState(initial);
  const [goal, rename] = useState(() => {
    const folder = initial[0]?.book.folderPath?.trim();
    const sharedFolder = folder && initial.every(({ book }) => book.folderPath?.trim() === folder);
    return (topic.trim() || (sharedFolder ? folder : 'Reading list')).slice(0, 100);
  });
  const [value, write] = useState('');
  const [support, detect] = useState<Availability>();
  const [status, tell] = useState('');
  const [running, wait] = useState(false);
  const [steps, record] = useState<string[]>([]);
  const [used, mark] = useState(false);
  const ctrl = useRef<AbortController>();
  useEffect(() => {
    void availability().then(detect);
    return () => ctrl.current?.abort();
  }, []);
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
    const task = new AbortController();
    ctrl.current = task;
    wait(true);
    tell('Starting Gemini Nano…');
    let deadline = setTimeout(() => task.abort(), support === 'available' ? 120000 : 2400000);
    try {
      const next = await nanoOrder(items.map(item => item.book), goal, task.signal, (value, step) => {
        // Only time out a stalled download. Chrome may need many minutes on a slow connection.
        clearTimeout(deadline);
        deadline = setTimeout(() => task.abort(), value == null ? 120000 : 2400000);
        tell(value == null ? 'Organizing with Gemini Nano · ' + step + ' of ' + items.length : value >= 1 ? 'Download complete. Preparing the model…' : 'Preparing Gemini Nano · ' + Math.round(value * 100) + '%');
      });
      task.signal.throwIfAborted();
      set(next);
      mark(true);
      log('Gemini Nano · verified all ' + next.length + ' source references');
      tell('Gemini Nano suggested this order. Check the reading stages.');
    } catch {
      if (ctrl.current === task) {
        tell(task.signal.aborted ? 'Setup timed out. Your list is unchanged.' : 'No usable answer from Gemini Nano. Kept the previous order.');
        log('Gemini Nano did not change the list.');
      }
    } finally {
      clearTimeout(deadline);
      if (ctrl.current === task) {
        ctrl.current = undefined;
        wait(false);
        void availability().then(detect);
      }
    }
  }
  const enabled = support && support !== 'unavailable';
  return <Dialog title="Plan a reading list" close={() => { ctrl.current?.abort(); close(); }}>
    <fieldset disabled={running}>
      <label>Reading goal<input value={goal} maxLength={100} onChange={e => rename(e.target.value)} /></label>
      <p className="caption">{books.length > initial.length && 'Using the first 12 of ' + books.length + ' links. '}
        {used ? 'Gemini Nano suggested the stages.' : 'Reading stages use title keywords.'} Based on saved metadata only.</p>
      <div className="nano">
        {!support ? <small>Checking this browser…</small> : enabled ? <>
          <small>Gemini Nano runs here in Chrome. It uses your goal, titles, sites, tags and folders.
            {support !== 'available' && ' Setup may download several GB. You can keep the current list without it.'}</small>
          <button className="outline" type="button" onClick={arrange} disabled={!goal.trim()}>
            {support === 'available' ? 'Arrange with Gemini Nano' : 'Set up and run Gemini Nano'}</button>
        </> : <small>Gemini Nano is unavailable in this browser. You can still refine and save this list.</small>}
      </div>
    </fieldset>
    {running && <button className="outline" onClick={cancel}>Stop Gemini Nano</button>}
    <p role="status">{status}</p>
    <form className="refine" onSubmit={e => { e.preventDefault(); narrow(); }}>
      <input value={value} maxLength={100} aria-label="Refine reading list" disabled={running}
        placeholder="Try “only docs” or “first 3”" onChange={e => write(e.target.value)} />
      <button disabled={!value.trim() || running}>Refine</button>
    </form>
    {!!steps.length && <div className="trail">{steps.map((entry, i) => <small key={i}>{entry}</small>)}
      <button disabled={running} onClick={() => { set(initial); record([]); mark(false); tell(''); write(''); }}>Reset order and filters</button></div>}
    <Evidence books={items.map(r => r.book)} />
    <ol className="reading">{items.map(({ book, role }, i) => <li key={book.id}>
      <span className="ordinal">{i + 1}</span><div className="grow">
        <a target="_blank" rel="noreferrer" href={book.url}>{book.title}</a><small>{book.domain}</small>
      </div><small className="stage">{role}</small>
    </li>)}</ol>
    <footer><button onClick={close}>Cancel</button>
      <button className="primary" disabled={running || !goal.trim()} onClick={() => review({
        name: goal.trim(), purpose: purposeFor(items), source: used ? 'agent' : 'manual',
        bookmarkIds: items.map(item => item.book.id), baseRevision,
      }, ['Grouped ' + initial.length + ' links using title keywords', ...steps])}>Review reading list</button></footer>
  </Dialog>;
}

// Every comparison and citation is rebuilt from the current order, including after manual edits.
export function Evidence({ books }: { books: Link[] }) {
  const shared = connections(books.map(book => ({book})));
  if (!shared.length) return null;
  const [term, refs] = shared[0];
  const domains = new Set(refs.map(n => books[n - 1].domain));
  const labels = (indexes: number[]) => indexes.slice(0, 6).map(n =>
    <button key={n} type="button" title={books[n - 1].title} onClick={event => {
      const scope = event.currentTarget.closest('dialog, main');
      const link = scope?.querySelectorAll<HTMLAnchorElement>('dialog .reading a, main .bookmarks a')[n - 1];
      link?.scrollIntoView({block: 'center'});
      link?.focus({preventScroll: true});
    }} aria-label={'Show source ' + n + ' · ' + books[n - 1].title}>[{n}]</button>);
  return <aside className="evidence" aria-label="Connections across saved links">
    <strong>What connects these links</strong>
    <p>“{term}” appears in the titles or tags of {refs.length} links across {domains.size === 1 ? 'one site' : domains.size + ' sites'}. {labels(refs)}</p>
    {shared.slice(1).map(([word, ids]) => <span key={word}>{word} {labels(ids)}</span>)}
  </aside>;
}
