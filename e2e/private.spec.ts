import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const canary = 'canary-8c2a-private';
const first = 'https://example.test:8443/watch?v=1&lang=en#start';
const second = 'https://example.test:8443/watch?v=2#end';
const file = (links: string) => '<!DOCTYPE NETSCAPE-Bookmark-file-1><dl><dt><h3>Projects</h3><dl>' + links + '</dl></dl>';
const source = file(
  '<dt><a href="' + first.replace('&', '&amp;') + '">Testing guide</a>' +
  '<dt><a href="' + second + '">Testing checklist</a>' +
  '<dt><a href="https://private.test/' + canary + '">' + canary + '</a>' +
  '<dt><a href="javascript:void(0)">Invalid link</a>' +
  '<img src="/' + canary + '"><iframe src="/' + canary + '"></iframe>'
);
const replacement = file('<dt><a href="https://other.test/">Another link</a>');
const button = (root: Page | Locator, name: string) => root.getByRole('button', { name, exact: true });
const imports = (page: Page) => page.getByRole('region', { name: 'Import & backup' });

async function choose(page: Page, content: string, mode: 'merge' | 'replace' | 'json' = 'merge') {
  const expand = button(page, 'Expand sidebar');
  await expect(expand.or(button(page, 'Collapse sidebar'))).toBeVisible();
  if (await expand.isVisible()) await expand.click();
  await button(page, 'Import & backup').click();
  const dialog = imports(page);
  await dialog.getByLabel('Choose bookmarks file').setInputFiles({
    name: mode === 'json' ? 'shelf.json' : 'bookmarks.html',
    mimeType: mode === 'json' ? 'application/json' : 'text/html',
    buffer: Buffer.from(content),
  });
  await expect(dialog.getByText(/\d+ new/)).toBeVisible();
  if (mode === 'replace') {
    await dialog.getByRole('radio', { name: /Replace/ }).check();
    await expect(dialog.getByRole('radio', { name: /Replace/ })).toBeChecked();
  }
  return dialog;
}

async function seed(page: Page) {
  const dialog = await choose(page, source);
  await expect(dialog).toContainText('3 new');
  await expect(dialog).toContainText('1 invalid');
  await button(dialog, 'Import 3 links').click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Testing guide' })).toHaveAttribute('href', first);
  await expect(page.getByRole('link', { name: 'Testing checklist' })).toHaveAttribute('href', second);
  await expect(page.getByText('Invalid link')).toHaveCount(0);
}

async function download(page: Page, name: string) {
  const pending = page.waitForEvent('download');
  await button(name === 'Back up bookmarks' ? imports(page) : page.getByRole('dialog'), name).click();
  return readFile(await (await pending).path(), 'utf8');
}

async function review(page: Page) {
  await page.getByRole('checkbox', { name: 'Select Testing guide' }).check();
  await page.getByRole('checkbox', { name: 'Select Testing checklist' }).check();
  await button(page, 'Add to shelf').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Shelf name').fill('Sprint review');
  await dialog.getByLabel('Purpose').fill('Before shipping');
  await button(dialog, 'Move up Testing checklist').click();
  return dialog;
}

test.use({ viewport: { width: 1280, height: 800 } });
test.beforeEach(async ({ page }) => {
  await page.goto('/?library=private');
  await expect(page.getByRole('heading', { name: 'Your library is empty' })).toBeVisible();
});

