import { ArrowUpRight, Check, ListFilter, Plus, X } from 'lucide-react';
import { useState } from 'react';
import type { SearchFilters, SearchResult } from '../search/searchService';
import { isSafeUrl } from '../import/normalizeUrl';
import type { Bookmark } from '../db';

export function Filters({ filters, set, books }: {
  filters: SearchFilters; set: (filters: SearchFilters) => void; books: Bookmark[];
}) {
  const [open, show] = useState(false);
  const count = [filters.domain, filters.folder, filters.dateRange !== 'any' && filters.dateRange].filter(Boolean).length;
  return <>
    <button className="outline" aria-expanded={open} onClick={() => show(!open)}><ListFilter />Filters {count || ''}</button>
    {open && <div className="filters">
      {(['folder', 'domain'] as const).map(key => <label key={key}>{key === 'domain' ? 'Domain' : 'Folder'}
        <select aria-label={key === 'domain' ? 'Domain' : 'Folder'} value={filters[key] || ''} onChange={e => set({ ...filters, [key]: e.target.value })}>
          <option value="">All {key}s</option>
          {[...new Set(books.map(b => key === 'domain' ? b.domain : b.folderPath).filter(Boolean))].sort().map(v =>
            <option key={v}>{v}</option>)}
        </select>
      </label>)}
      <label>Date saved<select value={filters.dateRange ?? 'any'} onChange={e => set({ ...filters, dateRange: e.target.value as SearchFilters['dateRange'] })}>
        <option value="any">Any time</option><option value="7d">Last 7 days</option><option value="30d">Last 30 days</option>
      </select></label>
      <button onClick={() => set({})}><X />Clear</button>
    </div>}
  </>;
}

export function Results({ rows, selected, toggle, review, browsing }: {
  rows: Pick<SearchResult, 'bookmark' | 'whyMatched'>[];
  selected: number[]; toggle: (id: number) => void; review: (ids: number[]) => void; browsing: boolean;
}) {
  const [limit, setLimit] = useState(40);
  return <>
    <ul className="bookmarks">
      {rows.slice(0, limit).map(({ bookmark: b, whyMatched }) => {
        const checked = selected.includes(b.id!);
        const valid = isSafeUrl(b.url);
        return <li key={b.id} className={checked ? 'selected' : ''}>
          <label className="check"><input type="checkbox" disabled={!valid} checked={checked} aria-label={'Select ' + b.title}
            onChange={() => toggle(b.id!)} /></label>
          <div className="grow">
            {valid ? <a className="title" href={b.url} target="_blank" rel="noreferrer">{b.title}<ArrowUpRight /></a> : <strong>Unavailable link · {b.title}</strong>}
            <small>{b.domain} {b.folderPath && <span> / {b.folderPath}</span>}</small>
            {!browsing && whyMatched && <small className="reason">{whyMatched}</small>}
          </div>
          <button className="add" title="Review for a shelf" aria-label={'Add to shelf · ' + b.title}
            disabled={!valid} onClick={() => review([...new Set([...selected, b.id!])])}>{checked ? <Check /> : <Plus />}</button>
        </li>;
      })}
    </ul>
    {rows.length > limit && <button className="outline more" onClick={() => setLimit(limit + 40)}>Show more</button>}
  </>;
}
