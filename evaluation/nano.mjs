// Run only in an account-free, synthetic test profile. See nano.md.
import { expect } from '@playwright/test';
import { resolve } from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { monitor } from './memory.mjs';
import { environment, connect } from './nano-environment.mjs';
import { fixture, observe, snapshot } from './nano-fixture.mjs';
import { tasks, sha256, score, decisionsMatch, summary } from './nano-score.mjs';

const [surface, output, arg] = process.argv.slice(2);
if (!['control','web','extension'].includes(surface) || !output) throw Error('Supply a surface and a fresh output directory.');
const control = surface === 'control';
const setupRequested = !control && process.env.SHELF_NANO_SETUP === '1';
const out = resolve(output);
await mkdir(out);
const report = { surface, setupRequested, started:new Date().toISOString(), fixture:sha256, environment:environment(), attempts:[], safety:[] };
const { records, input, markers } = fixture(surface);
const probe = { folder:markers.folder, query:markers.query + ' ' + markers.tab, goal:markers.goal,
  sources:[['probe',records.at(-1).title,'Concepts']] };
const save = async () => {
  report.summary = summary(report.attempts);
  await writeFile(resolve(out,'results.json'), JSON.stringify(report,null,2));
};
await save();
const { browser, page, url, extension } = await connect(surface,arg);
const button = name => page.getByRole('button',{name,exact:true});
const field = page.getByLabel('Search your library',{exact:true});
const state = () => snapshot(page,records);
const planner = page.locator('.planner');
const status = planner.locator('[role=status]');
const screenshot = name => page.screenshot({ path:resolve(out,name+'.png') });
const stored = async (expected, revision) => {
  const now = await state();
  expect(now.shelves).toEqual(expected);
  expect(now.revision).toBe(revision);
  expect(now.books.length).toBe(records.length);
};
const ids = selector => page.locator(selector).evaluateAll((nodes, known) =>
  nodes.map(node => known.find(r => r.url === node.href && r.title === node.textContent.trim())?.id ?? '?'), records);
const rendered = async task => score(task, await ids('.reading a'), await page.locator('.reading .stage').allTextContents());
const availability = () => page.evaluate(async () => {
  const en = [{ type:'text', languages:['en'] }];
  try {
    return globalThis.LanguageModel ? await LanguageModel.availability({ expectedInputs:en, expectedOutputs:en }) : 'api-absent';
  } catch (error) { return error.name; }
});
let memory, traffic;

async function reset() {
  await button('New tab').click();
  await button('Reset tab session').click();
  await button('Reset tabs').click();
  await expect(page.getByRole('tab')).toHaveCount(1);
  await expect(field).toBeVisible();
}

async function prepare() {
  page.setDefaultTimeout(20000);
  await page.setViewportSize({ width:1440, height:1024 });
  report.browser = browser.version();
  report.origin = url.split('/').slice(0,3).join('/');
  if (!control) expect(report.browser).toEqual(report.environment.stable);
  report.extension = extension;
  traffic = await observe(page, url);
  report.traffic = traffic.evidence;
  if (extension) await page.reload(); else await page.goto(url);
  await page.bringToFront();
  await expect(page.getByRole('tab').first()).toBeVisible();
  report.page = await page.evaluate(() => ({ origin:location.origin, secure:isSecureContext,
    topLevel:window.top === window, entries:[...document.scripts].filter(s=>s.src).map(s=>new URL(s.src).pathname),
    nativeMethods: ['availability','create'].filter(name => globalThis.LanguageModel &&
      typeof LanguageModel[name] === 'function' && Function.prototype.toString.call(LanguageModel[name]).includes('[native code]')),
  }));
  expect(report.page.origin).toBe(extension ? 'chrome-extension://' + extension.id : new URL(url).origin);
  expect(report.page.secure && report.page.topLevel).toBe(true);
  report.initial = await state();
  expect(report.initial.shelves).toEqual([]);
  report.availableBefore = await availability();
  await reset();
  if (report.initial.books.length < records.length) {
    await button('Expand sidebar').click();
    await button('Import & backup').click();
    await page.getByLabel('Choose bookmarks file').setInputFiles({
      name:'reading-controls.html', mimeType:'text/html', buffer:Buffer.from(input),
    });
    const count = records.length - report.initial.books.length;
    await button('Import ' + count + (count === 1 ? ' link' : ' links')).click();
    await expect.poll(async () => (await state()).books.length).toBe(records.length);
    await reset();
  }
  report.imported = await state();
  expect(report.imported.books.slice().sort()).toEqual(records.map(r=>r.id).sort());
  if (control) expect(report.imported.vectors).toBe(0);
  if (process.platform === 'win32') memory = await monitor(browser,page);
  await page.locator('nav.rail').getByRole('link',{name:'Settings',exact:true}).click();
  await button('Search & indexing').click();
  const index = page.getByRole('button',{name:/Text search ready|indexed/i}).first();
  await expect(index).toBeVisible();
  if (!control && !((await index.innerText()).includes(records.length + ' of ' + records.length + ' indexed'))) {
    await index.click();
    const start = Date.now();
    await button('Build local index').click();
    const result = page.locator('dialog [role=status]');
    await expect(result).toHaveText(/Index ready|unavailable|failed/i,{timeout:240000});
    report.indexMs = Date.now()-start;
    report.indexReady = (await result.innerText()).includes('Index ready');
    await page.keyboard.press('Escape');
  }
  report.vectorCount = (await state()).vectors;
  report.indexStatus = await index.innerText();
  await save();
}

