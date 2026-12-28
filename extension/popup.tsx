import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowUpRight, Check, Globe, Info, Plus, Search, X } from 'lucide-react';
import { Brand } from '../src/components/Brand';
import { db } from '../src/db';
import { isSafeUrl, getDomain } from '../src/import/normalizeUrl';
import { captureLink, suggestedTags, tagsFrom } from '../src/import/capture';
import { search, type SearchResult } from '../src/search/searchService';
import './popup.css';

function Address({ url }: { url: string }) {
  return <div className="address" dir="ltr">
    <Globe /><span>{getDomain(url)}</span>
    <div tabIndex={0} aria-label="Captured address" role="group">{url}</div>
  </div>;
}

function Find() {
  const input = useRef<HTMLInputElement>(null);
  const links = useRef<HTMLUListElement>(null);
  const [query, change] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [status, inform] = useState('');

  useEffect(() => {
    if (!query.trim()) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(async () => {
      try {
        const hits = await search(query, {}, { signal, lexicalOnly: true, limit: 6 });
        if (signal.aborted) return;
        setResults(hits.slice(0, 5));
        inform(hits.length > 5 ? 'Top 5 matches' : hits.length === 1 ? '1 matching bookmark' :
          hits.length ? hits.length + ' matching bookmarks' : 'No matches. Try another title, site or tag.');
      } catch { if (!signal.aborted) inform('Search unavailable. Try a shorter search or reopen ShelfEngine.'); }
    }, 120);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query]);

  function update(value: string) {
    setResults([]);
    inform(value.trim() ? 'Searching…' : '');
    change(value);
    input.current?.focus();
  }
  return <section className="find" onKeyDown={e => {
    if (e.key === 'Escape' && query) { e.preventDefault(); update(''); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const rows = Array.from(links.current!.querySelectorAll('a'));
    if (!rows.length) return;
    const at = rows.findIndex(a => a === document.activeElement);
    const next = e.key === 'ArrowDown' ? at + 1 : at === -1 ? rows.length - 1 : at - 1;
    e.preventDefault();
    (rows[next] || input.current)?.focus();
  }}>
    <label htmlFor="search">Search bookmarks</label>
    <div className="field"><Search />
      <input ref={input} autoFocus type="search" id="search" placeholder="Title, site, folder or tag"
        maxLength={500} value={query} onChange={e => update(e.target.value)} />
      {query && <button aria-label="Clear search" onClick={() => update('')}><X /></button>}
    </div>
    <p role="status" className={results.length ? 'match-count' : ''}>
      {status || 'Search your extension library by title, site, address, folder or tag.'}
    </p>
    <ul ref={links}>{results.map(({ bookmark, whyMatched }) => <li key={bookmark.id}>
      <a href={bookmark.url} target="_blank" rel="noreferrer" aria-label={bookmark.title}
        aria-describedby={'why-' + bookmark.id} title={bookmark.url}>
        <Globe /><span>
          <strong dir="auto">{bookmark.title}</strong>
          <small>{bookmark.domain}</small>
          <small id={'why-' + bookmark.id}>{whyMatched}</small>
        </span><ArrowUpRight />
      </a>
    </li>)}</ul>
    {query.trim() ? <p className="scope"><Info />Searching your extension library on this device.</p> :
      <p>Save a page from the toolbar or open the workspace to import bookmarks.</p>}
  </section>;
}

function Popup() {
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [input, typeTag] = useState('');
  const [message, tell] = useState('');
  const [revision, version] = useState(-1);
  const [existing, setExisting] = useState<number>();
  const [hasUndo, setHasUndo] = useState(false);
  const captured = useRef<{ id: number; title?: string; tags?: string }>();
  const saving = useRef(false);
  const [saved, setSaved] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [find, mode] = useState(false);
  const editor = useRef<HTMLInputElement>(null);
  const receipt = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    async function init() {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.id === undefined || !tab.url || !isSafeUrl(tab.url) || tab.pendingUrl) {
        tell('Only regular HTTP or HTTPS pages can be saved. You can still find links here.');
        mode(true);
        return;
      }
      const address = tab.url;
      const [library, old] = await db.transaction('r', db.bookmarks, db.state, async () =>
        Promise.all([db.state.get('library'), db.bookmarks.where('url').equals(address).first()]));
      captured.current = { id:tab.id, title:old?.title, tags:old?.tags };
      setHasUndo(!!library?.undo);
      version(library?.revision ?? 0);
      setExisting(old?.id);
      setUrl(address);
      setTitle(old?.title || tab.title || getDomain(address));
      setTags(old?.tags?.split(',').map(v => v.trim()).filter(Boolean) ?? []);
    }
    init().catch(() => { tell('Unable to read this tab. Try reopening ShelfEngine.'); mode(true); });
  }, []);

  useEffect(() => { if (saved) receipt.current?.focus(); }, [saved]);

  function addTag(suggestion = '') {
    try {
      const text = tagsFrom([...tags, input, suggestion].join(','));
      setTags(text ? text.split(', ') : []);
      typeTag('');
      tell('');
    } catch (e) { tell((e as Error).message); }
    editor.current?.focus();
  }
  async function save() {
    if (saving.current || revision < 0 || !captured.current) return;
    saving.current = true;
    setBusy(true);
    tell('');
    try {
      const text = tagsFrom([...tags, input].join(','));
      const [current] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (current?.id !== captured.current.id || current.url !== url || current.pendingUrl) {
        throw new Error('The page changed. Reopen ShelfEngine to review the current address.');
      }
      const key = await captureLink(url, title, text, revision, existing);
      setTags(text ? text.split(', ') : []);
      setTitle(title.trim());
      setSaved(key);
      tell('');
    } catch (e) { tell((e as Error).message); }
    finally { saving.current = false; setBusy(false); }
  }
  async function open(organize = false) {
    const path = 'workspace.html' + (organize && saved ? '#capture=' + saved : '');
    try { await chrome.tabs.create({ url: chrome.runtime.getURL(path) }); window.close(); }
    catch { tell('Unable to open the workspace. Try again.'); }
  }
  const entered = [...tags, ...input.split(',')].map(v => v.trim().toLowerCase());
  const picks = suggestedTags(title, url).filter(t => !entered.includes(t) && t.length <= 32).slice(0, 3);
  let clearsUndo = hasUndo;
  if (hasUndo && existing) {
    try {
      clearsUndo = title.trim() !== captured.current?.title || tagsFrom([...tags, input].join(',')) !== captured.current?.tags;
    } catch { clearsUndo = false; }
  }
  return <main className="popup">
    <header><Brand /></header>
    <div className="modes">
      <button disabled={!url || busy} aria-pressed={!find} onClick={() => mode(false)}>Save page</button>
      <button disabled={busy} aria-pressed={find} onClick={() => mode(true)}>Find a link</button>
    </div>
    {message && (!find || !url || saved) && <p role="status" className={url ? 'error' : ''}>{message}</p>}
    {find ? <Find /> : saved ? <section className="success">
      <div className="confirmation">
        <span className="check"><Check /></span>
        <div>
          <h1 tabIndex={-1} ref={receipt}>{existing ? 'Link updated' : 'Link saved'}</h1>
          <p role="status">Saved in your extension library.</p>
        </div>
      </div>
      <article>
        <strong dir="auto">{title}</strong>
        <Address url={url} />
        {!!tags.length && <div className="tags">{tags.map(t => <span key={t}>{t}</span>)}</div>}
      </article>
      <button className="primary" onClick={() => open(true)}>Organize on a shelf</button>
    </section> : url ? <form onSubmit={e => { e.preventDefault(); void save(); }}>
      <fieldset disabled={busy}>
        <label htmlFor="title">Title</label>
        <input id="title" dir="auto" required maxLength={500} value={title} onChange={e => setTitle(e.target.value)} />
        <Address url={url} />
        <div className="tagLabel"><label htmlFor="tags">Tags</label> (optional)</div>
        <div className="field tags" onClick={e => { if (e.target === e.currentTarget) editor.current?.focus(); }}>
          {tags.map((t, i) => <button key={i} type="button" aria-label={'Remove ' + t}
            onClick={() => { setTags(tags.filter((_, n) => n !== i)); tell(''); editor.current?.focus(); }}>{t}<X /></button>)}
          <input id="tags" ref={editor} placeholder={tags.length ? 'Tag' : 'Add tags, separated by commas'}
            value={input} maxLength={280} onChange={e => { typeTag(e.target.value); tell(''); }}
            onKeyDown={e => {
              if (!e.nativeEvent.isComposing && (e.key === ',' || e.key === 'Enter')) {
                e.preventDefault(); addTag();
              }
            }} />
        </div>
        {tags.length < 8 && !!picks.length && <div className="picks" role="group" aria-label="Suggestions">
          {picks.map(t => <button key={t} type="button" onClick={() => addTag(t)}><Plus />{t}</button>)}
        </div>}
      </fieldset>
      <p>{existing ? 'Already saved in your extension library.' : 'Save to your extension library on this device.'}</p>
      {clearsUndo && <p className="warning"><Info />Saving clears the last shelf undo.</p>}
      <button type="submit" className="primary" disabled={busy || !title.trim()}>{busy ? 'Saving…' : existing ? 'Update link' : 'Save link'}</button>
    </form> : <p role="status">Opening your extension library…</p>}
    <footer><button disabled={busy} onClick={() => open()}>Open workspace<ArrowUpRight /></button></footer>
  </main>;
}

createRoot(document.getElementById('root')!).render(<Popup />);
