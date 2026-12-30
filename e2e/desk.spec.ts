import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const button = (p:Page, name:string) => p.getByRole('button',{name,exact:true});
const tab = (p:Page, name:string) => p.getByRole('tab',{name,exact:true});
async function search(p:Page,q:string) {
  await button(p,'New tab').click();
  await button(p,'New search').click();
  await p.getByLabel('Search your library').fill(q);
  await button(p,'Search').click();
  await expect(p.locator('.bookmarks .reason').first()).toBeVisible();
}
test('two local searches retain separate results, selection, scroll, mode and evidence across reload and close',async({page})=>{
  await page.goto('/');
  await page.locator('.bookmarks a').first().waitFor();
  await page.locator('main').evaluate(el=>{el.scrollTop=510;});
  await search(page,'agentic');
  const titles=await page.locator('.bookmarks a').allTextContents();
  await page.locator('.bookmarks input').first().check();
  await search(page,'accessibility');
  await expect(page.locator('.bookmarks input:checked')).toHaveCount(0);
  await tab(page,'agentic').click();
  await expect(page.locator('.bookmarks a')).toHaveText(titles);
  await expect(page.locator('.bookmarks input:checked')).toHaveCount(1);
  await page.reload();
  await expect(tab(page,'agentic')).toHaveAttribute('aria-selected','true');
  await expect(page.getByLabel('Search your library')).toHaveValue('agentic');
  await expect(page.locator('.bookmarks .reason').first()).toBeVisible();
  await expect(page.locator('.bookmarks input:checked')).toHaveCount(1);
  await tab(page,'agentic').press('ArrowRight');
  await expect(tab(page,'accessibility')).toBeFocused();
  await tab(page,'accessibility').press('Delete');
  await expect(tab(page,'accessibility')).toHaveCount(0);
  await button(page,'New tab').click();
  await button(page,'Reopen closed tab').click();
  await expect(page.getByLabel('Search your library')).toHaveValue('accessibility');
  await tab(page,'All bookmarks').click();
  await expect.poll(()=>page.locator('main').evaluate(el=>el.scrollTop)).toBeGreaterThan(400);
  await expect(page.getByLabel('Search your library')).toBeVisible();
});

test('review is a persistent draft, discarding requires confirmation and reopening never approves',async({page})=>{
  await page.goto('/');
  await page.getByRole('button', {name: 'Expand sidebar'}).click();
  await search(page,'accessibility');
  await button(page,'Plan a reading list').click();
  await page.getByLabel('Reading goal').fill('Accessibility lab');
  await button(page,'Review reading list').click();
  await page.getByLabel('Shelf name').fill('Keyboard workshop');
  await page.getByLabel('Purpose').fill('Prepare the lab');
  await page.getByRole('button',{name:/Move down/}).first().click();
  const titles=await page.locator('.review a').allTextContents();
  await page.reload();
  await expect(page.locator('.review a')).toHaveText(titles);
  await expect(page.getByLabel('Shelf name')).toHaveValue('Keyboard workshop');
  await expect(page.getByRole('dialog')).toHaveAccessibleName('Review reading list');
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').getByRole('button',{name:'Keep editing'}).click();
  await expect(page.locator('.review a')).toHaveText(titles);
  await button(page,'Back to plan').click();
  await expect(page.locator('.reading a')).toHaveText(titles);
  await page.reload();
  await expect(page.locator('.reading a')).toHaveText(titles);
  await button(page,'Review reading list').click();
  await expect(page.getByLabel('Shelf name')).toHaveValue('Keyboard workshop');
  await expect(page.getByLabel('Purpose')).toHaveValue('Prepare the lab');
  await button(page,'Cancel').click();
  await button(page,'Discard draft').click();
  await expect(page.locator('.shelves b')).toHaveCount(0);
  await expect(page.locator('.review')).toHaveCount(0);
});