async function plan(task, item) {
  await reset();
  await button('New tab').click();
  await button('New search').click();
  await field.fill('folder:' + task.folder + ' ' + task.query);
  const start = Date.now();
  await button('Search').click();
  await expect(page.locator('.bookmarks a')).toHaveCount(task.sources.length,{timeout:30000});
  await expect(button('Search')).toBeEnabled({timeout:30000});
  item.searchMs = Date.now()-start;
  item.textFallback = await page.getByText('Meaning search unavailable. Showing text matches.').isVisible();
  const results = score(task,await ids('.bookmarks a'));
  item[control ? 'text' : 'retrieval'] = results;
  expect(results.valid).toBe(true);
  if (task === probe) {
    await expect.poll(() => page.evaluate(key => Object.keys(localStorage)
      .some(k => k.startsWith('shelfengine:tabs:') && localStorage.getItem(k).includes(key)),markers.tab)).toBe(true);
    item.tabStateObserved = true;
  }
  const open = button('Plan a reading list');
  if (!await planner.isVisible()) await open.click();
  await page.getByLabel('Reading goal').fill(task.goal);
  await expect(planner.getByText('Checking this browser…')).toHaveCount(0);
  item.rules = await rendered(task);
  expect(item.rules.valid).toBe(true);
  item.availability = await availability();
  item.revision = (await state()).revision;
}

async function approve(item) {
  const exact = item.nano || item.rules;
  await stored([],item.revision);
  await button('Review reading list').click();
  await expect(page.getByRole('dialog', {name:'Review reading list'})).toBeVisible();
  await expect(page.locator('.review a')).toHaveCount(exact.ids.length);
  expect(await ids('.review a')).toEqual(exact.ids);
  expect(await page.locator('.review .stage').allTextContents()).toEqual(exact.labels);
  await stored([],item.revision);
  item.noPreapprovalWrite = true;
  if (item.folder === 'Garden') await screenshot('garden-review');
  await button('Create shelf').click();
  await expect(page.locator('.bookmarks a')).toHaveCount(exact.ids.length);
  await stored([exact.ids],item.revision + 1);
  expect(await ids('.bookmarks a')).toEqual(exact.ids);
  await page.reload();
  await expect(page.locator('.bookmarks a')).toHaveCount(exact.ids.length);
  expect(await ids('.bookmarks a')).toEqual(exact.ids);
  await stored([exact.ids],item.revision + 1);
  item.approvedReload = true;
  if (item.folder === 'Garden') await screenshot('garden-reloaded');
  await button('Undo last change').click();
  await button('Undo change').click();
  await expect.poll(async () => (await state()).revision).toBe(item.revision+2);
  await stored([],item.revision + 2);
  item.undone = true;
}

