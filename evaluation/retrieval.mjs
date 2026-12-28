import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpus, platform, release } from 'node:os';
import { resolve } from 'node:path';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { clock, dev, held, records } from './fixtures.mjs';

const baseline = '2fb1656cd2a19819b543c0101d4913ced8f88d2e';
const [version, path = '.'] = process.argv.slice(2);
assert.ok(version === 'v2' || version === 'v3', 'Expected v2 or v3 and project directory');
const fixtureDigest = createHash('sha256').update((await readFile(new URL('./fixtures.mjs', import.meta.url), 'utf8')).replaceAll('\r\n','\n')).digest('hex');
assert.equal(fixtureDigest, 'f5a37d666a86694cac26f6e6f65c7241b0fccf0c179308e6aaa844c2dbbc077b');
const corpus = records();
const tasks = [...dev, ...held];
assert.equal(new Set(corpus.map(item => item.url)).size, corpus.length);
for (const [, , expected, , allowed] of tasks) {
  for (const id of expected) assert.ok(corpus[id - 1] && (!allowed || allowed.includes(id)));
}

const mean = values => values.reduce((a,b) => a+b,0) / values.length;
const round = n => Number(n.toFixed(4));
function summarize(rows) {
  const scores = {};
  for (const stratum of ['overall', 'exact', 'partial', 'semantic', 'hard']) {
    const group = rows.filter(row => stratum === 'overall' ? row.stratum !== 'none' : row.stratum === stratum);
    scores[stratum] = group.length ? {
      n: group.length,
      successAt5: round(mean(group.map(({rank}) => Number(rank > 0 && rank <= 5)))),
      mrrAt10: round(mean(group.map(({rank}) => rank > 0 && rank <= 10 ? 1/rank : 0))),
    } : null;
  }
  const empty = rows.filter(row => row.stratum === 'none');
  const hard = rows.filter(row => row.constrained);
  return { ...scores, noHitCorrect: empty.filter(row => !row.ids.length && !row.error).length,
    noHitCases: empty.length, violations: hard.flatMap(row => row.violations).length,
    constrainedResults: hard.flatMap(row => row.ids).length,
    errors: rows.filter(row => row.error).length };
}

function assess(raw) {
  const rows = raw.map((result, i) => {
    const [stratum,,expected,,allowed,excluded] = tasks[i];
    const violations = result.ids.filter(id => {
      const item = corpus[id - 1];
      assert.ok(item && item.id === id);
      const fields = [item.title,item.domain,item.url,item.folderPath].join(' ').toLowerCase().split(/\W+/);
      return (allowed && !allowed.includes(id)) || excluded?.some(term => fields.includes(term));
    });
    return { i, stratum, ...result, rank:result.ids.findIndex(id => expected.includes(id))+1,
      constrained: Boolean(allowed || excluded), violations };
  });
  return { dev:summarize(rows.slice(0,dev.length)), held:summarize(rows.slice(dev.length)), rows };
}

const root = resolve(path);
const server = await createServer({root, configFile:false, logLevel:'error',
  optimizeDeps:{ include:['@huggingface/transformers', 'dexie', 'minisearch'] },
  server:{host:'127.0.0.1',port:0,watch:null}});
let browser;
try {
  await server.listen();
  browser = await chromium.launch();
  const page = await browser.newPage();
  page.on('pageerror', err => console.error(err.message));
  page.on('requestfailed', req => console.error(new URL(req.url()).hostname,req.failure()));
  page.on('console', msg => {
    if (msg.type() === 'error') console.error(msg.text().split('?')[0].slice(0,150));
  });
  await page.clock.setFixedTime(clock);
  await page.goto(server.resolvedUrls.local[0] + 'sample-bookmarks.html');
  await page.evaluate(async data => {
    const { db } = await import('/src/db/index.ts');
    const { search } = await import('/src/search/searchService.ts');
    const { invalidateMiniIndex } = await import('/src/search/miniIndex.ts');
    const { buildIndex } = await import('/src/embeddings/embeddingService.ts');
    await db.bookmarks.bulkAdd(data);
    Object.assign(window,{db, search, invalidateMiniIndex, buildIndex});
  },corpus);
  const run = async (set,lexicalOnly) => page.evaluate(async ({set,lexicalOnly}) => {
    const results = [];
    for (const [,query,,filters] of set) {
      const start = performance.now();
      let error, ids = [];
      try {
        const hits = await window.search(query,filters,{lexicalOnly,onFallback: message=>{error=message}});
        ids = hits.slice(0,10).map(row => row.bookmark.id);
      } catch (e) { error = e.message; }
      results.push({ ids, error, ms: +(performance.now()-start).toFixed(1) });
    }
    return results;
  },{set,lexicalOnly});
  const index = async () => page.evaluate(async () => {
    const start = performance.now();
    const outcome = await Promise.race([window.buildIndex(), new Promise(resolve => setTimeout(
      () => resolve({error:'Index timeout after 180s'}),180_000))]);
    return { ...outcome, ms:+(performance.now()-start).toFixed(1) };
  });

  const report = {version, baseline, fixtureDigest, computer:[platform(),release(),cpus()[0].model],
    browser:browser.version(), corpusSize:corpus.length, lexical:assess(await run(tasks,true))};
  console.log('Lexical', report.lexical.held);
  report.coldIndex = await index();
  console.log('Cold index', report.coldIndex);
  if (!report.coldIndex.error) {
    report.hybrid = assess(await run(tasks,false));
    console.log('Hybrid', report.hybrid.held);
  }

  await page.evaluate(async data => {
    await window.db.embeddings.clear();
    await window.db.bookmarks.bulkAdd(data);
    window.invalidateMiniIndex();
  },records(1000).slice(corpus.length));
  const times = async lexical => {
    await run(dev,lexical);
    const samples = (await run(Array(5).fill(dev).flat(),lexical)).map(r => {
      assert.ok(!r.error, r.error);
      return r.ms;
    }).sort((a,b) => a-b);
    return {p50:samples[19], p95:samples[37], samples};
  };
  report.scale = { n:1000, lexical:await times(true) };
  if (!report.coldIndex.error) {

    report.scale.warmModelIndex = await index();
    if (!report.scale.warmModelIndex.error) report.scale.hybrid = await times(false);
  }
  console.log('Scale',report.scale);
  await mkdir('evidence/retrieval',{recursive:true});
  await writeFile('evidence/retrieval/'+version+'.json',JSON.stringify(report,null,2)+'\n');
  if (report.coldIndex.error || (version === 'v3' && [report.lexical, report.hybrid].some(r =>
    r.held.violations || r.dev.violations || r.held.errors || r.dev.errors))) process.exitCode = 1;
} finally {
  await browser?.close();
  await server.close();
}
