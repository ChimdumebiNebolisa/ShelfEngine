import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

// Only browser PIDs reported by the isolated Chromium instance are queried.
// Working set includes shared pages, PrivateMemorySize64 is private commit, not RSS.
export async function monitor(browser, page) {
  const browserSession = await browser.newBrowserCDPSession();
  const target = await page.context().newCDPSession(page);
  const probe = spawn('pwsh', ['-NoLogo','-NoProfile','-NonInteractive','-Command', String.raw`
    while (($row = [Console]::ReadLine()) -ne $null) {
      $privateBytes = 0L
      $working = 0L
      $count = 0
      foreach ($n in $row.Split(',')) {
        try {
          $p = [Diagnostics.Process]::GetProcessById([int]$n)
          $privateBytes += $p.PrivateMemorySize64
          $working += $p.WorkingSet64
          $count++
          $p.Dispose()
        } catch {}
      }
      [Console]::WriteLine("$count,$privateBytes,$working")
    }`],{ windowsHide:true, stdio:['pipe','pipe','inherit'] });
  const reader = createInterface({input: probe.stdout})[Symbol.asyncIterator]();
  const samples = [];
  const started = performance.now();
  let pending;
  const mb = bytes => +(bytes/1048576).toFixed(2);
  async function record(phase, heap) {
    const {processInfo} = await browserSession.send('SystemInfo.getProcessInfo');
    const ids = processInfo.map(p=>p.id).filter(id=>Number.isInteger(id)&&id>0);
    probe.stdin.write(ids.join(',')+'\n');
    const result = await reader.next();
    const [n,privateBytes,rss] = result.value.split(',').map(Number);
    if (!n || !privateBytes) throw new Error('Memory probe unavailable');
    const row = { phase, elapsedMs:Math.round(performance.now()-started),
      observed:n, processes:ids.length, privateMiB:mb(privateBytes), workingSetMiB:mb(rss) };
    if (heap) {
      const usage = await target.send('Runtime.getHeapUsage');
      row.mainHeapMiB = mb(usage.usedSize);
    }
    samples.push(row);
    return row;
  }
  return {
    samples,
    async phase(phase, run) {
      await record(phase+'-start',true);
      const interval = setInterval(()=>{
        if (!pending) pending = record(phase,false).finally(()=>{pending=undefined;});
      },500);
      try { return await run(); }
      finally {
        clearInterval(interval);
        await pending;
        await record(phase+'-end',true);
      }
    },
    close() { probe.stdin.end(); }
  };
}
