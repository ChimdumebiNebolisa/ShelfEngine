import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const root = process.env.EVIDENCE_DIR;
async function capture(page: Page, name: string) {
  if (root) await page.screenshot({ path: root + '/' + name + '.png' });
}

test('agent retrieves, refines and drafts without saving until reviewed, then reload, export and undo', async ({ page }) => {
  const actions: string[] = [];
  page.on('response', async response => {
    if (response.url().endsWith('/api/chat/completions')) {
      const value = await response.text();
      if (response.status() !== 200) console.log('Inference', response.status(), value.slice(0, 100));
      for (const match of value.matchAll(/"name":"(website_\w+|reader)"/g)) actions.push(match[1]);
    }
  });
  await page.goto('/');
  await page.getByRole('button', {name: 'Expand sidebar'}).click();
  await page.locator('.rail').getByRole('button', {name:'Ask sample agent'}).click();
  const ask = page.getByRole('textbox', { name: 'Ask the sample agent' });
  await expect(page.locator('.bookmarks li')).toHaveCount(30);
  await capture(page, '01-workspace');
  await page.getByRole('button', { name: 'Browser agents', exact: true }).click();
  await ask.press('Enter');
  const review = page.getByRole('button', { name: /Review shelf/ });
  await expect(review).toBeVisible({ timeout: 65000 });
  await expect(page.locator('nav b')).toHaveCount(0);
  await ask.fill('Only official docs');
  await ask.press('Enter');
  await expect(page.locator('.conversation strong')).toHaveCount(2, { timeout: 30000 });
  await expect(page.locator('.bookmarks li').first()).toContainText('Official docs');
  await expect(page.locator('.bookmarks')).not.toContainText('Design inspiration');
  await expect(review).toBeVisible();
  await capture(page, '02-refinement');
  expect(actions).toEqual(expect.arrayContaining(['reader', 'website_search_library', 'website_propose_shelf']));
  await review.click();
  await page.getByLabel('Shelf name').fill('Building a browser agent');
  await page.getByLabel('Purpose').fill('Start with the specification, then test the integration.');
  await capture(page, '03-review');
  await page.getByRole('button', { name: 'Create shelf' }).click();
  await expect(page.getByRole('button', { name: 'Edit shelf', exact: true })).toBeVisible({ timeout: 30000 });
  await expect(page.locator('h1')).toHaveText('Building a browser agent');
  await page.reload();
  await page.getByRole('button', { name: /Building a browser agent/ }).click();
  await capture(page, '04-shelf');
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await expect(page.locator('pre')).toContainText('"provenance": "agent"');
  await page.keyboard.press('Escape');
  await page.getByText('Undo last change').click();
  await page.getByText('Undo change', { exact: true }).click();
  await expect(page.locator('nav b')).toHaveCount(0);
});

test('scoped peer call denied first, then real public directory discovery and user-selected save', async ({ page }) => {
  test.skip(!process.env.LIVE_PEER, 'Requires public Agent Atlas');
  const calls: string[] = [];
  page.on('request', request => {
    if (request.url().includes('agent-atlas-phi.vercel.app')) calls.push(request.url() + ' ' + (request.postData() || ''));
  });
  await page.goto('/');
  await page.getByRole('button', {name: 'Expand sidebar'}).click();
  await page.getByText('Find public agents').click();
  await page.getByRole('button', {name: 'Review lookup'}).click();
  await capture(page, '05-consent');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  expect(calls).toHaveLength(0);
  await page.locator('.rail').getByRole('button', {name:'Ask sample agent'}).click();
  const input = page.getByLabel('Ask the sample agent');
  await input.fill('Make a shelf for building agentic websites in the browser');
  await input.press('Enter');
  await page.getByText('Add a public agent').click({ timeout: 65000 });
  await page.getByRole('button', {name: 'Review lookup'}).click();
  const approval = page.getByRole('dialog');
  await expect(approval.locator('dd small')).toHaveText('https://agent-atlas-phi.vercel.app/api/mcp');
  await expect(approval.locator('dd').nth(2)).toHaveText('search_directory');
  await expect(approval.locator('pre')).toHaveText('{"query":"conformance"}');
  await page.getByText('Allow once').click();
  await expect(page.locator('.peer [role=status]')).toHaveText(/Reported by|unavailable/, { timeout: 55000 });
  console.log(calls);
  await expect(page.locator('.peer [role=status]')).toContainText('Reported by');
  const searches = calls.filter(c => c.includes('tools/call'));
  expect(searches).toHaveLength(1);
  expect(searches[0]).toContain('"arguments":{"query":"conformance"}');
  await capture(page, '06-directory');
  await page.locator('.listing input').first().check();
  await page.getByText('Review selected public link').click();
  await page.getByRole('button', { name: 'Save link & review shelf' }).first().click();
  await expect(page.getByRole('dialog')).toContainText('Agent Atlas');
  await expect(page.getByRole('dialog')).toContainText('Agentic web');
  await capture(page, '08-combined');
  await expect(page.locator('nav b')).toHaveCount(0);
  await page.getByRole('button', { name: 'Create shelf' }).click();
  await expect(page.locator('nav b')).toContainText('Agentic');
  await expect(page.locator('.bookmarks')).toContainText('Agent Atlas');
  await capture(page, '09-combined-shelf');
});

