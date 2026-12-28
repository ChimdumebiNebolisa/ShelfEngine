import { test, expect, type Page } from '@playwright/test';

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
const help = 'Help & getting started';

async function selected(page: Page) {
  await page.goto('/');
  const input = page.getByLabel('Search your library');
  await input.fill('accessibility');
  await input.press('Enter');
  await expect(page.locator('.count')).toHaveText('5 matching links');
  for (const i of [0, 1]) await page.locator('.bookmarks input').nth(i).check();
  return input;
}

test('Help keeps a live draft across the sheet breakpoint and Escape acts only on the top dialog', async ({ page }) => {
  await selected(page);
  await button(page, /Plan selected/).click();
  await page.getByLabel('Reading goal').fill('Review this order');
  await button(page, /Move down/).first().click();
  const order = await page.locator('.reading a').allTextContents();
  await button(page, help).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('dialog:modal summary')).toHaveCount(5);
  await page.setViewportSize({ width: 1000, height: 818 });
  await expect(page.locator('dialog:modal')).toHaveCount(1);
  await expect(page.locator('dialog:modal')).toHaveAccessibleName('Getting started');
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog:modal')).toHaveAccessibleName('Plan a reading list');
  await expect(page.getByLabel('Reading goal')).toHaveValue('Review this order');
  expect(await page.locator('.reading a').allTextContents()).toEqual(order);
  await page.setViewportSize({ width: 1280, height: 800 });
  await button(page, 'Review reading list').click();
  await button(page, 'Cancel').click();
  await button(page, 'Discard draft').click();
  await expect(button(page, /Plan selected/)).toBeFocused();
  await expect(page.locator('.bookmarks input:checked')).toHaveCount(2);
});

test('direct approval preserves selection and draft, reload restores submitted search, success retires Undo notice', async ({ page }) => {
  const input = await selected(page);
  const source = await page.locator('[role=tab][aria-selected=true]').getAttribute('id');
  const hits = await page.locator('.bookmarks a.title').allTextContents();
  expect(hits.length).toBe(5);
  for (const name of ['First shelf', 'Second shelf']) {
    await input.fill('unsent.local');
    await button(page, 'Add to shelf').click();
    await page.getByLabel('Shelf name').fill(name);
    await button(page, 'Create shelf').click();
    await expect(button(page, 'Undo last change')).toBeVisible();
    await expect(page.getByText(/Last shelf change undone/)).toHaveCount(0);
    const shelf = await page.locator('[role=tab][aria-selected=true]').getAttribute('id');
    expect(shelf).not.toBe(source);
    await page.locator('#' + source).click();
    await expect(input).toHaveValue('unsent.local');
    await page.reload();
    await expect(input).toHaveValue('accessibility');
    await expect(page.locator('.bookmarks a.title')).toHaveText(hits);
    await expect(page.locator('.bookmarks input:checked')).toHaveCount(2);
    await page.locator('#' + shelf).click();
    await button(page, 'Undo last change').click();
    await button(page, 'Undo change').click();
    await expect(page.getByText(/Last shelf change undone/)).toBeVisible();
    await expect(page.locator('#' + source)).toHaveAttribute('aria-selected', 'true');
  }
});

test('pending sample requests have no definitive count and Help never replays or cancels them', async ({ page }) => {
  let calls = 0;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/chat/completions', async route => { calls++; await gate; await route.abort(); });
  await page.goto('/');
  await page.locator('.rail').getByRole('button', { name: 'Ask sample agent' }).click();
  await page.getByLabel('Ask the sample agent').fill('Find accessibility');
  await button(page, 'Ask agent').click();
  await expect.poll(() => calls).toBe(1);
  await button(page, help).click();
  await page.keyboard.press('Escape');
  await expect(button(page, 'Stop')).toBeVisible();
  await expect(page.locator('.count, .empty')).toHaveCount(0);
  await button(page, 'Stop').click();
  release();
  await expect(page.locator('.count')).toHaveText('30 saved links');
  await expect(page.locator('.conversation')).toHaveCount(0);
  expect(calls).toBe(1);
});

test('completed sample turns survive scope switches within a page only, and never replay', async ({ page }) => {
  const calls: string[] = [];
  page.on('request', request => {
    if (request.url().endsWith('/api/chat/completions')) calls.push(request.postData() || '');
  });
  await page.goto('/');
  await button(page, 'Expand sidebar').click();
  await page.locator('.rail').getByRole('button', { name: 'Ask sample agent' }).click();
  const input = page.getByLabel('Ask the sample agent');
  const message = 'Find official browser-agent documentation';
  await input.fill(message);
  await input.press('Enter');
  await expect(page.locator('.conversation')).toContainText(message, { timeout: 60000 });
  const count = calls.length;
  expect(count).toBeGreaterThan(0);
  const links = await page.locator('.bookmarks a.title').allTextContents();
  expect(links.length).toBeGreaterThan(0);
  const source = await page.locator('[role=tab][aria-selected=true]').getAttribute('id');
  await page.locator('.scope a', { hasText: 'My library' }).click();
  await button(page, 'Expand sidebar').click();
  await button(page, help).click();
  await expect(page.locator('dialog summary')).toHaveCount(3);
  await page.keyboard.press('Escape');
  await page.locator('.scope a', { hasText: 'Sample library' }).click();
  await expect(page.locator('#' + source)).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.conversation')).toContainText(message);
  await expect(page.locator('.bookmarks a.title')).toHaveText(links);
  expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toContain(message);
  await page.reload();
  await expect(input).toBeEditable();
  await expect(page.locator('.conversation')).toHaveCount(0);
  expect(calls).toHaveLength(count);
});

test('a new one-use approval supersedes Help without stacking modal decisions', async ({ page }) => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/chat/completions', async route => { await gate; await route.continue(); });
  await page.goto('/');
  await page.locator('.rail').getByRole('button', { name: 'Ask sample agent' }).click();
  await page.getByLabel('Ask the sample agent').fill('Make a shelf for web accessibility and save it now');
  await button(page, 'Ask agent').click();
  await button(page, help).click();
  await expect(page.locator('dialog:modal')).toHaveAccessibleName('Getting started');
  release();
  await expect(page.locator('dialog:modal')).toContainText('Save to the sample library', { timeout: 60000 });
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog:modal')).toHaveCount(0);
  await expect(page.locator('.conversation')).toContainText('declined', { timeout: 30000 });
});
