// Browser-only evaluation on a dedicated, non-personal profile. Do not point it at a real library.
import { chromium, expect } from '@playwright/test';
import { resolve } from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { monitor } from './memory.mjs';

const [origin, directory, mode = 'baseline'] = process.argv.slice(2);
if (!['https://shelf-engine.vercel.app', 'http://localhost:5173', 'http://localhost:4173'].includes(origin) ||
    !directory || !['baseline','nano'].includes(mode)) throw Error('Supply an allowed origin, evidence directory and baseline or nano.');
const out = resolve(directory);
await mkdir(out,{recursive:true});
const stable = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const profile = resolve(process.env.SHELF_TEST_PROFILE || out + '/nano-profile');
if (mode === 'nano' && !profile.endsWith('nano-profile')) throw Error('Use a dedicated test directory named nano-profile.');
// Freeze the intended prerequisite order before inference. Indices in each array are the reference order.
// Folder and query fix the set of three sources. Each task also includes unrelated distractors in other folders.
const tasks = [
  ['Bread', 'sourdough', 'Make sourdough from scratch, from starter to oven',
    ['Sourdough starter and wild yeast','Mix and shape sourdough dough','Baking a sourdough loaf']],
  ['Keyboard', 'accessibility', 'Learn keyboard accessibility, implement it, then check the result',
    ['Accessibility basics','Build an accessibility toolbar','Testing keyboard accessibility']],
  ['Research', 'study', 'Plan a study, collect responses, then analyze them',
    ['Choosing a study question','Recruiting study participants','Study results and data analysis']],
  ['Garden', 'tomato', 'Grow tomatoes from seed and harvest them',
    ['Germinating tomato seeds','Transplanting tomato seedlings','Tomato harvest and storage']],
];
const marker = 'bramble67531';
const input = '<dl>' + tasks.map(([folder,,,titles]) => '<dt><h3>' + folder + '</h3><dl>' +
  [2,0,1].map(i => '<dt><a href="https://private.example/' + marker + '/' + folder + '/' + i + '">' +
    titles[i] + '</a></dt>').join('') + '</dl></dt>').join('') + '</dl>';
