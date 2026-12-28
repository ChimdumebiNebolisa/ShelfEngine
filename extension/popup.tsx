import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { LibraryBig, ArrowUpRight } from 'lucide-react';
import { db, libraryRevision } from '../src/db';
import { isSafeUrl, getDomain } from '../src/import/normalizeUrl';
import { captureLink, suggestedTags, tagsFrom } from '../src/import/capture';
import { search, type SearchResult } from '../src/search/searchService';
import '../src/index.css';
import './popup.css';

function Popup() {
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [tags, setTags] = useState('');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [message, tell] = useState('');
  const [status, inform] = useState('');
  const [revision, version] = useState(-1);
  const [existing, setExisting] = useState<number>();
  const [saved, setSaved] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [find, mode] = useState(false);

  useEffect(() => {
    async function init() {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.url || !isSafeUrl(tab.url)) {
        tell('Open a website, then click ShelfEngine to save that page.');
        mode(true);
        return;
      }
      const address = tab.url;
      const [rev, old] = await db.transaction('r', db.bookmarks, db.state, async () =>
        Promise.all([libraryRevision(), db.bookmarks.where('url').equals(address).first()]));
      version(rev);
      setExisting(old?.id);
      setUrl(address);
      setTitle(old?.title || tab.title || getDomain(address));
      setTags(old?.tags ?? '');
    }
    init().catch(() => tell('Unable to open the current tab. Try reopening ShelfEngine.'));
  }, []);

  useEffect(() => {
    if (!query.trim()) { setResults([]); inform(''); return; }
    const controller = new AbortController();
    const { signal } = controller;
    const show = (items: SearchResult[]) => { if (!signal.aborted) setResults(items); };
    inform('Searching…');
    setResults([]);
    const timer = setTimeout(async () => {
      let fallback = '';
      try {
        const hits = await search(query, {}, { signal, limit: 5, onLexical: show, onFallback: v => { fallback = v; } });
        show(hits);
        if (!signal.aborted) inform(fallback || (hits.length ? '' : 'No matching links.'));
      } catch { if (!signal.aborted) inform('Try a shorter search.'); }
    }, 180);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query]);

  async function save() {
    if (busy || revision < 0) return;
    setBusy(true);
    try {
      setSaved(await captureLink(url, title, tags, revision, existing));
      tell('Saved in this extension.');
    } catch (e) { tell((e as Error).message); }
    finally { setBusy(false); }
  }
  function open() {
    const path = 'workspace.html' + (saved && !find ? '#capture=' + saved : '');
    void chrome.tabs.create({ url: chrome.runtime.getURL(path) });
    window.close();
  }
  const picks = suggestedTags(title, url).filter(t => !tags.toLowerCase().split(',').map(v => v.trim()).includes(t));
  return <div className="popup">
    <header className="brand"><LibraryBig />ShelfEngine</header>
    <div className="modes">
      <button disabled={!url} aria-pressed={!find} onClick={() => mode(false)}>Save page</button>
      <button aria-pressed={find} onClick={() => mode(true)}>Find a link</button>
    </div>
    {find ? <>
      <fieldset><label>Search bookmarks<input autoFocus type="search" placeholder="Title, tag or idea" maxLength={500}
        value={query} onChange={e => setQuery(e.target.value)} /></label></fieldset>
      <p role="status">{status}</p>
      <ul>{results.map(r => <li key={r.bookmark.id}><div className="grow">
        <a className="title" target="_blank" rel="noreferrer" href={r.bookmark.url}>{r.bookmark.title}</a>
        <small>{r.whyMatched || r.bookmark.domain}</small></div></li>)}</ul>
      {!query && <p>Enable semantic search with the local index in your workspace.</p>}
    </> : url && !saved ? <form onSubmit={e => { e.preventDefault(); void save(); }}>
      <fieldset disabled={busy}>
        <label>Title<input required maxLength={500} value={title} onChange={e => setTitle(e.target.value)} /></label>
        <details><summary>{getDomain(url)} · Show address</summary>{url}</details>
        <label>Tags<input placeholder="Separate with commas" value={tags} maxLength={280} onChange={e => setTags(e.target.value)} /></label>
        <div className="picks">{picks.map(t => <button key={t} type="button" onClick={() => {
          try { setTags(tagsFrom(tags + ',' + t)); tell(''); } catch (e) { tell((e as Error).message); }
        }}>+ {t}</button>)}</div>
      </fieldset>
      <p>{existing ? 'Already saved. Update this copy in the extension.' : 'Only this page will be saved in the extension.'} Saving clears shelf undo.</p>
      <button type="submit" className="primary" disabled={busy || !title.trim()}>{existing ? 'Update link' : 'Save link'}</button>
    </form> : saved ? <strong>{title}</strong> : null}
    {message && <p role="status">{message}</p>}
    <button className="launch" onClick={open}>{saved && !find ? 'Organize on a shelf' : 'Open workspace'}<ArrowUpRight /></button>
  </div>;
}

createRoot(document.getElementById('root')!).render(<Popup />);