test('previews and cancels, merges conflicts, requires replacement consent and restores HTML backup', async ({ page }) => {
  const canceled = await choose(page, source);
  await button(canceled, 'Cancel').click();
  await expect(page.getByRole('heading', { name: 'Your library is empty' })).toBeVisible();
  await seed(page);
  const duplicate = await choose(page, source.replace('Testing guide', 'Other title'));
  await expect(duplicate).toContainText('3 skipped');
  await expect(duplicate).toContainText(/1 conflicts?/);
  await button(duplicate, 'Done').click();
  await expect(duplicate).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Testing guide' })).toBeVisible();
  const replace = await choose(page, replacement, 'replace');
  await expect(replace).toContainText('3 removed');
  await expect(button(replace, 'Replace library')).toBeDisabled();
  await expect(replace.getByRole('checkbox')).toBeDisabled();
  const backup = await download(page, 'Back up bookmarks');
  expect(backup).toContain(first.replace('&', '&amp;'));
  expect(backup).toContain(second);
  expect(backup).toContain(canary);
  await replace.getByRole('checkbox').check();
  await button(replace, 'Replace library').click();
  await expect(page.getByRole('link', { name: 'Another link' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Testing guide' })).toHaveCount(0);
  const restore = await choose(page, backup, 'replace');
  await download(page, 'Back up bookmarks');
  await restore.getByRole('checkbox').check();
  await button(restore, 'Replace library').click();
  await expect(page.getByRole('link', { name: 'Testing guide' })).toHaveAttribute('href', first);
  await expect(page.getByRole('link', { name: 'Testing checklist' })).toHaveAttribute('href', second);
  await expect(page.getByRole('link', { name: 'Another link' })).toHaveCount(0);
});

test('reviews and declines, saves in order, edits, reloads and undoes only the last change', async ({ page }) => {
  await seed(page);
  await review(page);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('link', { name: 'Testing guide' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Sprint review/ })).toHaveCount(0);
  await button(await review(page), 'Create shelf').click();
  const titles = page.getByRole('main').getByRole('link');
  await expect(titles).toHaveText(['Testing checklist', 'Testing guide']);
  await button(page, 'Edit shelf').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Shelf name').fill('Review revised');
  await dialog.getByLabel('Purpose').fill('After shipping');
  await button(dialog, 'Remove Testing checklist').click();
  await expect(dialog).toContainText('Remove from Sprint review');
  await button(dialog, 'Save changes').click();
  await expect(page.getByRole('heading', { name: 'Review revised' })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: /Review revised/ }).click();
  await expect(page.getByText('After shipping')).toBeVisible();
  await expect(titles).toHaveText(['Testing guide']);
  await button(page, 'Undo last change').click();
  await button(page.getByRole('dialog'), 'Undo change').click();
  await page.getByRole('button', { name: /Sprint review/ }).click();
  await expect(page.getByText('Before shipping')).toBeVisible();
  await expect(titles).toHaveText(['Testing checklist', 'Testing guide']);
  await expect(button(page, 'Undo last change')).toHaveCount(0);
  const blocked = await choose(page, replacement, 'replace');
  await expect(blocked.getByRole('alert')).toContainText(/shelf/);
  await expect(blocked.getByRole('checkbox')).toBeDisabled();
  await expect(button(blocked, 'Replace library')).toBeDisabled();
});

test('keeps private imports and searches local and exports only the selected shelf, then reimports it', async ({ page, context }) => {
  const leaks: string[] = [];
  const origin = new URL(page.url()).origin;
  context.on('request', request => {
    const url = new URL(request.url());
    if (!/^https?:$/.test(url.protocol)) return;
    const data = [url.href, request.postData(), JSON.stringify(request.headers())].join(' ');
    if (url.origin !== origin || data.includes(canary) || url.pathname.startsWith('/api/')) leaks.push(url.pathname);
  });
  page.on('console', msg => { if (msg.text().includes(canary)) leaks.push('console'); });
  await seed(page);
  const input = page.getByRole('textbox', { name: 'Search your library' });
  await input.fill(canary);
  await input.press('Enter');
  await expect(page.getByRole('main').getByRole('link')).toHaveText([canary]);
  await button(page, 'Reset').click();
  await button(await review(page), 'Create shelf').click();
  await button(page, 'Export').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).not.toContainText(canary);
  const json = await download(page, 'Download JSON');
  expect(JSON.parse(json)).toEqual({
    version: 1, name: 'Sprint review', purpose: 'Before shipping', provenance: 'manual',
    links: [{ title: 'Testing checklist', url: second }, { title: 'Testing guide', url: first }],
  });
  await dialog.getByLabel('File format').selectOption('html');
  const html = await download(page, 'Download HTML');
  expect(html).not.toContain(canary);
  expect(html).toContain(first.replace('&', '&amp;'));
  expect(html.indexOf(second)).toBeLessThan(html.indexOf(first.replace('&', '&amp;')));
  expect(html).toContain(second);
  await page.keyboard.press('Escape');
  const restore = await choose(page, json, 'json');
  await expect(restore).toContainText('Sprint review (2)');
  await expect(restore).toContainText('2 skipped');
  await button(restore, 'Import shelf').click();
  await page.getByRole('button', { name: /Sprint review \(2\)/ }).click();
  await expect(page.getByRole('main').getByRole('link')).toHaveText(['Testing checklist', 'Testing guide']);
  await page.getByRole('link', { name: 'Sample library' }).click();
  await expect(page.getByLabel('Search your library')).toHaveValue('');
  await page.getByRole('button', {name: 'Expand sidebar'}).click();
  await page.locator('.rail').getByRole('button', {name:'Ask sample agent'}).click();
  await expect(page.getByRole('textbox', { name: 'Ask the sample agent' })).toBeVisible();
  await expect(page.getByRole('main').getByRole('link').first()).toBeVisible();
  await expect(page.getByText(canary)).toHaveCount(0);
  await expect(page.getByText('Sprint review')).toHaveCount(0);
  await page.getByRole('link', { name: 'My library' }).click();
  await expect(page.getByRole('heading', { name: 'Sprint review (2)' })).toBeVisible();
  await expect(page.getByRole('main').getByRole('link')).toHaveText(['Testing checklist', 'Testing guide']);
  await page.getByRole('button', { name: /All bookmarks/ }).click();
  await expect(page.getByRole('link', { name: canary })).toBeVisible();
  expect(leaks).toEqual([]);
});

