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
  const requests = [], events = [];
  contexts.on('request', request => {
    const url = new URL(request.url());
    if (!/^https?:$/.test(url.protocol)) return;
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
  await action('Import & backup').click();
  const input = page.getByLabel('Choose bookmarks file');
  const html = '<dl><dt><h3>Private ' + canary + '</h3><dl>' +
    '<dt><a href="https://' + canary + '.example/test">Balcony gardening ' + canary + '</a>' +
    '<dt><a href="https://others.example/test">Browser programming</a></dl></dl>';
  await input.setInputFiles({ name:'private.html', mimeType:'text/html', buffer:Buffer.from(html) });
  await action('Import 2 links').click();
  await expect(page.getByRole('link', { name:'Balcony gardening ' + canary })).toBeVisible();
  await action('Text search ready').click();
  await action('Build local index').click();
  await expect(page.getByRole('dialog').getByRole('status')).toHaveText('Index ready.', { timeout:100000 });
  await action('Close').click();
  const field = page.getByRole('textbox', { name:'Search your library' });
  await field.fill(canary + ' garden');
  await field.press('Enter');
  await expect(page.getByRole('main').getByRole('link').first()).toHaveText('Balcony gardening ' + canary);
  await expect(action('Search')).toBeVisible({timeout:18000});
  await expect(page.getByText(/Meaning search unavailable/)).toHaveCount(0);
  let offline;
  if (process.argv.includes('--offline')) {
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null, null, {timeout:15000});
    await contexts.setOffline(true);
    await page.reload({waitUntil:'domcontentloaded'});
    await field.fill('garden');
    await field.press('Enter');
    const first = page.getByRole('main').getByRole('link').first();
    await expect(first).toHaveText('Balcony gardening ' + canary);
    await expect(action('Search')).toBeVisible({timeout:18000});
    offline = await page.getByText(/Meaning search unavailable/).count() ? 'lexical fallback' : 'lexical available';
    await contexts.setOffline(false);
  }
  assert.deepEqual(events, []);
  assert.ok(requests.length);
  for (const request of requests) {
    assert.equal(request.method, 'GET');
    assert.equal(request.body, false);
    assert.ok(request.host !== new URL(origin).host, 'Unexpected API request');
    if (new URL(origin).protocol === 'https:') {
      assert.match(request.host, /(^|\.)(huggingface\.co|hf\.co)$/, 'Production must serve ONNX on the app origin');
    }
  }
  const report = { origin, browser:browser.version(), indexed:2, canaryEvents:events,
    offline, externalHosts:[...new Set(requests.map(r => r.host))], externalGetCount:requests.length };
  console.log(report);
  await mkdir('evidence/retrieval', { recursive:true });
  await writeFile('evidence/retrieval/private-worker.json', JSON.stringify(report, null, 2)+'\n');
} finally {
  await browser.close();
}
