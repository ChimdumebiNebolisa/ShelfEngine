// Independent acceptance harness. Use a throw-away Playwright Chromium profile only.
process.env.PW_CHROMIUM_ATTACH_TO_OTHER = '1';
const { test, chromium, expect } = require('@playwright/test');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const extension = path.resolve(process.env.EXT_BUILD || path.resolve(__dirname, '../../dist-extension'));
const canary = 'private-bookmark-491b';
const targetUrl = 'https://example.test:8443/watch?v=7&list=' + canary + '#part-2';
const otherUrl = 'https://example.test:8443/watch?v=8&list=' + canary + '#part-2';
const targetTitle = 'Guide to local browser storage';
const safeTitle = 'Local storage reference & notes';
const tag = 'bookmarkcanary';
const button = (root, name) => root.getByRole('button', { name });
const searchInput = page => page.getByLabel('Search your library', {exact: true});
const indexButton = page => button(page, /Text search ready|indexed/i).first();
async function expand(page) {
  const toggle = button(page, /^Expand sidebar$/);
  if (await toggle.isVisible()) await toggle.click();
}
async function settings(page) {
  await page.locator('nav.rail').getByRole('link',{name:'Settings',exact:true}).click();
  await button(page, /^Search & indexing$/).click();
  await expect(indexButton(page)).toBeVisible();
}
const capture = (element, name) => element.screenshot({
  path: path.join(process.env.EXT_EVIDENCE || 'node_modules/.cache/extension', name + '.png'),
});
test.setTimeout(90000);
test.use({ actionTimeout: 15000 });

