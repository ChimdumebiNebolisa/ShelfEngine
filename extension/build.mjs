import { build } from 'vite';
import { copyFile, mkdir, readdir, rename } from 'node:fs/promises';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';

const root = resolve('extension');
const outDir = resolve('dist-extension');
await build({
  root, configFile: false, publicDir: false, plugins: [react()], base: './',
  build: { outDir, emptyOutDir: true, rollupOptions: {
    input: { popup: resolve(root, 'popup.html'), workspace: resolve(root, 'workspace.html') },
  } },
});
for (const file of ['manifest.json','shortcuts.js','16.png','32.png','48.png','128.png']) {
  await copyFile(resolve(root, file), resolve(outDir, file));
}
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
for (const pkg of ['@huggingface/transformers','@fontsource-variable/dm-sans','lucide-react','dexie','react','react-dom','scheduler','minisearch']) {
  await copyFile(resolve('node_modules',pkg,pkg === 'minisearch' ? 'LICENSE.txt' : 'LICENSE'),
    resolve(notices,pkg.split('/').pop()+'.txt'));
}
await copyFile('node_modules/dexie/NOTICE', resolve(notices,'dexie-NOTICE.txt'));
await copyFile('extension/onnxruntime-LICENSE.txt', resolve(notices,'onnxruntime.txt'));
