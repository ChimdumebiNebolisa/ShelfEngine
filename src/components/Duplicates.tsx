import { useState } from 'react';
import type { Link } from '../research';
import Dialog from './Dialog';

export default function Duplicates({ groups, close, review }: {
  groups: Link[][]; close: () => void; review: (ids: number[]) => void;
}) {
  const [chosen, pick] = useState<number[]>([]);
  return <Dialog title="Possible duplicates" close={close}>
    <p>{groups.length ? 'Compare these addresses before choosing which versions to put on a shelf. Only tracking parameters and page anchors were ignored. No bookmarks will be removed.' : 'No matching addresses after ignoring tracking parameters and anchors.'}</p>
    {groups.map(group => <fieldset key={group[0].id} className="duplicates">
      <legend>{group[0].domain} · {group.length} versions</legend>
      {group.map(book => <label className="inline" key={book.id}>
        <input type="checkbox" checked={chosen.includes(book.id)}
          onChange={e => pick(e.target.checked ? [...chosen, book.id] : chosen.filter(id => id !== book.id))} />
        <span className="grow">{book.title}<small>{book.url}</small></span></label>)}
    </fieldset>)}
    <footer><button onClick={close}>Close</button>{!!groups.length &&
      <button className="primary" disabled={!chosen.length || chosen.length > 100} onClick={() => review(chosen)}>Review shelf ({chosen.length})</button>}</footer>
  </Dialog>;
}