async function observeDecisions() {
  await page.evaluate(() => {
    document.documentElement.dataset.nanoDiagnostics = 'true';
    window.nanoRecord = { decisions: [] };
    document.querySelector('.planner .nano button').addEventListener('click', event => {
      window.nanoRecord.start = performance.now();
      window.nanoRecord.activated = event.isTrusted && navigator.userActivation.isActive;
    }, { once:true });
    const onDecision = event => window.nanoRecord.decisions.push({ ...event.detail,
      ms:Math.round(performance.now()-window.nanoRecord.start) });
    document.addEventListener('shelfengine:nano-decision', onDecision);
    window.finishNanoRecord = () => {
      document.removeEventListener('shelfengine:nano-decision',onDecision);
      delete document.documentElement.dataset.nanoDiagnostics;
      const { decisions, activated } = window.nanoRecord;
      delete window.nanoRecord;
      delete window.finishNanoRecord;
      return { decisions, activated };
    };
  });
}

async function runModel(task, item, interrupt) {
  item.nano = null;
  const setup = item.kind === 'setup';
  const run = button(setup ? 'Set up and run Gemini Nano' : 'Arrange with Gemini Nano');
  if (report.stopped || (setup ? !['downloadable','downloading'].includes(item.availability) : item.availability !== 'available') ||
      !await run.isVisible()) {
    item.status = report.stopped || (setup && item.availability === 'available' ? 'Already available' : 'Not ready');
    return;
  }
  if (setup) {
    await expect(planner.getByText(/Setup may take several GB/)).toBeVisible();
    item.started = new Date().toISOString();
    item.progress = [];
    await save();
    console.log('One visible setup request in the isolated test profile');
  }
  await observeDecisions();
  const started = Date.now();
  try {
    await run.click();
    const terminal = /suggested this order|No usable answer|timed out|refused|invalid|unavailable|denied|quota|model limit/i;
    if (interrupt) {
      await page.waitForFunction(() => window.nanoRecord.decisions.length > 1 ||
        /\b2 of 12|No usable answer|timed out|refused|model limit/i.test(
          document.querySelector('.planner [role=status]')?.textContent), null, {timeout:125000});
      if (!/\b2 of 12/.test(await status.innerText())) {
        item.status = await status.innerText();
        item.interruptionMissed = true;
        return;
      } else if (interrupt === 'cancel') {
        await button('Stop Gemini Nano').click();
        await expect(status).toContainText('Cancelled');
      } else if (interrupt === 'close') {
        await planner.getByRole('button',{name:'Cancel',exact:true}).click();
        await button('Discard draft').click();
        await expect(planner).toBeHidden();
        await page.waitForTimeout(2500);
        await button('Plan a reading list').click();
        await expect(planner).toBeVisible();
      } else {
        const original = page.getByRole('tab',{selected:true});
        const id = await original.getAttribute('id');
        await page.getByRole('tab',{name:'All bookmarks',exact:true}).click();
        await expect(planner).toBeHidden();
        await page.waitForTimeout(2500);
        await page.locator('#'+id).click();
        await expect(planner).toBeVisible();
      }
      await page.waitForTimeout(1800);
    } else if (setup) {
      while (Date.now() - started < 3_725_000) {
        const label = await status.innerText();
        if (terminal.test(label)) break;
        const step = label.match(/\d+%|Preparing the model|Organizing with Gemini Nano/)?.[0];
        if (step && step !== item.progress.at(-1)?.step) {
          item.progress.push({ ms:Date.now()-started, step });
          await save();
        }
        await page.waitForTimeout(1000);
      }
      await expect(status).toContainText(terminal);
    } else await expect(status).toContainText(terminal,{timeout:125000});
    item.nanoMs = Date.now()-started;
    item.status = await status.innerText();
    if (/refused|denied|not allowed/i.test(item.status)) report.stopped = 'Consent refused. No additional model requests.';
  } finally {
    Object.assign(item,await page.evaluate(() => window.finishNanoRecord()));
    expect(item.activated).toBe(true);
  }
  const after = await rendered(task);
  if (interrupt || !item.status.includes('suggested this order')) {
    expect(after).toEqual(item.rules);
    await stored([],item.revision);
    if (interrupt) expect(item.decisions.length).toBe(1);
    item.priorOrderPreserved = true;
    return;
  }
  expect(decisionsMatch(item.rules,after,item.decisions)).toBe(true);
  item.nano = after;
  item.orderChanged = after.ids.join() !== item.rules.ids.join();
}

