import { useScope } from '../scope';
import { useEffect, useRef, useState } from 'react';
import { Database, ShieldCheck, Sparkles, Upload } from 'lucide-react';
import { inExtension } from '../db';
import { availability, prepareNano, type Availability } from '../nano';

export function Settings({ scope, index, open, files, ai }: {
  scope: string; index: string; open: (name: string) => void; files: () => void; ai: boolean;
}) {
  const { isSample } = useScope();
  const [section, choose] = useState(ai ? 1 : 0);
  const [status, set] = useState<Availability>();
  const [message, report] = useState('');
  const [busy, wait] = useState(false);
  const request = useRef<AbortController>();
  useEffect(() => () => request.current?.abort(), []);
  async function check(prepare = false) {
    const controller = new AbortController();
    const { signal } = controller;
    request.current = controller;
    wait(true);
    report(prepare ? 'Preparing Gemini Nano…' : 'Checking this browser…');
    try {
      if (prepare) await prepareNano(signal, fraction => {
        if (!signal.aborted) report('Downloading · ' + Math.round(fraction * 100) + '%');
      });
      const result = await availability();
      if (!signal.aborted) {
        set(result);
        report('');
      }
    } catch {
      if (!signal.aborted) report('Setup did not finish. Check availability and try again.');
    } finally {
      if (request.current === controller) wait(false);
    }
  }
  const sections = ['Search & indexing', 'On-device AI', 'Import & backup', 'Privacy'];
  return <section className="settings">
    <h1>Settings</h1>
    <p>{scope} · Stored on this device</p>
    <div className="settingsBody">
      <nav aria-label="Settings sections">
        {[Database, Sparkles, Upload, ShieldCheck].map((Icon,i) =>
          <button key={i} aria-current={i === section ? 'page' : undefined} onClick={() => choose(i)}><Icon />{sections[i]}</button>)}
      </nav>
      <div>
        <h2>{sections[section]}</h2>
        {section === 0 && <>
          <p>Search saved titles, sites, addresses, folders and tags. For related matches, build a local index from saved metadata. This downloads model files.</p>
          <button className="outline" onClick={() => open('index')}><Database />{index} · Manage index</button>
        </>}
        {section === 1 && <>
          <h3><Sparkles />Gemini Nano</h3>
          <p>Suggest an order from saved metadata in supported Chrome browsers. Setup can take several minutes and use several GB.</p>
          <strong role="status">{message || (status ? {
            available: 'Ready on this device', unavailable: 'Unavailable in this browser',
            downloadable: 'Available to download', downloading: 'Chrome is downloading the model',
          }[status] : 'Availability not checked')}</strong>
          <div className="actions">
            {busy ? <button className="outline" onClick={() => {
              request.current?.abort(); wait(false); set(undefined);
              report('Stopped waiting. Chrome may continue the download.');
            }}>Cancel</button> : <>
              <button className="outline" onClick={() => void check()}>Check availability</button>
              {(status === 'downloadable' || status === 'downloading') &&
                <button className="primary" onClick={() => void check(true)}>Set up Gemini Nano</button>}
            </>}
          </div>
          <h3>Reading lists</h3>
          <p>Title rules and manual ordering work without a model. Open the planner to arrange a list.</p>
        </>}
        {section === 2 && <>
          <p>{isSample ? 'Import files into My library, separate from the sample.' : 'Preview a browser HTML file or a shelf JSON file. Full backups include sensitive URLs and tags.'}</p>
          <div className="actions">
            <button className="outline" onClick={files}>{isSample ? 'Import into My library' : 'Import & backup'}</button>
            {inExtension && <button className="outline" onClick={() => open('chrome')}>Import Chrome bookmarks</button>}
            <button className="outline" onClick={() => open('duplicates')}>Possible duplicates</button>
          </div>
        </>}
        {section === 3 && <>
          <p>The sample, My library and the extension have separate stores. Move a copy by exporting a shelf as a JSON file and importing it in the other library. Opening a link visits that site.</p>
          {isSample && <p>Submitted sample questions and approved public directory lookups use ShelfEngine’s off-device MiniLM model. Each lookup also sends the reviewed query to Agent Atlas with your one-time approval.</p>}
          <p>Unsent search text lasts only in this page. Local searches, filters and unapproved plans can stay in this browser for seven days after last use. Use New tab → Reset tab session to forget them without removing saved links.</p>
        </>}
      </div>
    </div>
  </section>;
}