test('switching during sample inference and peer discovery never replays a grant or prompt',async({page})=>{
  let peers=0, attempts=0;
  let release!:()=>void;
  const gate=new Promise<void>(res=>{release=res;});
  await page.route('**/api/chat/completions',async route=>{attempts++; await gate; await route.abort();});
  await page.route('https://agent-atlas-phi.vercel.app/**',async route=>{peers++;await gate;await route.abort();});
  await page.goto('/');
  await page.getByRole('button', {name: 'Expand sidebar'}).click();
  await page.locator('.rail').getByRole('button', {name:'Ask sample agent'}).click();
  await button(page,'Browser agents').click();
  await button(page,'Ask agent').click();
  await expect.poll(()=>attempts).toBe(1);
  await tab(page,'All bookmarks').click();
  await button(page,'Find public agents').click();
  expect(peers).toBe(0);
  await page.getByRole('button', {name: 'Review lookup'}).click();
  await button(page,'Allow once & search').click();
  await expect.poll(()=>peers).toBe(1);
  await tab(page,'All bookmarks').click();
  release();
  await expect(page.locator('.bookmarks li')).toHaveCount(30);
  await page.reload();
  await tab(page,'Public agents').click();
  await expect(button(page,'Review lookup')).toBeEnabled();
  await expect(button(page,'Allow once & search')).toHaveCount(0);
  await expect(page.locator('nav b')).toHaveCount(0);
  expect(peers).toBe(1);
  expect(attempts).toBe(1);
  expect(await page.evaluate(()=>localStorage.getItem('shelfengine:tabs:v1:sample'))).not.toContain('Make a shelf');
});

test('malformed or cross-namespace sessions cannot add public controls to the private collection',async({page})=>{
  await page.goto('/?library=private');
  await expect(page.locator('h1')).toBeVisible();
  for (const bad of ['{', JSON.stringify({v:1,scope:'sample',at:Date.now(),tabs:[{kind:'peer',id:'bad'}]})]) {
    await page.addInitScript(value=>localStorage.setItem('shelfengine:tabs:v1:private',value),bad);
    await page.reload();
    await expect(page.getByRole('tab')).toHaveCount(1);
    await expect(button(page,'Ask agent')).toHaveCount(0);
    await expect(button(page,'Find public agents')).toHaveCount(0);
    await expect(page.getByLabel('Search your library')).toBeVisible();
  }
});

test('active reading sources match visible sort and follow a phone review back to its sheet',async({page})=>{
  await page.goto('/');
  await expect(button(page,'Local search')).toBeVisible();

  await page.getByLabel('Sort results').selectOption('title');
  await button(page,'Plan a reading list').click();
  await page.getByRole('button', {name: 'Plan first 12 links'}).click();
  const sorted=await page.locator('.bookmarks a').allTextContents();
  expect((await page.locator('.reading a').allTextContents()).sort()).toEqual(sorted.slice(0,12).sort());
  await page.getByLabel('Sort results').selectOption('original');
  expect((await page.locator('.reading a').allTextContents()).sort()).toEqual(sorted.slice(0,12).sort());
  const issues=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa']).analyze();
  expect(issues.violations.map(v=>v.id)).toEqual([]);
  await page.setViewportSize({width:390,height:840});
  await page.getByLabel('Reading goal').fill('Test the first twelve');
  await button(page,'Review reading list').click();
  await button(page,'Back to plan').click();
  await expect(page.getByRole('dialog').getByLabel('Reading goal')).toHaveValue('Test the first twelve');
  await expect(page.locator('.reading li')).toHaveCount(12);
});

test('the new tab menu, overflow and drawer fit at all target widths',async({page})=>{
  await page.goto('/');
  for (let n=0;n<6;n++) {
    await button(page,'New tab').click();
    await button(page,'New search').click();
  }
  for (const width of [320,360,390,768,834,1024,1280,1440,1920]) {
    await page.setViewportSize({width,height:800});
    await button(page,'New tab').click();
    const box=await page.locator('.popover').boundingBox();
    expect(box && box.x>=0 && box.x+box.width<=width).toBeTruthy();
    await page.keyboard.press('Escape');
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if (width<610) {
      await page.locator('.tabPicker').click();
      await expect(page.getByRole('dialog').getByRole('button',{name:/Close tab/})).toHaveCount(7);
      await page.keyboard.press('Escape');
    }
  }
});

