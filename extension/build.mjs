import { build } from 'vite';
import { copyFile } from 'node:fs/promises';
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
await import('./notices.mjs');
