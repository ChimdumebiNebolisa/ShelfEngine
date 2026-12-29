import { ArrowUpRight, FileCode2, Folder, Funnel, Globe2, BookOpenText, NotebookText, TestTubeDiagonal, X } from 'lucide-react';
import { useState } from 'react';
import type { SearchFilters, SearchResult } from '../search/searchService';
import { isSafeUrl } from '../import/normalizeUrl';
import type { Bookmark } from '../db';

export function Filters({ filters, set, books }: {
  filters: SearchFilters; set: (filters: SearchFilters) => void; books: Bookmark[];
}) {
  const [open, show] = useState(false);
  const values = [filters.domain, filters.folder, filters.dateRange !== 'any' && filters.dateRange].filter(Boolean);
  return <>
    <button className="outline applied" aria-expanded={open} onClick={() => show(!open)}><Funnel />Filters {values.length ? values.length + ' · ' + values.join(' · ') : ''}</button>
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


export function Site({ domain }: { domain: string }) {
  const Icon = /github|gitlab|code/.test(domain) ? FileCode2 : /w3.org|docs|developer|spec/.test(domain) ? BookOpenText :
    /test|playwright|jest/.test(domain) ? TestTubeDiagonal : /arxiv|research|huggingface/.test(domain) ? NotebookText : Globe2;
  return <span className={'site ' + (Icon === FileCode2 ? 'code' : Icon === TestTubeDiagonal ? 'test' : '')} aria-hidden="true"><Icon /></span>;
}
export function Results({ rows, selected, toggle, browsing, ordered, pageSize, more }: {
  ordered?: boolean; pageSize: number; more: () => void;
  rows: Pick<SearchResult, 'bookmark' | 'whyMatched'>[];
  selected: number[]; toggle: (id: number) => void; browsing: boolean;
}) {
  const limit = ordered ? rows.length : pageSize;
  return <>
    <ul className="bookmarks">
      {rows.slice(0, limit).map(({ bookmark: b, whyMatched }) => {
        const checked = selected.includes(b.id!);
        const valid = isSafeUrl(b.url);
        const tags = b.tags?.split(',').map(t => t.trim()).filter(Boolean) || [];
        return <li key={b.id} className={checked ? 'selected' : ''}>
          <label className="check"><input type="checkbox" disabled={!valid || (!checked && selected.length >= 100)}
            checked={checked} aria-label={'Select ' + b.title} onChange={() => toggle(b.id!)} /></label>
          <Site domain={b.domain} />
          <div className="grow">
            {valid ? <a className="title" href={b.url} target="_blank" rel="noreferrer">{b.title}<ArrowUpRight /></a> : <strong>Unavailable link · {b.title}</strong>}
            <small>{b.domain}</small>
            {b.folderPath && <small className="mobileFolder"><Folder />{b.folderPath}</small>}
            {!browsing && whyMatched && <small className="reason">{whyMatched}</small>}
          </div>
          <div className="meta">
            <small className="folder"><Folder />{b.folderPath || 'Unfiled'}</small>
            {!!tags.length && <div>{tags.map((tag,i) => <span className="tag" key={i}>{tag}</span>)}</div>}
          </div>
        </li>;
      })}
    </ul>
    {rows.length > limit && <button className="outline more" onClick={more}>Show more</button>}
  </>;
}
