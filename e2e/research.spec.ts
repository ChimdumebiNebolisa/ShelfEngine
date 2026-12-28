import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test('without Nano, refine a cited plan, decline it, save it, reopen, and undo', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, 'LanguageModel', { value: undefined }));
  const calls: string[] = [];
  page.on('request', r => { if (r.url().includes('/api/')) calls.push(r.url()); });
  await page.goto('/');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Plan a reading list').click();
  await page.getByRole('button', {name: 'Plan first 12 links'}).click();
  await expect(page.getByLabel('Reading goal')).toHaveValue('Reading list');
  await button('Cancel').click();
  await expect(button('Local search')).toHaveAttribute('aria-expanded','false');
  await page.getByLabel('Search your library').fill('accessibility');
  await button('Search').click();
  await button('Plan a reading list').click();
  await expect(page.getByText(/Gemini Nano is unavailable/)).toBeVisible();
  await expect(page.locator('.reading li').first()).toBeVisible();
  await page.locator('.evidence button').first().click();
  await expect(page.locator('.reading a').first()).toBeFocused();
  const initial = await page.locator('.reading a').allTextContents();
  expect(initial.length).toBeGreaterThan(1);
  for (const cmd of ['exclude nonexistent', 'reverse', 'first 2']) {
    await page.getByLabel('Refine reading list').fill(cmd);
    await button('Refine').click();
  }
  await expect(page.locator('.reading a')).toHaveText(initial.slice().reverse().slice(0, 2));
  await page.getByLabel('Reading goal').fill('Keyboard review');
  await button('Review reading list').click();
  await button('Cancel').click();
  await button('Discard draft').click();
  await page.getByRole('button', {name: 'Expand sidebar'}).click();
  await expect(page.locator('nav b')).toHaveCount(0);
  await button('Plan a reading list').click();
  await page.getByLabel('Reading goal').fill('Keyboard review');
  await button('Review reading list').click();
  await button('Create shelf').click();
  await expect(page.getByRole('heading', { name: 'Keyboard review' })).toBeVisible();
  await page.getByText(/Activity ·/).click();
  await expect(page.locator('.activity')).toContainText('Validated');
  await page.reload();
  await page.getByRole('button', { name: /Keyboard review/ }).click();
  await expect(page.locator('.bookmarks a')).toHaveText(initial);
  await button('Undo last change').click();
  await button('Undo change').click();
  await expect(page.locator('nav b')).toHaveCount(0);
  expect(calls).toEqual([]);
});

test('private duplicate review keeps variants, restricts the list and never calls an agent', async ({page}) => {
  const requests: string[] = [];
  page.on('request', req => {
    if (req.url().includes('/api/') || [req.url(),req.postData(),JSON.stringify(req.headers())].join('').includes('hidden-410')) requests.push(req.url());
  });
  await page.goto('/?library=private');
  await page.getByRole('button', {name: 'Expand sidebar'}).click();
  await page.getByRole('button',{name:'Import & backup'}).click();
  const links = ['?v=1#top','?v=1&utm_campaign=hidden-410#end','?v=2'].map((part,i) =>
    '<dt><a href="https://test.example/watch' + part + '">Tutorial hidden-410 ' + i + '</a></dt>');
  await page.getByLabel('Choose bookmarks file').setInputFiles({name:'research.html',mimeType:'text/html',buffer:Buffer.from('<dl>'+links.join('')+'</dl>')});
  await page.getByText('Import 3 links').click();
  await page.getByRole('button',{name:/Possible duplicates 1/}).click();
  await expect(page.locator('dialog input')).toHaveCount(2);
  await page.locator('dialog input').first().check();
  await page.getByText('Review shelf (1)').click();
  await page.getByText('Cancel').click();
  await expect(page.locator('.bookmarks li')).toHaveCount(3);
  await page.getByText('Plan a reading list').click();
  for (const width of [360, 768, 1280]) {
    await page.setViewportSize({width,height:790});
    expect(await page.locator('.planner:visible').evaluate(d => d.scrollWidth <= d.clientWidth)).toBeTruthy();
  }
  const issues = await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa']).analyze();
  expect(issues.violations.map(issue=>issue.id)).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(page.getByText('Plan a reading list')).toBeFocused();
  expect(requests).toEqual([]);
});

