import { copyFile, mkdir, readdir, rename } from 'node:fs/promises';
import { resolve } from 'node:path';

const web = process.argv[2] === 'web';
const outDir = resolve(web ? 'dist' : 'dist-extension');
await mkdir(resolve(outDir,'ort'), {recursive: true});
for (const ext of ['wasm','mjs']) {
  const file = 'ort-wasm-simd-threaded.jsep.' + ext;
  const asset = (await readdir(resolve(outDir,'assets'))).find(name => name.startsWith('ort-wasm-simd-threaded.jsep-') && name.endsWith('.' + ext));
  if (asset && ext === 'wasm') await rename(resolve(outDir,'assets',asset), resolve(outDir,'ort',file));
  else await copyFile(resolve('node_modules/onnxruntime-web/dist',file), resolve(outDir,'ort',file));
}
await copyFile('LICENSE', resolve(outDir,'LICENSE.txt'));
await copyFile('extension/NOTICE.txt', resolve(outDir,'NOTICE.txt'));
const notices = resolve(outDir, 'licenses');
await mkdir(notices, {recursive:true});
for (const pkg of ['@huggingface/transformers','@huggingface/jinja','@fontsource-variable/dm-sans','lucide-react','dexie','react','react-dom','scheduler','minisearch']) {
  await copyFile(resolve('node_modules',pkg,pkg === 'minisearch' ? 'LICENSE.txt' : 'LICENSE'),
    resolve(notices,pkg.split('/').pop()+'.txt'));
}
await copyFile('node_modules/dexie/NOTICE', resolve(notices,'dexie-NOTICE.txt'));
await copyFile('extension/onnxruntime-LICENSE.txt', resolve(notices,'onnxruntime.txt'));
if (web) {
  await copyFile('node_modules/workbox-core/LICENSE', resolve(notices,'workbox.txt'));
  for (const name of ['react-router', 'react-router-dom', '@remix-run/router']) {
    await copyFile(resolve('node_modules', name, 'LICENSE.md'), resolve(notices,name.split('/').pop()+'.txt'));
  }
} else await copyFile('extension/README.md', resolve(outDir,'INSTALL.txt'));