test('rejects approval when a second tab changes the library after review began', async ({ page, context }) => {
  await seed(page);
  const pending = await review(page);
  const other = await context.newPage();
  await other.goto('/?library=private');
  const merge = await choose(other, replacement);
  await button(merge, 'Import 1 link').click();
  await expect(other.getByRole('link', { name: 'Another link' })).toBeVisible();
  await button(pending, 'Create shelf').click();
  await expect(pending.getByRole('alert')).toContainText(/library changed/);
  await page.reload();
  await expect(page.getByRole('link', { name: 'Another link' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Sprint review/ })).toHaveCount(0);
});

test('small-screen import and shelf review stay on screen and restore focus after Escape', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await button(page, 'Import bookmarks').click();
  const panel = imports(page);
  await panel.getByLabel('Choose bookmarks file').setInputFiles({
    name: 'bookmarks.html', mimeType: 'text/html', buffer: Buffer.from(source),
  });
  await expect(panel).toContainText('3 new');
  await expect(panel.evaluate(el => el.scrollWidth <= el.clientWidth)).resolves.toBe(true);
  await button(panel, 'Import 3 links').click();
  await expect(panel).toHaveCount(0);
  await review(page);
  const dialog = page.getByRole('dialog');
  await expect(dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).resolves.toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  const opener = button(page, 'Add to shelf');
  await expect(opener).toBeFocused({ timeout: 1500 });
  await opener.press('Enter');
  await dialog.getByLabel('Shelf name').fill('Mobile links');
  await button(dialog, 'Create shelf').click();
  await expect(page.getByRole('heading', { name: 'Mobile links' })).toBeVisible();
  await expect(page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).resolves.toBe(true);
});

test('restores a full HTML backup larger than either import limit in a fresh profile', async ({page, browser}) => {
  test.setTimeout(180000);
  const title = 'Notes & café ' + 'x'.repeat(8500);
  for (const part of [0, 1]) {
    const content = file(Array.from({length: 1000}, (_, i) =>
      '<dt><a tags="reading" href="https://example.test/' + part + '/' + i + '">' + title + i + '</a>').join(''));
    const panel = await choose(page, content);
    await button(panel, 'Import 1000 links').click();
    await expect(panel).toHaveCount(0);
  }
  await button(page, 'Import & backup').click();
  const backup = await download(page, 'Back up bookmarks');
  expect(backup.length).toBeGreaterThan(16 * 1024 * 1024);
  const other = await browser.newPage();
  try {
    await other.goto(page.url());
    const preview = await choose(other, backup);
    await button(preview, 'Import 2000 links').click();
    await expect(preview).toHaveCount(0);
    await button(other, 'Import & backup').click();
    const restored = await download(other, 'Back up bookmarks');
    expect(restored === backup).toBe(true);
    await imports(other).getByLabel('Choose bookmarks file').setInputFiles({
      name: 'incomplete.html', mimeType: 'text/html', buffer: Buffer.from(backup.slice(0, -10)),
    });
    await expect(imports(other).getByRole('alert')).toContainText('complete ShelfEngine');
    await expect(imports(other).getByRole('button', {name: /Import \d/})).toHaveCount(0);
  } finally { await other.close(); }
});

