import { expect, test, type Page } from '@playwright/test';

const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true });
const field = (p: Page) => p.getByLabel('Ask the sample agent');

async function ask(page: Page, question: string) {
  await field(page).fill(question);
  await field(page).press('Enter');
  await expect(page.locator('.conversation strong').last()).toHaveText(question, { timeout: 65000 });
  return page.locator('.bookmarks a.title').evaluateAll(links => links.map(a => (a as HTMLAnchorElement).href));
}

test('a live draft follows only its own tab and scope, even when session writes fail', async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => { throw new DOMException('Full','QuotaExceededError'); };
  });
  await page.goto('/');
  const input = page.getByLabel('Search your library');
  await input.fill('local sample unsent');
  const owner = await page.getByRole('tab', {selected:true}).getAttribute('id');
  await button(page,'Switch to My library').click();
  await expect(input).toHaveValue('');
  await input.fill('synthetic private draft');
  await button(page,'Switch to Sample library').click();
  await expect(page.getByRole('tab',{selected:true})).toHaveId(owner!);
  await expect(input).toHaveValue('local sample unsent');
  await button(page,'Switch to My library').click();
  await expect(input).toHaveValue('synthetic private draft');
  await page.reload();
  await expect(input).toHaveValue('');
});

test('interrupted and stopped questions are editable and never replayed', async ({ page }) => {
  let count = 0;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/chat/completions', async route => { count++; await gate; await route.abort(); });
  await page.goto('/');
  await button(page,'Ask sample agent').click();
  const input = field(page);
  await input.fill('Find accessibility links');
  await input.press('Enter');
  await expect.poll(() => count).toBe(1);
  await button(page,'Stop').press('Space');
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('Find accessibility links');
  await expect(page.locator('main [role=status]')).toContainText('stopped');
  await page.keyboard.press('Tab');
  await expect(button(page,'Clear input')).toBeFocused();
  await input.fill('Find testing links');
  await input.press('Enter');
  await expect.poll(() => count).toBe(2);
  await page.getByRole('tab',{name:'All bookmarks'}).click();
  release();
  await page.getByRole('tab').last().click();
  await expect(input).toHaveValue('Find testing links');
  await expect(page.locator('.activity li').last()).toContainText('interrupted');
  await expect(page.locator('main [role=status]')).toContainText('interrupted');
  await expect(page.locator('.conversation')).toHaveCount(0);
  expect(count).toBe(2);
});

test('explicit refinements use prior IDs, actual host and count without proposing a shelf', async ({ page }) => {
  await page.goto('/');
  await button(page,'Ask sample agent').click();
  const original = await ask(page,'Find accessibility links');
  expect(original).toHaveLength(5);
  const w3c = original.filter(href => new URL(href).hostname === 'www.w3.org');
  expect(w3c).toHaveLength(4);
  expect(await ask(page,'Only the W3C ones')).toEqual(w3c);
  expect(await ask(page,'Keep only the keyboard navigation link from W3C.')).toEqual(w3c.filter(url => url.endsWith('/keyboard.html')));
  expect(await ask(page,'Only links from www.w3.org.example.com')).toEqual([]);
  await expect(page.locator('main [role=status]')).toContainText('No matching links');
  await expect(page.getByRole('button',{name:/Review shelf/})).toHaveCount(0);
  await expect(page.locator('.bookmarks li')).toHaveCount(0);
});
