// Opt-in browser smoke. Exercise real MiniLM worker requests only on synthetic data.
import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';

const origin = new URL(process.argv[2] || 'http://localhost:5173').origin;
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const contexts = page.context();
  const canary = 'shelfprivatetest9872';
  const requests = [], events = [], checks = [], workers = [];
  const traffic = { requests:0, headers:0, bodies:0, webSockets:0, serviceWorkerRequests:0 };
  contexts.on('serviceworker', worker => workers.push(new URL(worker.url()).pathname));
  page.on('worker', worker => workers.push(new URL(worker.url()).pathname));
  page.on('websocket', socket => {
    traffic.webSockets++;
    if (socket.url().toLowerCase().includes(canary)) events.push('socket URL');
    socket.on('framesent', ({ payload }) => {
      if (payload.toString().toLowerCase().includes(canary)) events.push('socket frame');
    });
  });
  contexts.on('request', request => {
    const url = new URL(request.url());
    if (!/^https?:$/.test(url.protocol)) return;
    traffic.requests++;
    if (request.serviceWorker()) traffic.serviceWorkerRequests++;
    if (request.postData()) {
      traffic.bodies++;
      console.log('Body sent', request.method(), url.host, request.resourceType());
    }
    checks.push(request.allHeaders().then(headers => {
      traffic.headers++;
      if (JSON.stringify(headers).toLowerCase().includes(canary)) events.push('header');
    }));
    const contents = [url.href, request.postData(), JSON.stringify(request.headers())].join(' ');
    if (contents.toLowerCase().includes(canary)) events.push('request');
    if (url.origin !== origin || url.pathname.startsWith('/api/')) {
      requests.push({ method:request.method(), host:url.host, body:!!request.postData() });
    }
  });
  page.on('console', message => { if (message.text().toLowerCase().includes(canary)) events.push('console'); });
  await page.goto(origin + '/?library=private');
  const action = name => page.getByRole('button', { name, exact:true });
  await expect(page.getByRole('heading', { name:'Your library is empty' })).toBeVisible();
  await action('Expand sidebar').click();
  await action('Import & backup').click();
  const input = page.getByLabel('Choose bookmarks file');
  const html = '<dl><dt><h3>Private ' + canary + '</h3><dl>' +
    '<dt><a href="https://' + canary + '.example/test" tags="' + canary + '">Balcony gardening ' + canary + '</a>' +
    '<dt><a href="https://others.example/test">Browser programming</a></dl></dl>';
  await input.setInputFiles({ name:'private.html', mimeType:'text/html', buffer:Buffer.from(html) });
  await action('Import 2 links').click();
  await expect(page.locator('.bookmarks a.title').filter({hasText:'Balcony gardening ' + canary})).toBeVisible();
  await page.getByRole('link', {name:'Settings',exact:true}).click();
  await page.getByRole('button', { name:/Text search ready.*Manage index/ }).click();
  await action('Build local index').click();
  await expect(page.getByRole('dialog').getByRole('status')).toHaveText('Index ready.', { timeout:100000 });
  const index = await page.evaluate(async () => {
    const db = await new Promise((resolve,reject) => {
      const request = indexedDB.open('ShelfEngine');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      const tx = db.transaction(['bookmarks','embeddings']);
      const read = request => new Promise((resolve,reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const [ids, vectors] = await Promise.all([
        read(tx.objectStore('bookmarks').getAllKeys()),read(tx.objectStore('embeddings').getAll())
      ]);
      return {ids, indexed:vectors.map(v => v.bookmarkId).sort((a,b) => a-b),
        dimensions:vectors.map(v => v.vector.length), models:[...new Set(vectors.map(v => v.modelName))]};
    } finally { db.close(); }
  });
  assert.equal(index.ids.length,2);
  assert.deepEqual(index.indexed,index.ids);
  assert.deepEqual(index.dimensions,[384,384]);
  await page.getByRole('dialog').getByRole('button', { name:'Close' }).click();
  await page.getByRole('tab', { name:'All bookmarks', exact:true }).click();
  const field = page.getByRole('textbox', { name:'Search your library' });
  await field.fill(canary + ' garden');
  await field.press('Enter');
  await expect(page.locator('.bookmarks a.title').first()).toHaveText('Balcony gardening ' + canary);
  await expect(action('Search')).toBeVisible({timeout:18000});
  await expect(page.getByText(/Meaning search unavailable/)).toHaveCount(0);
  let offline;
  if (process.argv.includes('--offline')) {
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null, null, {timeout:15000});
    await contexts.setOffline(true);
    await page.reload({waitUntil:'domcontentloaded'});
    await field.fill('garden');
    await field.press('Enter');
    const first = page.locator('.bookmarks a.title').first();
    await expect(first).toHaveText('Balcony gardening ' + canary);
    await expect(action('Search')).toBeVisible({timeout:18000});
    offline = await page.getByText(/Meaning search unavailable/).count() ? 'lexical fallback' : 'lexical available';
    await contexts.setOffline(false);
  }
  await Promise.all(checks);
  console.log({ traffic, workers, events });
  assert.deepEqual(events, []);
  assert.equal(traffic.requests,traffic.headers);
  assert.equal(traffic.bodies,0);
  assert.equal(traffic.webSockets,0);
  assert.equal(new URL(page.url()).href.includes(canary),false);
  assert.ok(requests.length);
  for (const request of requests) {
    assert.equal(request.method, 'GET');
    assert.equal(request.body, false);
    assert.ok(request.host !== new URL(origin).host, 'Unexpected API request');
    if (new URL(origin).protocol === 'https:' || process.argv.includes('--offline')) {
      assert.match(request.host, /(^|\.)(huggingface\.co|hf\.co)$/, 'Production must serve ONNX on the app origin');
    }
  }
  const report = { origin, browser:browser.version(), indexed:index.indexed.length, index, canaryEvents:events, workers, traffic,
    offline, externalHosts:[...new Set(requests.map(r => r.host))], externalGetCount:requests.length };
  console.log(report);
  await mkdir('evidence/retrieval', { recursive:true });
  await writeFile(process.env.WORKER_REPORT || 'evidence/retrieval/private-worker.json', JSON.stringify(report, null, 2)+'\n');
} finally {
  await browser.close();
}