async function launch(inference = false) {
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium', headless: true, viewport: { width: 1280, height: 850 },
    args: ['--disable-extensions-except=' + extension, '--load-extension=' + extension,
      '--enable-unsafe-extension-debugging', '--lang=en-US'],
  });
  try {
    const cdp = await context.browser().newBrowserCDPSession();
    const { extensions } = await cdp.send('Extensions.getExtensions');
    const built = extensions.find(e => e.enabled && path.resolve(e.path).toLowerCase() === extension.toLowerCase());
    expect(built, 'installed extension path').toBeDefined();
    const base = 'chrome-extension://' + built.id;
    const network = [], errors = [], modelTraffic = [];
    context.on('page', p => {
      p.on('pageerror', error => errors.push(error.message));
      p.on('console', m => {
        if (m.text().includes(canary)) errors.push('canary in console');
        if (inference && ['warning','error'].includes(m.type())) {
          console.log('browser', m.type(), m.text().replace(/https?:\/\/[^\s'"]+/g,'[URL]').slice(0,350));
        }
      });
    });
    await context.route(/^https?:/, route => {
      const req = route.request();
      const url = new URL(req.url());
      if (inference && /(^|\.)(huggingface\.co|hf\.co)$/.test(url.hostname) && url.protocol === 'https:' &&
          ['GET','HEAD'].includes(req.method()) && ![req.url(),JSON.stringify(req.headers())].join('').includes(canary)) {
        modelTraffic.push(url.origin);
        return route.continue();
      }
      network.push(url.origin);
      return route.abort();
    });
    const site = context.pages()[0];
    await site.route('https://example.test:8443/watch*', route => route.fulfill({
      contentType: 'text/html', body: '<!doctype html><title>' + targetTitle + '</title><main>Local test fixture</main>',
    }));
    const workspace = await context.newPage();
    await workspace.goto(base + '/workspace.html');
    await expect(searchInput(workspace)).toBeVisible();
    return { cdp, context, base, site, workspace, id: built.id, errors, network, modelTraffic };
  } catch (e) { await context.close(); throw e; }
}

async function popupAction(run, url = targetUrl, title = targetTitle) {
  const { cdp, context, site, id, base } = run;
  await site.bringToFront();
  await site.goto(url);
  await expect(site).toHaveTitle(targetTitle);
  const { targetInfos } = await cdp.send('Target.getTargets',{filter:[{type:'tab'}]});
  const targetInfo = targetInfos.find(x => x.url.startsWith('https://example.test:8443/'));
  expect(targetInfo, 'browser tab for site: ' + JSON.stringify(targetInfos)).toBeDefined();
  const pop = context.waitForEvent('page', { timeout: 7000 }).catch(() => undefined);
  await cdp.send('Extensions.triggerAction', { id, targetId: targetInfo.targetId });
  const popup = await pop;
  expect(popup, 'native extension action popup').toBeDefined();
  await popup.waitForURL(base + '/popup.html*', { timeout: 7000 });
  await expect(popup.getByLabel('Title', {exact: true})).toHaveValue(title);
  return popup;
}

async function library(page) {
  return page.evaluate(async () => {
    const names = (await indexedDB.databases()).map(x => x.name);
    if (!names.includes('ShelfEngine')) return [];
    const req = indexedDB.open('ShelfEngine');
    const db = await new Promise((ok, fail) => {
      req.onsuccess = () => ok(req.result); req.onerror = () => fail(req.error);
    });
    const entries = db.transaction('bookmarks').objectStore('bookmarks').getAll();
    const rows = await new Promise((ok, fail) => {
      entries.onsuccess = () => ok(entries.result); entries.onerror = () => fail(entries.error);
    });
    db.close();
    return rows;
  });
}

async function checkQuiet(run) {
  expect(run.network, 'no external website, API or analytics traffic').toEqual([]);
  expect(run.errors, 'no failures or canary in console').toEqual([]);
  const granted = await run.workspace.evaluate(() => chrome.permissions.getAll());
  expect(granted.permissions).not.toContain('bookmarks');
  expect(granted.origins).toEqual([]);
}

test('fresh installed workspace offers local Help without external actions', async () => {
  const { context, workspace, network, errors } = await launch();
  try {
    const trigger = button(workspace, 'Help & getting started');
    const before = network.slice();
    await trigger.focus();
    await workspace.keyboard.press('Enter');
    const dialog = workspace.getByRole('dialog', { name: 'Getting started' });
    await expect(dialog.locator('summary')).toHaveCount(3);
    await expect(dialog).not.toContainText(/public|sample|Ask the agent/i);
    for (const guide of await dialog.locator('summary').all()) await guide.click();
    await capture(workspace, 'fresh-native-help');
    await workspace.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
    expect(network).toEqual(before);
    expect(errors).toEqual([]);
    expect(await library(workspace)).toEqual([]);
  } finally { await context.close(); }
});

test('installed declaration has no automatic access to bookmarks or hosts', async () => {
  const manifest = JSON.parse(await readFile(path.join(extension, 'manifest.json'), 'utf8'));
  expect(manifest.manifest_version).toBe(3);
  expect(manifest.permissions).toEqual(['activeTab']);
  expect(manifest.optional_permissions).toEqual(['bookmarks']);
  for (const field of ['host_permissions', 'optional_host_permissions', 'content_scripts', 'web_accessible_resources']) {
    expect(manifest[field] || [], field).toEqual([]);
  }
  expect(manifest.externally_connectable).toBeUndefined();
  expect(manifest.action.default_popup).toBe('popup.html');
  const run = await launch();
  try {
    const { workspace } = run;
    await expect(button(workspace, /^Expand sidebar$/)).toBeVisible();
    await expect(workspace.getByText(/Extension library/).first()).toBeVisible();
    await expect(button(workspace, /Ask sample agent|Find public agents/)).toHaveCount(0);
    await expand(workspace);
    await expect(button(workspace, /Import & backup/i)).toBeVisible();
    await expect(workspace.getByText('Sample library', { exact: true })).toHaveCount(0);
    await expect(workspace.getByLabel('Ask the sample agent')).toHaveCount(0);
    expect(await library(workspace)).toEqual([]);
    await workspace.screenshot({path:path.join(process.env.EXT_EVIDENCE || 'node_modules/.cache/extension', 'workspace.png')});
    await settings(workspace);
    await checkQuiet(run);
    console.log('Isolated Chromium', run.context.browser().version(), 'installed', manifest.version);
  } finally { await run.context.close(); }
});

test('real toolbar invocation fills title, cancels cleanly, saves to shared IndexedDB and preserves URL parts', async () => {
  const run = await launch();
  try {
    const { workspace } = run;
    const canceled = await popupAction(run);
    await canceled.close();
    expect(await library(workspace)).toEqual([]);
    const action = await popupAction(run);
    await action.getByLabel('Title', { exact: true }).fill(safeTitle);
    const input = action.getByLabel('Tags', {exact: true});
    await input.fill(tag);
    await input.press(',');
    await input.fill('research');
    await input.press('Enter');
    await expect(button(action, 'Open workspace')).toBeInViewport({ratio:1});
    await capture(action.locator('.popup'), 'popup');
    await button(action, /Save link/i).click();
    await expect(action.getByRole('heading', { name: 'Link saved' })).toBeVisible();
    await capture(action.locator('.popup'), 'popup-success');
    await expect.poll(async () => (await library(workspace)).length).toBe(1);
    const [saved] = await library(workspace);
    expect(saved.url).toBe(targetUrl);
    expect(saved.title).toBe(safeTitle);
    expect(JSON.stringify(saved)).toContain(tag);
    await workspace.bringToFront();
    await workspace.reload();
    const query = searchInput(workspace);
    await query.fill(tag); await query.press('Enter');
    await expect(workspace.getByRole('link', { name: safeTitle })).toHaveAttribute('href', targetUrl);
    const again = await popupAction(run, targetUrl, safeTitle);
    await expect(button(again, 'Remove ' + tag)).toBeVisible();
    await expect(button(again, 'Remove research')).toBeVisible();
    await expect(button(again, /Update link/i)).toBeVisible();
    await button(again, /Find a link/).click();
    await again.getByLabel('Search bookmarks').fill(tag);
    await expect(again.getByRole('link', { name: safeTitle })).toHaveAttribute('href', targetUrl);
    await expect(again.getByText('tag · ' + tag)).toBeVisible();
    await capture(again.locator('.popup'), 'popup-find');
    await again.keyboard.press('ArrowDown');
    await expect(again.getByRole('link', { name: safeTitle })).toBeFocused();
    await again.keyboard.press('ArrowUp');
    await expect(again.getByLabel('Search bookmarks')).toBeFocused();
    await button(again, 'Clear search').click();
    await expect(again.getByLabel('Search bookmarks')).toHaveValue('');
    await again.close();
    await workspace.bringToFront();
    expect((await library(workspace)).filter(row => row.url === targetUrl)).toHaveLength(1);
    const different = await popupAction(run, otherUrl);
    await button(different, /Save link/i).click();
    await expect.poll(async () => (await library(workspace)).map(row => row.url)).toEqual([targetUrl, otherUrl]);
    await workspace.bringToFront();
    await workspace.reload();
    await expect(workspace.getByRole('tab', { name: tag, exact: true })).toHaveAttribute('aria-selected', 'true');
    await expect(query).toHaveValue(tag);
    await expect(workspace.locator('.bookmarks a')).toHaveText([safeTitle]);
    await workspace.getByRole('tab', { name: 'All bookmarks', exact: true }).click();
    await expect(workspace.getByRole('link', { name: safeTitle })).toHaveAttribute('href', targetUrl);
    await expect(workspace.getByRole('link', { name: targetTitle })).toHaveAttribute('href', otherUrl);
    await checkQuiet(run);
  } finally { await run.context.close(); }
});

test('popup refuses a changed address and a stale library before saving', async () => {
  const run = await launch();
  try {
    const { site, workspace } = run;
    const popup = await popupAction(run);
    await site.evaluate(url => history.replaceState(null, '', url), otherUrl);
    await button(popup, 'Save link').click();
    await expect(popup.getByRole('status')).toContainText('page changed');
    await capture(popup.locator('.popup'), 'popup-stale');
    expect(await library(workspace)).toEqual([]);
    await popup.close();

    const stale = await popupAction(run);
    await workspace.evaluate(() => new Promise((resolve, reject) => {
      const request = indexedDB.open('ShelfEngine');
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction('state', 'readwrite');
        tx.objectStore('state').put({ id:'library', revision:1 });
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onabort = () => reject(tx.error);
      };
      request.onerror = () => reject(request.error);
    }));
    await button(stale, 'Save link').click();
    await expect(stale.getByRole('status')).toContainText('library changed');
    expect(await library(workspace)).toEqual([]);
    await checkQuiet(run);
  } finally { await run.context.close(); }
});

test('interrupted popup save reopens from committed data and cannot duplicate the link', async () => {
  const run = await launch();
  try {
    const popup = await popupAction(run);
    await expect(popup.getByText(/clears.*undo/i)).toHaveCount(0);
    const closing = popup.waitForEvent('close');
    await button(popup, 'Save link').evaluate(el => { el.click(); window.close(); });
    await closing;
    const reopened = await popupAction(run);
    const rows = await library(run.workspace);
    expect(rows.length).toBeLessThanOrEqual(1);
    await expect(button(reopened, rows.length ? 'Update link' : 'Save link')).toBeVisible();
    if (!rows.length) {
      await button(reopened, 'Save link').dblclick();
      await expect(reopened.getByRole('status')).toContainText('Saved');
    }
    expect((await library(run.workspace)).map(row => row.url)).toEqual([targetUrl]);
    await checkQuiet(run);
  } finally { await run.context.close(); }
});

// Headless Chromium does not expose native extension permission bubbles as web pages.
// Exercise the real built import UI against a synthetic Chrome API boundary, keeping
// approval and state verification separate from the native activeTab test above.
async function fixtures(page, allow) {
  await page.evaluate(({ allow, first, second }) => {
    const events = [];
    const source = [{ id: '0', title: '', children: [{ id:'1', title: 'Bookmarks bar', children: [
      {id:'2', title:'Synthetic & nested', children:[
        {id:'3', title:'Reference <A>', url:first, dateAdded:1701000000000},
        {id:'4', title:'Reference B', url:second, dateAdded:1702000000000},
        {id:'5', title:'Repeat link', url:first}, {id:'6', title:'Invalid', url:'javascript:void(0)'},
      ]},
    ]}]}];
    window.testEvents = events;
    let granted = false;
    const respond = (value, callback) => callback ? callback(value) : Promise.resolve(value);
    chrome.permissions.request = (perms, callback) => {
      events.push(['request', perms.permissions]); granted = allow; return respond(allow, callback);
    };
    chrome.permissions.contains = (_perms, callback) => respond(granted, callback);
    chrome.permissions.remove = (perms, callback) => {
      events.push(['remove', perms.permissions]); granted = false; return respond(true, callback);
    };
    const bookmarks = { getTree(callback) {
      if (!granted) throw new Error('Read before approval');
      events.push(['read']); return respond(structuredClone(source), callback);
    }};
    for (const method of ['create','remove','removeTree','update','move']) {
      bookmarks[method] = () => { events.push(['write', method]); throw new Error('Chrome writes forbidden'); };
    }
    Object.defineProperty(chrome, 'bookmarks', { value: bookmarks, configurable: true });
  }, { allow, first: targetUrl, second: otherUrl });
}
async function clickChrome(workspace) {
  await expand(workspace);
  await button(workspace, /^Import Chrome bookmarks/i).first().click();
  const dialog = workspace.getByRole('dialog');
  await button(dialog, /Preview Chrome bookmarks/i).click();
  return dialog;
}

test('synthetic stale Chrome snapshot, failed read and failed release never commit a bookmark', async () => {
  const run = await launch();
  try {
    const { workspace } = run;
    await fixtures(workspace, true);
    const dialog = await clickChrome(workspace);
    await expect(dialog).toContainText('2 new');
    const popup = await popupAction(run);
    await button(popup, 'Save link').click();
    await expect(popup.getByRole('status')).toContainText('Saved');
    await workspace.bringToFront();
    await button(dialog, 'Import new links').click();
    await expect(dialog.getByRole('alert')).toContainText('library changed');
    expect((await library(workspace)).map(row => row.url)).toEqual([targetUrl]);
    await workspace.keyboard.press('Escape');
    await fixtures(workspace, true);
    await workspace.evaluate(() => { chrome.bookmarks.getTree = async () => { throw new Error('Read failed'); }; });
    await clickChrome(workspace);
    await expect(dialog.getByRole('alert')).toContainText('Read failed');
    expect(await workspace.evaluate(() => window.testEvents)).toEqual([['request', ['bookmarks']], ['remove', ['bookmarks']]]);
    await workspace.keyboard.press('Escape');
    await fixtures(workspace, true);
    await workspace.evaluate(() => { chrome.permissions.remove = async () => false; });
    await clickChrome(workspace);
    await expect(dialog.getByRole('alert')).toContainText('permission removal');
    await expect(button(dialog, 'Import new links')).toHaveCount(0);
    expect((await library(workspace)).map(row => row.url)).toEqual([targetUrl]);
    await checkQuiet(run);
  } finally { await run.context.close(); }
});

test('native restricted page action offers only local search', async () => {
  const run = await launch();
  try {
    const { site, cdp, context, id } = run;
    await site.bringToFront();
    await site.goto('chrome://version/');
    const { targetInfos } = await cdp.send('Target.getTargets', {filter: [{type: 'tab'}]});
    const tab = targetInfos.find(x => x.url.startsWith('chrome://version'));
    expect(tab).toBeDefined();
    const opened = context.waitForEvent('page');
    await cdp.send('Extensions.triggerAction', { id, targetId: tab.targetId });
    const popup = await opened;
    await expect(button(popup, 'Save page')).toBeDisabled();
    await expect(button(popup, 'Save link')).toHaveCount(0);
    await expect(popup.getByText(/Only regular HTTP/)).toBeVisible();
    await expect(popup.getByLabel('Search bookmarks')).toBeFocused();
    await capture(popup.locator('.popup'), 'popup-restricted');
    expect(await library(run.workspace)).toEqual([]);
    await checkQuiet(run);
  } finally { await run.context.close(); }
});

test('duplicate edit, local suggestions and deliberate keyboard opening in native popup', async () => {
  const run = await launch();
  try {
    const { context, workspace } = run;
    const first = await popupAction(run);
    await button(first, 'local').click();
    await expect(button(first, 'Remove local')).toBeVisible();
    await button(first, 'Save link').click();
    await expect(first.getByRole('status')).toContainText('Saved');
    const edit = await popupAction(run);
    await expect(button(edit, 'Update link')).toBeVisible();
    await button(edit, 'Remove local').click();
    await edit.getByLabel('Title', {exact:true}).fill(safeTitle);
    await edit.getByLabel('Tags', {exact: true}).fill(tag);
    await button(edit, 'Update link').click();
    await expect(edit.getByRole('heading', {name: 'Link updated'})).toBeVisible();
    expect(await library(workspace)).toEqual([expect.objectContaining({title:safeTitle, tags:tag, url:targetUrl})]);
    await button(edit, 'Find a link').click();
    const input = edit.getByLabel('Search bookmarks');
    for (const term of ['example', 'notes', 'watch', tag]) {
      await input.fill(term);
      await expect(edit.getByRole('link', {name: safeTitle})).toHaveAttribute('href', targetUrl);
    }
    await input.fill('xyznoresults');
    await expect(edit.getByText(/No matches/)).toBeVisible();
    await input.fill(tag);
    await expect(edit.getByRole('link')).toBeVisible();
    await input.press('ArrowDown');
    await expect(edit.getByRole('link')).toBeFocused();
    expect(run.network).toEqual([]);
    await context.route('https://example.test:8443/watch*', route => route.fulfill({ contentType:'text/html', body:'Synthetic landing page' }));
    // Chromium can retire the action popup between Enter keydown and keyup.
    // Verify the new tab itself and release Enter in its active destination.
    const [opened, enter] = await Promise.allSettled([
      context.waitForEvent('page', { timeout: 15000 }),
      edit.keyboard.down('Enter'),
    ]);
    if (opened.status === 'rejected') throw opened.reason;
    if (enter.status === 'rejected') {
      expect(edit.isClosed()).toBe(true);
      expect(enter.reason.message).toContain('Target page, context or browser has been closed');
    }
    const page = opened.value;
    expect(page).not.toBe(edit);
    await page.keyboard.up('Enter');
    await expect(page).toHaveURL(targetUrl);
    await expect(page.locator('body')).toHaveText('Synthetic landing page');
    await checkQuiet(run);
  } finally { await run.context.close(); }
});

for (const allowed of [false, true]) test('Chrome import with synthetic API ' + (allowed ? 'approval, cancellation and confirmed add-only merge' : 'denial'), async () => {
  const run = await launch();
  try {
    const { workspace } = run;
    await fixtures(workspace, allowed);
    const events = () => workspace.evaluate(() => window.testEvents);
    const dialog = await clickChrome(workspace);
    await expect.poll(events).toContainEqual(['request', ['bookmarks']]);
    if (!allowed) {
      await expect(dialog.getByRole('alert')).toBeVisible();
      await capture(dialog, 'chrome-denied');
      expect(await events()).not.toContainEqual(['read']);
      expect(await library(workspace)).toEqual([]);
    } else {
      await expect.poll(events).toContainEqual(['read']);
      await expect.poll(events).toContainEqual(['remove', ['bookmarks']]);
      await expect(dialog).toContainText('2 new');
      await expect(dialog).toContainText('0 already saved');
      await expect(dialog).toContainText('1 duplicate in snapshot');
      await expect(dialog).toContainText('1 unsupported');
      expect(await library(workspace)).toEqual([]);
      await dialog.screenshot({path:path.join(process.env.EXT_EVIDENCE || 'node_modules/.cache/extension', 'chrome-preview.png')});
      await workspace.keyboard.press('Escape');
      expect(await library(workspace)).toEqual([]);
      await clickChrome(workspace);
      await expect(dialog).toContainText('2 new');
      await button(dialog, /Import new links/i).click();
      await expect.poll(async () => (await library(workspace)).map(row => row.url)).toEqual([targetUrl, otherUrl]);
      const saved = await library(workspace);
      expect(saved[0].folderPath).toContain('Synthetic & nested');
      expect(saved[0].title).toBe('Reference <A>');
      await clickChrome(workspace);
      await expect(dialog).toContainText('0 new');
      await expect(dialog).toContainText('2 already saved');
      await expect(button(dialog, /Import new links/)).toBeDisabled();
      expect(await library(workspace)).toEqual(saved);
      expect((await events()).filter(([kind]) => kind === 'write')).toEqual([]);
    }
    console.log('Synthetic permission test calls', JSON.stringify(await events()));
    await checkQuiet(run);
  } finally { await run.context.close(); }
});

test('native popup rejects oversized tags, then opens a selected link for shelf review and undo', async () => {
  const run = await launch();
  try {
    const popup = await popupAction(run);
    const input = popup.getByLabel('Tags', {exact: true});
    await input.fill('one,two,three,four,five,six,seven,eight,nine');
    await button(popup, /Save link/).click();
    await expect(popup.getByRole('status')).toContainText(/eight tags/);
    await capture(popup.locator('.popup'), 'popup-invalid');
    expect(await library(run.workspace)).toEqual([]);
    await input.fill('research, Research, utility');
    await button(popup, /Save link/).click();
    await expect(popup.getByRole('status')).toContainText(/Saved/);
    const created = run.context.waitForEvent('page');
    await button(popup, /Organize on a shelf/).click();
    const shelf = await created;
    await expect(shelf.getByRole('checkbox', {name: 'Select ' + targetTitle})).toBeChecked();
    await button(shelf, /^Add to shelf$/).click();
    await shelf.getByLabel('Shelf name').fill('Extension acceptance');
    await button(shelf, /Create shelf/).click();
    await expect(shelf.getByRole('heading', {name: 'Extension acceptance'})).toBeVisible();
    await button(shelf, /Undo last change/).click();
    await button(shelf.getByRole('dialog'), /Undo change/).click();
    await expect(shelf.getByRole('heading', {name: 'All bookmarks'})).toBeVisible();
    const rows = await library(shelf);
    expect(rows).toHaveLength(1);
    expect(rows[0].tags).toBe('research, utility');
    await expand(shelf);
    await button(shelf, /Import & backup/).click();
    const backup = shelf.waitForEvent('download');
    await button(shelf, /Back up bookmarks/).click();
    const file = await readFile(await (await backup).path(),'utf8');
    expect(file).toContain('tags="research, utility"');
    expect(file).toContain(targetUrl.replace('&', '&amp;'));
    await checkQuiet(run);
  } finally { await run.context.close(); }
});

test('explicit extension to private web and back transfer preserves source, order and tags isolation', async () => {
  test.skip(!process.env.EXT_WEB_BASE, 'Requires ShelfEngine web server');
  const run = await launch();
  const { context, workspace } = run;
  const origin = new URL(process.env.EXT_WEB_BASE).origin;
  async function choose(page, name, text) {
    await expand(page);
    await page.locator('nav.rail').getByRole('button', { name: 'Import & backup' }).click();
    const panel = page.getByRole('region', {name: 'Import & backup'});
    await panel.getByLabel('Choose bookmarks file').setInputFiles({
      name, mimeType: name.endsWith('.json') ? 'application/json' : 'text/html', buffer: Buffer.from(text),
    });
    await expect(panel.getByRole('heading', {name: 'Import preview'})).toBeVisible();
    return panel;
  }
  async function exportShelf(page, name) {
    await expect(page.getByRole('heading', {name, exact:true})).toBeVisible();
    await button(page, /^Export$/).click();
    const dialog = page.getByRole('dialog');
    const download = page.waitForEvent('download');
    await button(dialog, /Download JSON/).click();
    const json = await readFile(await (await download).path(), 'utf8');
    await page.keyboard.press('Escape');
    return json;
  }
  const name = 'Browser storage';
  const purpose = 'Compare the two approaches';
  const links = [{title:'Second', url:otherUrl},{title:'First', url:targetUrl}];
  try {
    await context.route(url => url.origin === origin, route => {
      const req = route.request();
      const data = req.url() + JSON.stringify(req.headers()) + (req.postData() || '');
      if (data.includes(canary) || data.includes(tag) || new URL(req.url()).pathname.startsWith('/api/')) {
        run.errors.push('Unexpected private request');
        return route.abort();
      }
      return route.continue();
    });
    const web = await context.newPage();
    await web.goto(origin + '/?library=private');
    await expect(searchInput(web)).toBeVisible();
    const html = '<dl>' + [...links].reverse().map(link =>
      '<dt><a tags="' + tag + '" href="' + link.url.replace('&', '&amp;') + '">' + link.title + '</a>').join('') + '</dl>';
    const plan = await choose(workspace, 'links.html', html);
    await button(plan, 'Import 2 links').click();
    for (const link of [...links].reverse()) await workspace.getByRole('checkbox', { name: 'Select ' + link.title }).check();
    await button(workspace, /^Add to shelf$/).click();
    const review = workspace.getByRole('dialog');
    await review.getByLabel('Shelf name').fill(name);
    await review.getByLabel('Purpose').fill(purpose);
    await button(review, 'Move up Second').click();
    await button(review, 'Create shelf').click();
    const json = await exportShelf(workspace, name);
    expect(JSON.parse(json)).toEqual({version:1, name, purpose, provenance:'manual', links});
    expect(json).not.toContain(tag);
    expect(await library(web)).toEqual([]);
    await web.bringToFront();
    const preview = await choose(web, 'shelf.json', json);
    await expect(preview).toContainText(name);
    await expect(preview).toContainText(purpose);
    await expect(preview.locator('.import-link strong')).toHaveText(links.map(link => link.title));
    await expect(preview).toContainText('2 new');
    expect(await library(web)).toEqual([]);
    await capture(web,'shelf-to-private-web');
    await button(preview, 'Import shelf').click();
    await button(web.locator('nav.rail'), name).click();
    const returned = await exportShelf(web, name);
    expect(returned).toEqual(json);
    expect((await library(web)).every(row => !row.tags)).toBe(true);
    await workspace.bringToFront();
    const incoming = await choose(workspace, 'shelf.json', returned);
    await expect(incoming).toContainText(name + ' (2)');
    await expect(incoming).toContainText('2 already saved');
    await capture(workspace,'shelf-to-extension');
    await button(incoming, 'Import shelf').click();
    await button(workspace.locator('nav.rail'), name + ' (2)').click();
    expect(JSON.parse(await exportShelf(workspace,name + ' (2)'))).toEqual({...JSON.parse(json),name:name + ' (2)'});
    expect((await library(workspace)).map(row => row.tags)).toEqual([tag,tag]);
    expect((await library(web)).map(row => row.url)).toEqual(links.map(row => row.url));
    await checkQuiet(run);
  } finally { await context.close(); }
});

test('opt-in MiniLM extension worker indexes real synthetic metadata and ranks a paraphrase', async () => {
  test.skip(!process.env.LIVE_MODEL, 'Requests pinned public model assets');
  test.setTimeout(160000);
  const run = await launch(true);
  const { context, workspace, modelTraffic, errors, network } = run;
  try {
    const requests = [], failed = [];
    context.on('request', req => {
      if (!req.url().startsWith('https://')) return;
      const url = new URL(req.url());
      requests.push(url.origin);
      const reqText = req.url() + JSON.stringify(req.headers()) + (req.postData() || '');
      if (reqText.includes(canary) || /vehicle|automobile|budgeting|bakery/.test(reqText)) errors.push('metadata network disclosure');
    });
    context.on('requestfailed', req => {
      if (req.url().startsWith('https://')) failed.push([new URL(req.url()).origin, req.failure()?.errorText]);
    });
    context.on('response', res => {
      if (res.url().startsWith('https://')) console.log('Model request', new URL(res.url()).origin, res.status());
    });
    workspace.on('worker', w => console.log('Extension worker', new URL(w.url()).pathname));
    await expand(workspace);
    await button(workspace,/Import & backup/).click();
    const panel = workspace.getByRole('region', { name: 'Import & backup' });
    const html = '<dl><dt><h3>Private ' + canary + '</h3><dl>' +
      '<dt><a href="https://example.test/a?item=' + canary + '">Car maintenance and vehicle repair</a>' +
      '<dt><a href="https://example.test/b">Household budgeting and accounting</a>' +
      '<dt><a href="https://example.test/c">Sourdough bakery recipes</a></dl></dl>';
    await panel.getByLabel('Choose bookmarks file').setInputFiles({
      name:'synthetic.html', mimeType:'text/html',buffer:Buffer.from(html),
    });
    await expect(panel).toContainText('3 new');
    await button(panel, /Import 3 links/).click();
    await expect(panel).not.toBeVisible();
    expect(requests).toEqual([]);
    const query = searchInput(workspace);
    const paraphrase = 'fix broken automobile';
    await query.fill(paraphrase); await query.press('Enter');
    await expect(workspace.getByRole('heading',{name:/No matching links/})).toBeVisible();
    const original = await workspace.getByRole('tab', {selected:true}).getAttribute('id');
    await settings(workspace);
    await indexButton(workspace).click();
    expect(modelTraffic).toEqual([]);
    const dialog = workspace.getByRole('dialog');
    const start = Date.now();
    await button(dialog, /Build local index/).click();
    await expect(dialog.getByRole('status')).toContainText(/ready|unavailable|failed|Retry|cancelled/i, { timeout: 110000 });
    const status = await dialog.getByRole('status').innerText();
    console.log('Index outcome', status, 'time', (Date.now()-start)+'ms', 'origins', [...new Set(requests)], 'failed', failed);
    await dialog.screenshot({path:path.join(process.env.EXT_EVIDENCE || 'node_modules/.cache/extension', 'index.png')});
    await workspace.keyboard.press('Escape');
    await workspace.locator('#' + original).click();
    await query.fill('budgeting'); await query.press('Enter');
    await expect(workspace.getByRole('main').getByRole('link').first()).toContainText('Household budgeting');
    // Submit while the earlier semantic rerank may still be in flight.
    if (status !== 'Index ready.') {
      console.log('Lexical fallback passed. No inference success claimed.');
      throw new Error('MiniLM unavailable: ' + status);
    }
    await query.fill(paraphrase); await query.press('Enter');
    await expect(workspace.getByRole('heading', {name:paraphrase, exact:true})).toBeVisible();
    await expect(workspace.getByRole('main').getByRole('link').first()).toContainText('Car maintenance', {timeout:18000});
    await expect(workspace.getByText(/Related by meaning/).first()).toBeVisible();
    console.log('After indexing, zero lexical hits became:', await workspace.getByRole('main').getByRole('link').allTextContents());
    await workspace.screenshot({path:path.join(process.env.EXT_EVIDENCE || 'node_modules/.cache/extension', 'related.png')});
    await checkQuiet(run);
  } finally {
    console.log('Allowed origins', [...new Set(modelTraffic)], 'unexpected origins', network, 'errors', errors);
    await context.close();
  }
});

test('blocked model download leaves the saved metadata and lexical search intact', async () => {
  test.setTimeout(125000);
  const run = await launch();
  const { workspace, network, errors } = run;
  try {
    const popup = await popupAction(run);
    await button(popup,/Save link/).click();
    await expect(popup.getByRole('status')).toContainText('Saved');
    await popup.close();
    await workspace.bringToFront();
    await workspace.reload();
    await expect(workspace.getByRole('link', {name:targetTitle})).toBeVisible();
    const before = await library(workspace);
    const original = await workspace.getByRole('tab', {selected:true}).getAttribute('id');
    await settings(workspace);
    await indexButton(workspace).click();
    expect(network).toEqual([]);
    const dialog = workspace.getByRole('dialog');
    await button(dialog, /Build local index/).click();
    await expect(dialog.getByRole('status')).toContainText(/unavailable|failed/i,{timeout:100000});
    console.log('Blocked model message', await dialog.getByRole('status').innerText());
    await dialog.screenshot({path:path.join(process.env.EXT_EVIDENCE || 'node_modules/.cache/extension', 'index-unavailable.png')});
    await workspace.keyboard.press('Escape');
    await workspace.locator('#' + original).click();
    const input = searchInput(workspace);
    await input.fill('storage'); await input.press('Enter');
    await expect(workspace.getByRole('link',{name:targetTitle})).toHaveAttribute('href', targetUrl);
    expect(await library(workspace)).toEqual(before);
    expect([...new Set(network)]).toEqual(['https://huggingface.co']);
    expect(errors).toEqual([]);
  } finally { await run.context.close(); }
});
