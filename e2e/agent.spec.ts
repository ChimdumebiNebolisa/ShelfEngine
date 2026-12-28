import { expect, test } from '@playwright/test';

test('agent preserves the topic and latest limit through refinements and approval', async ({ page }) => {
  const payloads: string[] = [];
  page.on('request', request => {
    if (request.url().endsWith('/api/chat/completions')) payloads.push(request.postData() || '');
  });
  await page.goto('/');
  await expect(page.locator('.bookmarks li').first()).toBeVisible();
  await page.getByRole('button', {name: 'Expand sidebar'}).click();
  await page.locator('.rail').getByRole('button', {name:'Ask sample agent'}).click();
  const input = page.getByLabel('Ask the sample agent');
  async function ask(message: string) {
    await expect(input).toBeEditable({ timeout: 30000 });
    await input.fill(message);
    await input.press('Enter');
  }
  const review = page.getByRole('dialog');
  await ask('Make a shortlist of the top 2 links about accessibility');
  await expect(page.getByRole('button', { name: 'Review shelf (2)' })).toBeVisible({ timeout: 65000 });
  await ask('Save it now');
  await expect(review).toBeVisible({ timeout: 30000 });
  await expect(review.locator('li')).toHaveCount(2);
  await expect(review.getByLabel('Shelf name')).toHaveValue('Accessibility');
  await page.keyboard.press('Escape');
  await expect(page.locator('.conversation')).toContainText('declined', { timeout: 25000 });
  await expect(page.locator('nav b')).toHaveCount(0);
  await page.getByText('Clear conversation').click();

  await ask('Make a shelf about agentic websites');
  await expect(page.getByRole('button', { name: /Review shelf/ })).toBeVisible({ timeout: 30000 });
  await ask('Just the first 2');
  await expect(page.getByRole('button', { name: 'Review shelf (2)' })).toBeVisible({ timeout: 30000 });
  await expect(page.locator('.conversation strong').last()).toHaveText('Just the first 2');
  await ask('Save it now');
  await expect(review).toBeVisible({ timeout: 30000 });
  await expect(review.locator('li')).toHaveCount(2);
  await expect(review.getByLabel('Shelf name')).toHaveValue('Agentic websites');
  await expect(review.getByLabel('Shelf name')).toBeDisabled();
  await review.getByRole('button', { name: 'Create shelf' }).click();
  await expect(page.getByRole('button', { name: 'Edit shelf', exact: true })).toBeVisible({ timeout: 30000 });
  await expect(page.locator('h1')).toHaveText('Agentic websites');
  await page.reload();
  await expect(page.locator('nav b')).toHaveText(['Agentic websites']);
  expect(payloads.join(' ')).toContain('website_apply_shelf');
  expect(payloads.join(' ')).not.toMatch(/Web accessibility fundamentals|w3\.org|playwright\.dev|bookmarkIds/);
});

test('agent respects exclusions and reuses prior results instead of searching the word results', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.bookmarks li').first()).toBeVisible();
  await page.getByRole('button', {name: 'Expand sidebar'}).click();
  await page.locator('.rail').getByRole('button', {name:'Ask sample agent'}).click();
  const input = page.getByLabel('Ask the sample agent');
  await input.fill('Make a shelf about asynchronous tests excluding Playwright');
  await input.press('Enter');
  const review = page.getByRole('button', { name: /Review shelf/ });
  await expect(review).toBeVisible({ timeout: 65000 });
  await expect(page.locator('.bookmarks')).not.toContainText('Playwright');
  await expect(page.locator('.bookmarks')).toContainText('Jest');
  await input.fill('Find the links about browser storage');
  await input.press('Enter');
  await expect(page.locator('.conversation strong')).toHaveCount(2, { timeout: 25000 });
  const titles = await page.locator('.bookmarks .title').allTextContents();
  expect(titles.some(title => title.includes('IndexedDB'))).toBe(true);
  await input.fill('Make a shelf from these results');
  await input.press('Enter');
  await expect(review).toBeVisible({ timeout: 25000 });
  await expect(page.locator('.bookmarks .title')).toHaveText(titles);
});
