import { expect, test, type Page } from '@playwright/test';
import { join } from 'node:path';

function panel(page: Page) {
  return page.getByRole('region', { name: 'Import & backup' });
}

async function choose(page: Page, name: string, data: string | Buffer) {
  await panel(page).getByLabel('Choose bookmarks file').setInputFiles({
    name, mimeType: name.endsWith('.json') ? 'application/json' : 'text/html',
    buffer: typeof data === 'string' ? Buffer.from(data) : data,
  });
}

const marker = 'synthetic-import-b570';
const source = '<dl><dt><h3>Research &amp; notes</h3><dl>' +
  ['Focus management', 'Keyboard access', 'Testing shortcuts', 'Event handling', 'Navigation'].map((title, i) =>
    '<dt><a tags="keyboard, ' + marker + '" href="https://docs.test:' + (8300 + i) + '/guide?' + marker + '=1#focus">' + title + '</a>').join('') +
  '<dt><a href="https://docs.test:8300/guide?' + marker + '=1#focus">Another title</a></dl></dl>';

test('rejects invalid and oversized files, previews safe links inertly and cancels without a write', async ({page}) => {
  const leaks: string[] = [];
  page.on('request', request => {
    if (request.url().includes(marker) || request.postData()?.includes(marker)) leaks.push(request.url());
  });
  await page.goto('/import?library=private');
  const region = panel(page);
  const alert = region.getByRole('alert');
  await choose(page, 'bad.json', '{"notes":"' + marker);
  await expect(alert).toContainText('Invalid JSON');
  await expect(alert).not.toContainText(marker);
  await choose(page, 'oversized.html', Buffer.alloc(12 * 1024 * 1024 + 1, 32));
  await expect(alert).toContainText('12 MB');
  await choose(page, 'browser-bookmarks.html', source);
  await expect(region).toContainText('5 new');
  await expect(region).toContainText('1 duplicate in file');
  await expect(region).toContainText('0 already saved');
  if (process.env.IMPORT_EVIDENCE) await page.screenshot({path: join(process.env.IMPORT_EVIDENCE, 'import-private.png')});
  await region.getByRole('button', {name:'View all 6'}).click();
  await region.locator('summary').first().click();
  await expect(region.getByText('https://docs.test:8300/guide?' + marker + '=1#focus', {exact:true}).first()).toBeVisible();
  await expect(region.getByText('Tags · keyboard, ' + marker).first()).toBeVisible();
  await expect(region.locator('.import-status').last()).toHaveText('Duplicate');
  const invalid = '<dl><dt><a href="javascript:void(0)">Unsupported</a><dt><a href="">Incomplete</a></dl>' +
    '<img src="/' + marker + '"><iframe src="/' + marker + '"></iframe><script>document.title="' + marker + '"</script>';
  await choose(page, 'mixed.html', source + invalid);
  await expect(region).toContainText('1 malformed or unsafe');
  await expect(region).toContainText('1 unsupported');
  await expect(region.getByRole('link')).toHaveCount(0);
  await page.setViewportSize({ width: 320, height: 760 });
  await region.locator('summary').first().click();
  await expect(region.evaluate(el => el.scrollWidth <= el.clientWidth)).resolves.toBe(true);
  await expect(page.locator('main').evaluate(el => el.scrollWidth <= el.clientWidth)).resolves.toBe(true);
  if (process.env.IMPORT_EVIDENCE) await page.screenshot({path: join(process.env.IMPORT_EVIDENCE, 'import-narrow.png')});
  await region.getByRole('button', {name:'Cancel'}).click();
  await page.reload();
  await expect(page.getByRole('heading', {name: 'Your library is empty'})).toBeVisible();
  expect(leaks).toEqual([]);
});

test('a second tab cannot silently change a confirmed import preview', async ({ page, context }) => {
  await page.goto('/import?library=private');
  await choose(page, 'links.html', source);
  await expect(panel(page)).toContainText('5 new');
  const second = await context.newPage();
  await second.goto('/import?library=private');
  await choose(second, 'other.html', '<dl><dt><a href="https://other.test/">Other source</a></dl>');
  await panel(second).getByRole('button', { name: 'Import 1 link' }).click();
  await expect(second.getByRole('link',{name:'Other source'})).toBeVisible();
  await page.bringToFront();
  await panel(page).getByRole('button', { name: 'Import 5 links' }).click();
  await expect(panel(page).getByRole('alert')).toContainText('library changed');
  await panel(page).getByRole('button', {name: 'Cancel'}).click();
  await page.reload();
  await expect(page.getByRole('link',{name:'Other source'})).toBeVisible();
  await expect(page.getByRole('link',{name:'Focus management'})).toHaveCount(0);
});