test('keyboard selection keeps focus and a narrow window never covers the active review', async ({page}) => {
  await page.goto('/');
  await search(page, 'accessibility');
  const first = page.getByRole('checkbox').first();
  await first.press('Space');
  await expect(first).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('checkbox').nth(1)).toBeFocused();
  await page.keyboard.press('Space');
  await button(page, 'Add to shelf').click();
  await page.getByLabel('Shelf name').fill('Test workshop');
  for (const width of [1100, 1101, 390]) {
    await page.setViewportSize({width, height: 844});
    await expect(page.locator('dialog[open]')).toHaveCount(1);
    await expect(page.getByLabel('Shelf name')).toHaveValue('Test workshop');
  }
  await button(page, 'Create shelf').click();
  await expect(page.locator('h1')).toHaveText('Test workshop');
  await expect(page.locator('.bookmarks a')).toHaveCount(2);
});

test('a competing shelf save leaves the review recoverable and requires a fresh approval', async ({page}) => {
  const other = await page.context().newPage();
  await other.goto('/');
  await other.waitForFunction(() => !!localStorage.getItem('shelfengine:tabs:v1:sample'));
  await page.goto('/');
  await page.bringToFront();
  await page.getByRole('button', {name: 'Expand sidebar'}).click();
  await button(page, 'Plan a reading list').click();
  await page.getByRole('button', {name: 'Plan first 12 links'}).click();
  await button(page, 'Review reading list').click();
  await page.getByLabel('Shelf name').fill('Unfinished draft');
  await page.getByLabel('Purpose').fill('Workshop notes');
  const links = await page.locator('.review a').allTextContents();
  await page.waitForFunction(() => localStorage.getItem('shelfengine:tabs:v1:sample')?.includes('Workshop notes'));

  await other.getByRole('checkbox').first().check();
  await button(other, 'Add to shelf').click();
  await other.getByLabel('Shelf name').fill('Other shelf');
  await button(other, 'Create shelf').click();
  await expect(other.locator('h1')).toHaveText('Other shelf');
  await other.close();
  await page.bringToFront();
  await page.reload();
  await expect(page.getByRole('alert')).toBeInViewport();
  await page.reload();
  await expect(page.getByLabel('Shelf name')).toHaveValue('Unfinished draft');
  await expect(page.getByLabel('Purpose')).toHaveValue('Workshop notes');
  await expect(page.locator('.review a')).toHaveText(links);
  await expect(button(page, 'Create shelf')).toHaveCount(0);
  await button(page, 'Review current links').click();
  await expect(page.locator('.shelves b')).toHaveCount(1);
  await button(page, 'Create shelf').click();
  await expect(page.locator('h1')).toHaveText('Unfinished draft');
  await expect(page.locator('.bookmarks a')).toHaveText(links);
});

test('opens an initialized sample when the seed file is unavailable', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.bookmarks a').first()).toBeVisible();
  const titles = await page.locator('.bookmarks a').allTextContents();
  await page.route('**/sample-bookmarks.html', route => route.abort());
  await page.reload();
  await expect(page.locator('.bookmarks a')).toHaveText(titles);
});

test('opening an import URL with twelve tabs preserves the existing session', async ({ page }) => {
  await page.goto('/?library=private');
  await expect(page.getByRole('tab')).toHaveCount(1);
  for (let i = 1; i < 12; i++) {
    await button(page, 'New tab').click();
    await button(page, 'New search').click();
  }
  const tabs = page.getByRole('tab');
  await expect(tabs).toHaveCount(12);
  const ids = await tabs.evaluateAll(nodes => nodes.map(node => node.id));
  await page.goto('/import?library=private');
  await expect(tabs).toHaveCount(12);
  await expect(page.getByText(/Close a tab before opening another/)).toBeVisible();
  await page.reload();
  await expect(tabs).toHaveCount(12);
  expect(await tabs.evaluateAll(nodes => nodes.map(node => node.id))).toEqual(ids);
});