test('restores every match in large local searches without losing selected links', async ({page}) => {
  const data = file(Array.from({length: 5001}, (_, i) =>
    '<dt><a href="https://example.test/' + i + '">Workshop ' + i + '</a>').join(''));
  const panel = await choose(page, data);
  await button(panel, 'Import 5001 links').click();
  const query = page.getByLabel('Search your library');
  await query.fill('workshop');
  await query.press('Enter');
  await expect(page.locator('.count')).toHaveText('5001 matching links');
  await page.getByRole('checkbox').first().check();
  const first = await page.locator('.bookmarks a').first().innerText();
  await page.reload();
  await expect(query).toHaveValue('workshop');
  await expect(page.locator('.count')).toHaveText('5001 matching links');
  await expect(page.locator('.selected a')).toHaveText(first);
});

test('after replacement a restored review flags missing links before allowing approval', async ({page}) => {
  await seed(page);
  await page.getByRole('checkbox', {name: 'Select Testing guide'}).check();
  await page.getByRole('checkbox', {name: 'Select Testing checklist'}).check();
  await button(page, 'Plan selected links (2)').click();
  await button(page, 'Review reading list').click();
  await page.getByLabel('Shelf name').fill('Recovery');
  await page.getByLabel('Purpose').fill('Keep these notes');
  await page.waitForFunction(() => localStorage.getItem('shelfengine:tabs:v1:private')?.includes('Keep these notes'));
  await page.goto('/import?library=private');
  await expect(imports(page)).toBeVisible();
  const panel = await choose(page, file('<dt><a href="' + second + '">Testing checklist</a>'), 'replace');
  await download(page, 'Back up bookmarks');
  await panel.getByRole('checkbox').check();
  await button(panel, 'Replace library').click();
  await expect(panel).toHaveCount(0);
  await page.getByRole('tab', { name: /Reading list/ }).click();
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('Remove missing links');
  await expect(button(page, 'Review current links')).toBeDisabled();
  await page.getByRole('button', { name: /Remove missing link/ }).click();
  await button(page, 'Review current links').click();
  await expect(page.getByLabel('Purpose')).toHaveValue('Keep these notes');
  await button(page, 'Create shelf').click();
  await expect(page.locator('h1')).toHaveText('Recovery');
  await expect(page.locator('.bookmarks a')).toHaveText(['Testing checklist']);
});

test('rejects an incomplete small ShelfEngine backup before a replacement', async ({ page }) => {
  await seed(page);
  await button(page, 'Import & backup').click();
  const backup = await download(page, 'Back up bookmarks');
  const end = backup.indexOf('</a>') + 4;
  expect(end).toBeGreaterThan(4);
  const panel = imports(page);
  await panel.getByLabel('Choose bookmarks file').setInputFiles({
    name: 'partial.html', mimeType: 'text/html', buffer: Buffer.from(backup.slice(0, end)),
  });
  await expect(panel.getByRole('alert')).toContainText('complete ShelfEngine');
  await expect(panel.getByRole('radio', { name: /Replace/ })).toHaveCount(0);
  await button(panel, 'Cancel').click();
  await expect(page.locator('.bookmarks a')).toHaveCount(3);
});

test('refreshes relative date filters on reload when saved links age out', async ({ page }) => {
  const now = Date.now();
  await page.clock.setFixedTime(now);
  const then = Math.floor(now / 1000) - 6 * 86400;
  const data = file('<dt><a href="https://old.test/" add_date="' + then + '">Older</a>' +
    '<dt><a href="https://new.test/" add_date="' + Math.floor(now / 1000) + '">Newer</a>');
  const panel = await choose(page, data);
  await button(panel, 'Import 2 links').click();
  await button(page, 'Filters').click();
  await page.getByLabel('Date saved').selectOption('7d');
  await expect(page.locator('.count')).toHaveText('2 matching links');
  await page.clock.setFixedTime(now + 2 * 86400000);
  await page.reload();
  await expect(page.locator('.count')).toHaveText('1 matching link');
  await expect(page.locator('.bookmarks a')).toHaveText(['Newer']);
});

