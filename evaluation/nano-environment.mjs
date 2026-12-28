import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const run = (tool, args) => execFileSync(tool, args, { windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
export const production = 'https://shelf-engine.vercel.app';

export function environment() {
  const stable = String.raw`
    $machine = Get-ItemProperty -LiteralPath 'HKLM:\SOFTWARE\Policies\Google\Chrome' -ErrorAction SilentlyContinue
    [ordered]@{
      os = (Get-CimInstance Win32_OperatingSystem).Caption
      cpu = @(Get-CimInstance Win32_Processor | Select-Object Name, NumberOfCores)
      installedRamGiB = (Get-CimInstance Win32_PhysicalMemory | Measure-Object -Sum Capacity).Sum / 1GB
      gpu = @(Get-CimInstance Win32_VideoController | Select-Object Name, AdapterRAM)
      freeGiBOnC = [math]::Round((Get-PSDrive -Name C).Free / 1GB, 1)
      stable = (Get-Item -LiteralPath 'C:/Program Files/Google/Chrome/Application/chrome.exe').VersionInfo.ProductVersion
      machinePolicy = @{GenAILocalFoundationalModelSettings = $machine.GenAILocalFoundationalModelSettings; ComponentUpdatesEnabled = $machine.ComponentUpdatesEnabled}
    } | ConvertTo-Json -Depth 4 -Compress`;
  return {
    head: run('git',['rev-parse','HEAD']).toString().trim(),
    trackedChanges: Boolean(run('git',['status','--short','--untracked-files=no']).length),
    node: process.version,
    ...(process.platform === 'win32' && JSON.parse(run('pwsh',['-NoProfile','-NonInteractive','-Command',stable]))),
  };
}

export async function connect(surface, arg) {
  if (surface !== 'extension' && arg && !/^http:\/\/(?:localhost|127\.0\.0\.1):\d{4,5}$/.test(arg)) {
    throw Error('Only a loopback preview can override the production origin.');
  }
  if (surface === 'control') {
    const browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 1440, height: 1024 } });
    return { browser, page, url: (arg || production) + '/?library=private' };
  }
  if (process.env.SHELF_SYNTHETIC_ONLY !== '1') throw Error('A dedicated, isolated Chrome test instance is required.');
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9336');
  try {
    const context = browser.contexts()[0];
    if (surface === 'web') return { browser, page: await context.newPage(), url: (arg || production) + '/?library=private' };
    const pages = context.pages().filter(p => /^chrome-extension:\/\/[a-p]{32}\/workspace\.html$/.test(p.url()));
    if (pages.length !== 1 || !arg) throw Error('Open only the installed ShelfEngine workspace and supply its extension ZIP.');
    const page = pages[0];
    const manifest = await page.evaluate(() => ({ id:chrome.runtime.id, ...chrome.runtime.getManifest() }));
    if (manifest.name !== 'ShelfEngine' || manifest.manifest_version !== 3) throw Error('Unexpected installed build.');
    const entries = run('tar',['-tf',arg]).toString().trim().split(/\r?\n/);
    const manifestPath = entries.find(path => /^(?:[\w.-]+\/)?manifest\.json$/.test(path));
    if (!manifestPath) throw Error('No extension manifest in ZIP.');
    const files = {};
    const prefix = manifestPath.slice(0,-'manifest.json'.length);
    for (const path of entries) {
      const file = path.slice(prefix.length);
      if (!path.startsWith(prefix) || !/^(?:assets\/|ort\/)?[\w.-]+\.(?:js|mjs|wasm|json|html|css)$/.test(file)) continue;
      const expected = hash(run('tar', ['-xOf',arg,path]));
      const loaded = await page.evaluate(async name => {
        const response = await fetch(chrome.runtime.getURL(name), { cache: 'no-store' });
        if (!response.ok) throw Error('Installed resource missing.');
        const digest = await crypto.subtle.digest('SHA-256', await response.arrayBuffer());
        return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2,'0')).join('');
      }, file);
      if (loaded !== expected) throw Error('Installed resource differs from ZIP: ' + file);
      files[file] = loaded;
    }
    if (!files['workspace.html'] || !files['manifest.json'] || !Object.keys(files).some(f => f.endsWith('.js'))) {
      throw Error('No comparable workspace code.');
    }
    return { browser, page, url:page.url(), extension:{ id:manifest.id, version:manifest.version,
      install:'Existing unpacked MV3 installation', zipSha256:hash(readFileSync(arg)), files } };
  } catch (e) { await browser.close(); throw e; }
}
