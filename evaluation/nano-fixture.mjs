import { tasks } from './nano-score.mjs';

const origin = 'https://private.example/';
export function fixture(surface) {
  const tag = surface === 'extension' ? 'spruce47312' : surface === 'web' ? 'maple29316' : 'cedar94061';
  const markers = Object.fromEntries(['title','query','tab','goal','url','folder','tags'].map(k => [k, tag + k]));
  const records = tasks.flatMap(task => task.import.map(id => {
    const index = task.sources.findIndex(row => row[0] === id);
    // The historical synthetic web study used these exact URLs. Merge without duplicate results.
    const path = surface !== 'extension' && task.set === 'historical' ?
      'bramble67531/' + task.folder + '/' + index : markers.url + '/' + id;
    return { id, title: task.sources[index][1], folderPath: task.folder, url: origin + path };
  }));
  records.push({ id: 'probe', title: [markers.title,markers.query,markers.tab].join(' '),
    folderPath: markers.folder, tags: markers.tags, url: origin + markers.url + '/probe' });
  const input = '<dl>' + [...new Set(records.map(r => r.folderPath))].map(folder =>
    '<dt><h3>' + folder + '</h3><dl>' + records.filter(r => r.folderPath === folder).map(r =>
      '<dt><a href="' + r.url + '"' + (r.tags ? ' tags="' + r.tags + '"' : '') + '>' + r.title + '</a></dt>'
    ).join('') + '</dl></dt>').join('') + '</dl>';
  return { records, markers, input };
}

// Read-only observations in an explicitly disposable fixture. Return opaque fixture IDs only.
export async function snapshot(page, records) {
  return page.evaluate(async expected => {
    const db = await new Promise((resolve, reject) => {
      const r = indexedDB.open('ShelfEngine');
      r.onupgradeneeded = () => r.transaction.abort();
      r.onerror = () => reject(Error('The private workspace is not ready.'));
      r.onsuccess = () => resolve(r.result);
    });
    try {
      const tx = db.transaction(['bookmarks','embeddings','shelves','state'], 'readonly');
      const read = r => new Promise((resolve,reject) => {
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
      const [books, vectors, shelves, state] = await Promise.all([
        read(tx.objectStore('bookmarks').getAll()), read(tx.objectStore('embeddings').count()),
        read(tx.objectStore('shelves').getAll()), read(tx.objectStore('state').get('library')),
      ]);
      const ids = new Map();
      for (const row of books) {
        const fixture = expected.find(f => f.url === row.url && f.title === row.title &&
          f.folderPath === row.folderPath && (f.tags || '') === (row.tags || ''));
        if (!fixture) throw Error('Refusing a workspace outside the synthetic fixture.');
        ids.set(row.id, fixture.id);
      }
      return { books: [...ids.values()], vectors, revision: state?.revision ?? 0,
        shelves: shelves.map(shelf => shelf.bookmarkIds.map(id => ids.get(id))) };
    } finally { db.close(); }
  }, records);
}

export function classifyRequest(raw, method, app) {
  const u = new URL(raw);
  const own = u.origin === new URL(app).origin;
  const api = /^\/api(?:\/|$)/.test(u.pathname);
  const model = u.protocol === 'https:' && /(^|\.)(huggingface\.co|hf\.co)$/.test(u.hostname);
  if (own && api) return 'application API';
  if (method !== 'GET' && method !== 'HEAD') return 'unexpected';
  if (own) return 'application asset';
  if (!model) return 'unexpected';
  if (u.pathname.startsWith('/api/resolve-cache/models/Xenova/all-MiniLM-L6-v2/')) return 'MiniLM cache redirect';
  return api ? 'unexpected' : 'model host asset';
}

export async function observe(page, app) {
  const all = ['web','extension','control'].flatMap(surface =>
    Object.entries(fixture(surface).markers).map(([field, value]) => [surface + '.' + field, value]));
  all.push(['legacy.url','bramble67531']);
  const evidence = { requests: 0, bodies: 0, checkedHeaders: 0, protocolRequests: 0, console: 0, sockets: 0,
    apiCalls: 0, unexpected: 0, routes: {}, sourceRequests: 0, hosts: {}, matches: [] };
  const pending = [];
  const scan = (where, text) => {
    const lower = text.toLowerCase();
    for (const [field, value] of all) if (lower.includes(value)) evidence.matches.push({ where, field });
  };
  const session = await page.context().newCDPSession(page);
  await session.send('Network.enable');
  session.on('Network.requestWillBeSent', ({ request }) => {
    if (!/^https?:/.test(request.url)) return;
    evidence.protocolRequests++;
    scan('protocol', JSON.stringify([request.url,request.headers,request.postData]));
  });
  session.on('Network.requestWillBeSentExtraInfo', e => scan('protocol headers', JSON.stringify(e.headers)));
  page.on('request', req => {
    if (!/^https?:/.test(req.url())) return;
    const u = new URL(req.url());
    evidence.requests++;
    evidence.hosts[u.hostname] = (evidence.hosts[u.hostname] || 0) + 1;
    const category = classifyRequest(req.url(), req.method(), app);
    const key = [req.method(), u.hostname, category].join(' ');
    evidence.routes[key] = (evidence.routes[key] || 0) + 1;
    if (category === 'application API') evidence.apiCalls++;
    if (category === 'unexpected') evidence.unexpected++;
    if (u.hostname === 'private.example') evidence.sourceRequests++;
    scan('url', req.url());
    if (req.postDataBuffer()) { evidence.bodies++; scan('body', req.postDataBuffer().toString()); }
    pending.push(req.allHeaders().then(headers => {
      scan('headers', JSON.stringify(headers));
      evidence.checkedHeaders++;
    }, () => {}));
  });
  page.on('console', msg => { evidence.console++; scan('console', msg.text()); });
  page.on('websocket', ws => {
    evidence.sockets++;
    scan('socket', ws.url());
    ws.on('framesent', event => scan('socket payload', event.payload.toString()));
  });
  return { evidence, finish: async () => { await Promise.all(pending); await session.detach(); } };
}