test('keeps an over-capacity reading review editable across reload without saving it', async ({ page }) => {
  const links = Array.from({ length: 100 }, (_, i) => ({ title: 'Item ' + i, url: 'https://full.test/' + i }));
  const shelf = { version: 1, name: 'Full shelf', purpose: '', provenance: 'manual', links };
  await button(await choose(page, JSON.stringify(shelf), 'json'), 'Import shelf').click();
  await expect(imports(page)).toHaveCount(0);
  await button(await choose(page, replacement.replace('<a ', '<a add_date="1700000000" ')), 'Import 1 link').click();
  await page.getByRole('checkbox', { name: 'Select Another link' }).check();
  await button(page, 'Plan selected links (1)').click();
  await button(page, 'Review reading list').click();
  await page.getByLabel('Destination').selectOption({ label: 'Add to Full shelf' });
  await expect(page.locator('.review li')).toHaveCount(101);
  await page.getByLabel('Shelf name').fill('Unfinished merge');
  await page.reload();
  await expect(page.getByLabel('Shelf name')).toHaveValue('Unfinished merge');
  await expect(page.locator('.review li')).toHaveCount(101);
  await expect(button(page, 'Save changes')).toBeDisabled();
  await button(page, 'Remove Item 0').click();
  await button(page, 'Save changes').click();
  await expect(page.locator('h1')).toHaveText('Unfinished merge');
  await expect(page.locator('.bookmarks a')).toHaveCount(100);
  await expect(page.locator('.bookmarks a').last()).toHaveText('Another link');
});

test('keeps a destination shelf’s written purpose when reordering a reading plan', async ({ page }) => {
  await seed(page);
  await button(await review(page), 'Create shelf').click();
  await button(page, 'Plan a reading list').click();
  await button(page, 'Review reading list').click();
  await page.getByLabel('Destination').selectOption({ label: 'Add to Sprint review' });
  await expect(page.getByLabel('Purpose')).toHaveValue('Before shipping');
  await button(page, 'Move up Testing guide').click();
  await expect(page.getByLabel('Purpose')).toHaveValue('Before shipping');
});

test('preserves edits to a generated purpose through the planner and reload', async ({ page }) => {
  await seed(page);
  await button(page, 'Plan a reading list').click();
  await button(page, 'Review reading list').click();
  const purpose = page.getByLabel('Purpose');
  const note = (await purpose.inputValue()) + '. Read together on Friday';
  await purpose.fill(note);
  await button(page, 'Back to plan').click();
  await button(page, 'Review reading list').click();
  await expect(purpose).toHaveValue(note);
  await page.reload();
  await page.getByRole('button', { name: /^Move down / }).first().click();
  await expect(purpose).toHaveValue(note);
  await button(page, 'Create shelf').click();
  await expect(page.locator('.purpose')).toHaveText(note);
  await page.reload();
  await button(page, 'Edit shelf').click();
  await page.getByRole('button', { name: /^Move down / }).first().click();
  await expect(purpose).toHaveValue(note);
});

test('reruns a submitted local search after importing new bookmarks in another tab', async ({ page }) => {
  await seed(page);
  await button(page, 'New tab').click();
  await button(page, 'New search').click();
  const input = page.getByLabel('Search your library');
  await input.fill('Testing');
  await input.press('Enter');
  await expect(page.locator('.bookmarks a')).toHaveCount(2);
  const panel = await choose(page, replacement.replace('Another link', 'Testing fixture'));
  await button(panel, 'Import 1 link').click();
  await expect(page.locator('.bookmarks a')).toHaveCount(4);
  await page.reload();
  await page.getByRole('tab', { name: 'Testing', exact: true }).click();
  await expect(input).toHaveValue('Testing');
  await expect(page.locator('.bookmarks a')).toHaveCount(3);
  await expect(page.locator('.bookmarks a')).toContainText(['Testing fixture']);

  await button(page, 'Filters').click();
  await page.getByLabel('Domain').selectOption('other.test');
  await expect(page.locator('.bookmarks a')).toHaveText(['Testing fixture']);
  const more = file('<dt><a href="https://other.test/next">Testing again</a>');
  await button(await choose(page, more), 'Import 1 link').click();
  await expect(page.locator('.bookmarks a')).toHaveCount(5);
  await page.getByRole('tab', { name: 'Testing', exact: true }).click();
  await expect(page.locator('.bookmarks a')).toHaveCount(2);
  await page.reload();
  await expect(page.locator('.bookmarks a')).toHaveCount(2);
});
