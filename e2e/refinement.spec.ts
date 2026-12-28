import { expect, test, type Page } from '@playwright/test';

const button = (p: Page, name: string) => p.getByRole('button', {name, exact:true});
const session = 'shelfengine:tabs:v1:sample';

test('the same rail preserves the current selection, order, goal, focus, scroll and mode', async ({page}) => {
  const requests: string[] = [];
  page.on('request', r => {
    if (/agent-atlas|\/api\//.test(r.url())) requests.push(r.url());
  });
  await page.goto('/');
  const expand = button(page,'Expand sidebar');
  await expect(expand).toHaveAttribute('aria-expanded','false');
  const check = page.getByRole('checkbox');
  await expect(check).toHaveCount(30);
  await check.nth(2).check();
  await check.nth(4).check();
  await expect(page.locator('.planner')).toHaveCount(0);
  await button(page,'Plan selected links (2)').click();
  const goal = page.getByLabel('Reading goal');
  await goal.fill('Prepare a lab');
  const sources = await page.locator('.reading a').allTextContents();
  await check.nth(7).check();
  await expect(page.locator('.reading a')).toHaveText(sources);
  await expect(button(page,'Return to pinned plan')).toBeVisible();
  await page.locator('main').evaluate(el => { el.scrollTop = 320; });
  const snapshot = () => page.evaluate(() => ({
    id: document.querySelector('[aria-selected=true]')?.id,
    order: Array.from(document.querySelectorAll<HTMLAnchorElement>('.bookmarks a'), a => a.href),
    chosen: Array.from(document.querySelectorAll<HTMLInputElement>('.bookmarks input:checked'), i => i.ariaLabel),
    top: document.querySelector('main')!.scrollTop,
  }));
  const before = await snapshot();
  expect(before.top).toBeGreaterThan(0);
  await expand.click();
  await expect(button(page,'Collapse sidebar')).toBeFocused();
  expect(await snapshot()).toEqual(before);
  await expect(goal).toHaveValue('Prepare a lab');
  await page.reload();
  await expect(button(page,'Collapse sidebar')).toBeVisible();
  await expect(goal).toHaveValue('Prepare a lab');
  await expect(page.locator('.reading a')).toHaveText(sources);
  expect(requests).toEqual([]);
});

test('local query, typed draft and selected links stay local across Ask and back', async ({page}) => {
  const requests: string[] = [];
  page.on('request', request => {
    if (request.url().includes('/api/') || request.url().includes('agent-atlas')) requests.push(request.url());
  });
  await page.goto('/');
  const input = page.getByLabel('Search your library');
  await input.fill('accessibility');
  await input.press('Enter');
  await expect(page.locator('.bookmarks li')).toHaveCount(5);
  await page.getByRole('checkbox').first().check();
  await input.fill('unsent-lab-812');
  const order = await page.locator('.bookmarks a').allTextContents();
  await button(page,'Local search').click();
  await page.locator('.modeOptions').getByRole('button',{name:'Ask sample agent'}).click();
  await expect(page.getByLabel('Ask the sample agent')).toHaveValue('');
  await expect(page.locator('.bookmarks input:checked')).toHaveCount(0);
  await button(page,'Browser agents').click();
  await page.locator('.mode>button').click();
  await button(page,'Local search').click();
  await expect(input).toHaveValue('unsent-lab-812');
  await expect(page.locator('.bookmarks a')).toHaveText(order);
  await expect(page.locator('.bookmarks input:checked')).toHaveCount(1);
  expect(requests).toEqual([]);
});

test('full tab session cannot be lost when opening settings from a direct link', async ({page}) => {
  await page.goto('/');
  await page.waitForFunction(key => !!localStorage.getItem(key),session);
  for (let i=1; i<=11; i++) {
    await button(page,'New tab').click();
    await button(page,'New search').click();
    await page.getByLabel('Search your library').fill('Session ' + i);
    await page.getByLabel('Search your library').press('Enter');
    await expect(page.locator('h1')).toHaveText('Session ' + i);
  }
  await page.waitForFunction(key => JSON.parse(localStorage.getItem(key)!).tabs.length === 12,session);
  await page.goto('/?view=settings');
  await expect(page.getByRole('tab')).toHaveCount(12);
  await expect(page.getByText(/Close a tab before opening another/)).toBeVisible();
  await page.reload();
  await expect(page.getByRole('tab')).toHaveCount(12);
  await expect(page.getByLabel('Search your library')).toHaveValue('Session 11');
});

test('sticky controls never cover the focused checkbox on a phone', async ({page}) => {
  await page.setViewportSize({width:320,height:568});
  await page.goto('/');
  const row = page.getByRole('checkbox').nth(6);
  await row.evaluate(el => el.scrollIntoView({block:'end'}));
  await row.check();
  await expect(row).toBeFocused();
  await expect.poll(() => row.evaluate(el => {
    const box = el.getBoundingClientRect();
    return document.elementFromPoint(box.x + box.width/2, box.y + box.height/2) === el;
  })).toBeTruthy();
});