test('model outage and cancelled peer do not stop local search', async ({ page }) => {
  await page.route('**/api/chat/completions', route => route.abort());
  await page.route('https://agent-atlas-phi.vercel.app/**', route => route.abort());
  await page.goto('/');
  await page.getByText('Find public agents').click();
  await page.getByRole('button', {name: 'Review lookup'}).click();
  await page.getByText('Allow once').click();
  await expect(page.locator('.peer [role=status]')).toContainText('unavailable');
  await page.keyboard.press('Escape');
  await page.locator('.rail').getByRole('button', {name:'Ask sample agent'}).click();
  const ask = page.getByLabel('Ask the sample agent');
  await ask.fill('accessibility');
  await ask.press('Enter');
  await expect(page.getByText(/Sample agent unavailable/)).toBeVisible();
  await expect(page.locator('.bookmarks')).toContainText('Accessibility');
  await page.locator('.mode>button').click();
  await page.getByRole('button', { name: 'Local search', exact: true }).last().click();
  await page.getByLabel('Search your library').fill('testing');
  await page.getByText('Filters', { exact: true }).click();
  await page.getByLabel('Folder', { exact: true }).selectOption({ label: 'Testing' });
  await expect(page.locator('.bookmarks li').first()).toContainText('Testing');
  await expect(page.locator('.bookmarks')).not.toContainText('Accessibility');
});

test('responsive, keyboard and automatic accessibility checks', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.bookmarks li').first()).toBeVisible();
  for (const width of [1280, 768, 640, 390, 360]) {
    await page.setViewportSize({ width, height: 824 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if (width === 390) await capture(page, '07-mobile');
  }
  const issues = (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations;
  expect(issues.map(issue => [issue.id, issue.nodes[0].failureSummary])).toEqual([]);
  const menu = page.getByLabel('Open navigation');
  await menu.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toBeFocused();
});

test('runtime approval binds the visible sample draft and declining writes nothing', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', {name: 'Expand sidebar'}).click();
  await page.locator('.rail').getByRole('button', {name:'Ask sample agent'}).click();
  const ask = page.getByLabel('Ask the sample agent');
  await expect(page.locator('.bookmarks li').first()).toBeVisible();
  for (const permission of ['Cancel', 'Create shelf']) {
    await ask.fill('Make a shelf for web accessibility and save it now');
    await ask.press('Enter');
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible({ timeout: 60000 });
    await expect(dialog).toContainText('Save to the sample library');
    await expect(dialog.getByLabel('Shelf name')).toBeDisabled();
    await expect(page.locator('nav b')).toHaveCount(0);
    await dialog.getByRole('button', { name: permission }).click();
    if (permission === 'Cancel') {
      await expect(page.locator('.conversation')).toContainText('declined', { timeout: 25000 });
      await expect(page.locator('nav b')).toHaveCount(0);
      await page.getByText('Clear conversation').click();
    }
  }
  await expect(page.locator('nav b')).toHaveCount(1);
  await expect(page.getByText('Edit shelf')).toBeVisible();
  await expect(page.locator('.bookmarks')).toContainText(/accessibility/i);
});
test('live Atlas provides references for two more public scopes, each with separate consent', async ({ page }) => {
  test.skip(!process.env.LIVE_PEER, 'Requires public Agent Atlas');
  test.setTimeout(150000);
  const calls: string[] = [];
  page.on('request', req => {
    if (req.url() === 'https://agent-atlas-phi.vercel.app/api/mcp' && req.postDataJSON().method === 'tools/call')
      calls.push(req.postDataJSON().params.arguments.query);
  });
  await page.goto('/');
  for (const topic of ['research', 'travel']) {
    await page.getByText('Find public agents').click();
    await page.getByLabel('Public topic').selectOption(topic);
    await page.getByRole('button', {name: 'Review lookup'}).click();
    await expect(page.locator('.peer pre')).toContainText(JSON.stringify({query:topic}));
    expect(calls).not.toContain(topic);
    await page.getByText('Allow once').click();
    await expect(page.locator('.peer [role=status]')).toContainText(/Reported by|unavailable/,{timeout:50000});
    await expect(page.locator('.peer [role=status]')).toContainText('Reported by');
    const names = await page.locator('.peer section .title').allTextContents();
    expect(names.length).toBeGreaterThan(0);
    console.log('Public directory',topic,names);
    await page.keyboard.press('Escape');
  }
  expect(calls).toEqual(['research','travel']);
  await expect(page.locator('.bookmarks li')).toHaveCount(30);
});