test('explicit setup can be cancelled and a malformed response cannot write a shelf (API fixture)', async ({ page }) => {
  await page.addInitScript(() => {
    let n = 0;
    Object.defineProperty(window, 'LanguageModel', {value: {
      availability: async () => 'downloadable',
      create: async ({ signal, monitor }: { signal: AbortSignal; monitor: (t: EventTarget) => void }) => {
        const target = new EventTarget();
        monitor(target);
        target.dispatchEvent(new ProgressEvent('downloadprogress', { loaded: 1 }));
        if (!n++) await new Promise((_ok,fail) => signal.addEventListener('abort', () => fail(signal.reason)));
        return { prompt: async () => '{"items":[{"source":42,"stage":"Save"}]}', destroy() {} };
      }
    }});
  });
  await page.goto('/');
  await page.getByText('Plan a reading list').click();
  await page.getByRole('button', {name: 'Plan first 12 links'}).click();
  const run = page.getByRole('button', {name:'Set up and run Gemini Nano'});
  await run.click();
  await expect(page.locator('.planner [role=status]')).toContainText('Download complete');
  await page.getByText('Stop Gemini Nano').click();
  await expect(page.locator('.planner [role=status]')).toContainText('Cancelled');
  await run.click();
  await expect(page.locator('.planner [role=status]')).toContainText('No usable answer');
  await page.keyboard.press('Escape');
  await expect(page.locator('nav b')).toHaveCount(0);
});

test('changing the reviewed list removes outdated summaries and leaves hand-written notes intact', async ({ page }) => {
  const button = (name:string) => page.getByRole('button',{ name, exact:true });
  await page.goto('/');
  await button('Plan a reading list').click();
  await page.getByRole('button', {name: 'Plan first 12 links'}).click();
  await button('Review reading list').click();
  await expect(page.getByLabel('Purpose')).toHaveValue(/Reading order/);
  await page.getByRole('button',{name:/Remove /}).first().click();
  await expect(page.getByLabel('Purpose')).toHaveValue('');
  await page.getByLabel('Purpose').fill('Practice');
  await page.getByRole('button',{name:/Remove /}).first().click();
  await expect(page.getByLabel('Purpose')).toHaveValue('Practice');
});

test('selection crossing searches uses the selected folder with a valid length', async ({ page }) => {
  await page.goto('/?library=private');
  await page.getByRole('button', {name: 'Expand sidebar'}).click();
  await page.getByRole('button',{name:'Import & backup'}).click();
  const file='<dl><dt><h3>' + 'Climate'.repeat(19) + '</h3><dl><dt><a href="https://a.example/">Weather topics</a></dl></dt><dt><a href="https://b.example/">Physics</a></dl>';
  await page.getByLabel('Choose bookmarks file').setInputFiles({name:'source.html',mimeType:'text/html',buffer:Buffer.from(file)});
  await page.getByText('Import 2 links').click();
  await page.getByLabel('Select Weather topics').check();
  await page.getByLabel('Search your library').fill('Physics');
  await page.getByLabel('Search your library').press('Enter');
  await expect(page.locator('.bookmarks li')).toHaveCount(1);
  await page.getByText('Plan selected links (1)').click();
  await expect(page.getByLabel('Reading goal')).toHaveValue('Climate'.repeat(19).slice(0,100));
  await page.getByText('Review reading list').click();
  await page.getByText('Create shelf').click();
  await expect(page.locator('h1')).toHaveText('Climate'.repeat(19).slice(0,100));
  await expect(page.locator('.bookmarks a')).toHaveText(['Weather topics']);
});