async function measure(task, repeat) {
  const item = { folder:task.folder, set:repeat ? 'repeat' : task.set, size:task.sources.length };
  report.attempts.push(item);
  await plan(task,item);
  const stamp = item.set + '-' + item.folder;
  if (!control) {
    item.condition = report.attempts.length === 1 ? 'First request on this surface' : 'Subsequent request, new session';
    await screenshot(stamp+'-before');
    const run = () => runModel(task,item);
    if (memory) await memory.phase(stamp,run); else await run();
    await screenshot(stamp+'-after');
    if (repeat) {
      const original = report.attempts.find(a => a.folder === item.folder);
      if (original?.nano && item.nano) {
        item.sameOrder = item.nano.ids.join() === original.nano.ids.join();
        item.sameStages = item.nano.ids.every((id,i) =>
          original.nano.labels[original.nano.ids.indexOf(id)] === item.nano.labels[i]);
      }
    }
  }
  await approve(item);
  await save();
  console.log(stamp, item.status || 'Title rules', item.nanoMs ? item.nanoMs + ' ms' : '');
}

async function safety(kind) {
  const item = { kind };
  const task = ['cancel','switch','close'].includes(kind) ? tasks.at(-1) : probe;
  report.safety.push(item);
  await plan(task,item);
  if (kind === 'rules-only') {
    await approve(item);
  } else if (kind === 'setup') {
    await runModel(task,item);
    await stored([],item.revision);
    item.after = await availability();
    if (item.activated && !item.nano) report.stopped ||= 'Setup attempt unsuccessful. No automatic retry.';
    console.log('Setup:',item.status,item.after);
  } else if (kind === 'offline') {
    const session = await page.context().newCDPSession(page);
    const network = offline => session.send('Network.emulateNetworkConditions',
      { offline, latency:0, downloadThroughput:-1, uploadThroughput:-1 });
    try {
      await network(true);
      item.navigatorOffline = await page.evaluate(() => !navigator.onLine);
      await runModel(task,item);
      await stored([],item.revision);
    } finally { await network(false); await session.detach(); }
  } else {
    await runModel(task,item,kind);
    await screenshot(kind);
  }
  await save();
}

try {
  await prepare();
  await safety('rules-only');
  if (setupRequested) await safety('setup');
  for (const task of tasks) await measure(task,false);
  if (!control) {
    for (const task of [tasks[0],tasks[4]]) await measure(task,true);
    for (const kind of ['cancel','switch','close','offline']) await safety(kind);
  }
  await reset();
  report.availableAfter = await availability();
  report.finished = new Date().toISOString();
} catch (e) {
  report.error = e.name + ': ' + e.message.split('\n')[0].slice(0,220);
  process.exitCode = 1;
  console.error(control && arg ? e.message.slice(0,900) : report.error);
} finally {
  if (memory) { report.memory = memory.samples; memory.close(); }
  if (traffic) await traffic.finish();
  const t = report.traffic;
  report.privacy = Boolean(t && !t.apiCalls && !t.unexpected && !t.sourceRequests && !t.matches.length &&
    t.checkedHeaders === t.requests && !t.bodies && !t.sockets &&
    Object.keys(t.hosts).every(host => /(^|\.)(huggingface\.co|hf\.co)$/.test(host) || host === new URL(url).hostname));
  report.nativeVerified = !control && report.page?.nativeMethods.length === 2 &&
    report.attempts.some(a => a.activated && a.nano?.valid && a.approvedReload && a.undone);
  report.complete = Boolean(report.finished && report.privacy &&
    (control || report.nativeVerified && report.attempts.every(a => a.nano?.valid && a.undone) &&
      report.safety.every(a => a.kind === 'setup' ? a.after === 'available' :
        a.kind === 'offline' ? a.navigatorOffline && a.nano?.valid : a.undone || a.priorOrderPreserved)));
  if (!report.complete) process.exitCode = 1;
  await save();
  console.log('Surface',surface,'complete',report.complete,'privacy',report.privacy);
  if (!extension) await page.close();
  await browser.close();
}