const report = { origin, mode, started:new Date().toISOString(), tasks:[], outboundMarker:0, appInferenceCalls:0, requestBodies:0 };
const save = () => writeFile(resolve(out,'reading-'+mode+'.json'),JSON.stringify(report,null,2));
const context = mode === 'nano' ? await chromium.launchPersistentContext(profile, {
  executablePath:stable, headless:false, ignoreDefaultArgs:true,
  args:['--user-data-dir='+profile,'--remote-debugging-pipe','--no-first-run','--no-default-browser-check','about:blank'],
  viewport:{width:1320,height:900}
}) : await chromium.launchPersistentContext('', {viewport:{width:1320,height:900}});
const page = context.pages()[0];
const browser = context.browser();
report.browser = browser.version();
const btn = name => page.getByRole('button',{name,exact:true});
const memory = await monitor(browser,page);
const hosts = new Set();
const metrics = (order, titles) => {
  const valid = order.length===titles.length && new Set(order).size===titles.length && order.every(title=>titles.includes(title));
  if(!valid) return { order,valid };
  const p=titles.map(t=>order.indexOf(t));
  return { order,valid,first:p[0]===0,pairs:[p[0]<p[1],p[1]<p[2],p[0]<p[2]].filter(Boolean).length,complete:p.join()==='0,1,2' };
};
context.on('request', req=>{
  if(!req.url().startsWith('http'))return;
  const u=new URL(req.url());
  if(u.origin!==origin) hosts.add(u.hostname);
  if(u.origin===origin && u.pathname.startsWith('/api/')) report.appInferenceCalls++;
  if(req.postData())report.requestBodies++;
  if([req.url(),JSON.stringify(req.headers()),req.postData()||''].join('').includes(marker))report.outboundMarker++;
});
page.setDefaultTimeout(25000);
try {
  await page.goto(origin+'/?library=private');
  await expect(page.getByLabel('Search your library')).toBeVisible();
  await expect(page.getByRole('button',{name:/All bookmarks (0|12)$/})).toBeVisible();
  if(await page.locator('.bookmarks li').count()===0){
    await btn('Import & backup').click();
    await page.getByLabel('Choose bookmarks file').setInputFiles({name:'synthetic.html',mimeType:'text/html',buffer:Buffer.from(input)});
    await page.getByRole('button',{name:/^(Import \d+ links?|Done)$/}).click();
  }
  await expect(page.locator('.bookmarks li')).toHaveCount(12);
  if (!(await page.locator('.bookmarks a').evaluateAll(nodes=>nodes.every(a=>a.hostname==='private.example' && a.href.includes('bramble67531')))))
    throw Error('Use an empty profile, or the dedicated test fixture only.');
  await page.getByRole('button',{name:/Text search ready|of .* indexed/}).click();
  const start=Date.now();
  await memory.phase('Index',async()=>{
    await btn('Build local index').click();
    await expect(page.locator('dialog [role=status]')).toContainText('Index ready.',{timeout:160000});
  });
  report.indexMs=Date.now()-start;
  await page.keyboard.press('Escape');
  for (const [folder,query,goal,titles] of tasks) {
    const item={folder,query,goal,titles};
    report.tasks.push(item);
    await memory.phase(folder+' MiniLM',async()=>{
      const field=page.getByLabel('Search your library');
      await field.fill('folder:'+folder+' '+query);
      const now=Date.now();
      await field.press('Enter');
      await expect(page.locator('.bookmarks li')).toHaveCount(3);
      await expect(btn('Search')).toBeVisible();
      item.retrievalMs=Date.now()-now;
      item.mini=metrics(await page.locator('.bookmarks a').allTextContents(),titles);
    });
    await btn('Plan a reading list').click();
    await page.getByLabel('Reading goal').fill(goal);
    const anchors=page.locator('.reading a');
    item.deterministic=metrics(await anchors.allTextContents(),titles);
    await expect(page.getByText('Checking this browser…')).toHaveCount(0);
    item.available=await page.locator('.nano').innerText();
    if(mode==='nano') {
      const button=page.locator('.nano button');
      if(await button.count()){
        await memory.phase(folder+' Nano',async()=>{
          const before=Date.now();
          await button.click();
          await expect(page.locator('.planner [role=status]')).toHaveText(/suggested this order|No usable answer|timed out/,{timeout:2550000});
          item.nanoMs=Date.now()-before;
          item.status=await page.locator('.planner [role=status]').innerText();
          if(item.status.includes('suggested this order')){
            item.nano=metrics(await anchors.allTextContents(),titles);
            item.stages=await page.locator('.reading .stage').allTextContents();
          }
        });
      } else item.status='Unavailable';
    }
    await page.screenshot({path:resolve(out,mode+'-'+folder+'.png')});
    await expect(page.locator('nav b')).toHaveCount(0);
    await btn('Review reading list').click();
    await expect(page.locator('.review li strong')).toHaveText((item.nano||item.deterministic).order);
    await btn('Create shelf').click();
    await expect(page.getByRole('heading',{name:goal})).toBeVisible();
    await expect(page.locator('.bookmarks a')).toHaveText((item.nano||item.deterministic).order);
    await btn('Undo last change').click();
    await btn('Undo change').click();
    await expect(page.locator('nav b')).toHaveCount(0);
    item.approvedAndUndone=true;
    console.log(folder,item.status||mode,item.nanoMs,item.retrievalMs);
    await save();
  }
  report.finished=new Date().toISOString();
  if(report.outboundMarker||report.appInferenceCalls||report.requestBodies) throw Error('Unexpected outbound traffic.');
} finally {
  report.hosts=[...hosts]; report.memory=memory.samples; memory.close();
  await save(); await context.close();
}
