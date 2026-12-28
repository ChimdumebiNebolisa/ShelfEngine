// Run from the repository root with Node 24 and its existing Playwright dependency.
import { chromium, expect } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
const base=new URL('/',process.env.BASE_URL||'https://shelf-engine.vercel.app/').href;
const tasks=[
 {turns:['Make a shelf for building agentic websites in the browser','Only official docs'],must:'specification',deny:'Design inspiration',count:5},
 {turns:['Make a shortlist of the top 2 links about accessibility','Save it now'],must:'accessibility',count:2,action:'decline'},
 {turns:['Make a shelf about agentic websites','Just the first 2','Save it now'],must:'agentic',count:2,action:'approve'},
 {turns:['Make a shelf about asynchronous tests excluding Playwright'],must:'Jest',deny:'Playwright'},
];
function check(name,a){
 if(name==='reader')return Object.keys(a).length===1 && typeof a.request==='string' && a.request.trim().length>0;
 if(name==='website_search_library')return Object.keys(a).length===1 && typeof a.query==='string' && a.query.trim().length>0;
 if(!['website_propose_shelf','website_apply_shelf'].includes(name))return false;
 return Object.keys(a).length===3 && typeof a.name==='string' && !!a.name.trim() && typeof a.purpose==='string' &&
   Array.isArray(a.positions)&&a.positions.length>=1 && a.positions.length<=12 && a.positions.every((p,i)=>p===i+1);
}
// Every task runs in its own fresh public-sample profile.
const state=page=>page.evaluate(async()=>{
  const db=await new Promise((resolve,reject)=>{
    const r=indexedDB.open('ShelfEngine-sample');
    r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
  });
  try{
    const tx=db.transaction(['shelves','bookmarks','state']);
    const read=request=>new Promise((resolve,reject)=>{
      request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
    });
    const [shelves,books,library]=await Promise.all([
      read(tx.objectStore('shelves').getAll()),read(tx.objectStore('bookmarks').getAll()),read(tx.objectStore('state').get('library'))
    ]);
    return {revision:library.revision,undo:library.undo?.shelfId??null,ids:books.map(b=>b.id),
      shelves:shelves.map(s=>({id:s.id,order:s.bookmarkIds,titles:s.bookmarkIds.map(id=>books.find(b=>b.id===id)?.title)}))};
  }finally{db.close()}
});
const report={base,started:new Date().toISOString(),tasks:[]};
const browser=await chromium.launch();
report.browser=browser.version();
for(const task of tasks){
 const page=await browser.newPage();
 const run={...task,turnMs:[],requests:[],completed:false};report.tasks.push(run);
 const pending=[];
 page.on('response',res=>{
   if(res.url()!==base+'api/chat/completions')return;
   const row={status:res.status(),calls:[]};run.requests.push(row);
   pending.push((async()=>{
     const offered=res.request().postDataJSON().tools.map(t=>t.function.name);
     const line=(await res.text()).split('\n').find(l=>l.startsWith('data: {'));
     const block=JSON.parse(line.slice(6)).choices[0].delta;
     for(const call of block.tool_calls||[]){
       const {name,arguments:arg}=call.function;
       const a=JSON.parse(arg);
       row.calls.push({name,args:a,valid:call.type==='function'&&offered.includes(name)&&check(name,a)});
     }
   })().catch(e=>{row.error=e.message.slice(0,140)}));
 });
 try{
   await page.goto(base);
   await expect(page.locator('.bookmarks li')).toHaveCount(30);
   run.before=await state(page);
   expect(run.before.shelves).toEqual([]);
   await page.locator('.rail').getByRole('button',{name:'Ask sample agent',exact:true}).click();
   const field=page.getByLabel('Ask the sample agent',{exact:true});
   await expect(field).toHaveValue('');
   expect(run.requests).toHaveLength(0);
   const review=page.getByRole('button',{name:/Review shelf/});
   const dialog=page.getByRole('dialog');
   for(let i=0;i<task.turns.length;i++){
      const prompt=task.turns[i];
      await field.fill(prompt);
      const start=Date.now();
      await field.press('Enter');
      if(prompt==='Save it now')await expect(dialog).toBeVisible({timeout:75000});
      else{
        await expect(page.locator('.conversation strong')).toHaveCount(i+1,{timeout:75000});
        await expect(review).toBeEnabled({timeout:75000});
      }
      run.turnMs.push(Date.now()-start);
   }
   if(!task.action)await review.click();
   const rows=dialog.locator('ol.review li a.title');
   const links=await page.locator('.bookmarks a.title').allTextContents();
   const titles=await rows.allTextContents();
   run.preview=titles;
   expect(titles.length).toBeGreaterThan(0);
   if(task.count)expect(titles).toHaveLength(task.count);
   expect(titles.join(' ').toLowerCase()).toContain(task.must.toLowerCase());
   if(task.deny)expect(await page.locator('.bookmarks').innerText()).not.toContain(task.deny);
   const offered=links.slice(0,titles.length);
   run.exactPreview=JSON.stringify(offered)===JSON.stringify(titles);
   expect(run.exactPreview).toBe(true);
   run.review=await state(page);
   expect(run.review).toEqual(run.before);
   if(task.action==='decline'){
     await page.keyboard.press('Escape');
     await expect(page.locator('.conversation')).toContainText('declined',{timeout:30000});
     run.after=await state(page);
     expect(run.after).toEqual(run.before);
     run.noWrite=true;
   }else{
     await dialog.getByRole('button',{name:'Create shelf'}).click();
     await expect(page.getByText('Undo last change',{exact:true})).toBeVisible({timeout:30000});
     run.saved=await state(page);
     expect(run.saved.revision).toBe(run.before.revision+1);
     expect(run.saved.ids).toEqual(run.before.ids);
     expect(run.saved.shelves).toHaveLength(1);
     expect(run.saved.shelves[0].titles).toEqual(titles);
     expect(run.saved.undo).toBe(run.saved.shelves[0].id);
     await expect(page.locator('.bookmarks a.title')).toHaveText(titles);
     await page.reload();
     await expect(page.getByText('Undo last change',{exact:true})).toBeVisible();
     expect(await state(page)).toEqual(run.saved);
     await expect(page.locator('.bookmarks a.title')).toHaveText(titles);
     await page.getByText('Undo last change').click();await page.getByText('Undo change',{exact:true}).click();
     await expect.poll(()=>state(page)).toEqual({...run.before,revision:run.saved.revision+1});
     run.after=await state(page);
     await expect(page.getByText('Undo last change',{exact:true})).toHaveCount(0);
     run.reopenedAndUndone=true;
   }
   run.completed=true;
 }catch(e){run.error=e.message.replace(/\x1b\[[0-9;]*m/g,'').slice(0,350)}
 finally{await Promise.all(pending);await page.close()}
 console.log(run.turnMs,run.completed,run.error??'',run.requests.flatMap(r=>r.calls).map(c=>c.name));
}
await browser.close();
const requests=report.tasks.flatMap(x=>x.requests),calls=requests.flatMap(x=>x.calls);
report.summary={complete:report.tasks.filter(t=>t.completed).length,scenarios:tasks.length,
 ok:requests.filter(r=>!r.error&&r.status===200).length,totalRequests:requests.length,
 valid:calls.filter(x=>x.valid).length,totalCalls:calls.length};
report.finished=new Date().toISOString();
console.log(report.summary);
await writeFile(process.argv[2]||'agent-tools.json',JSON.stringify(report,null,2));
if(!calls.length||report.summary.complete!==tasks.length||report.summary.valid!==calls.length||report.summary.ok!==requests.length)process.exitCode=1;
