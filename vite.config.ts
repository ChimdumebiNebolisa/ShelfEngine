import { defineConfig, type PreviewServer, type ViteDevServer } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import completions from './api/chat/completions.js';

function sampleApi(server: ViteDevServer | PreviewServer) {
  server.middlewares.use('/api/chat/completions', completions);
  server.middlewares.use((req, res, next) => {
    if (/^\/(?:agent-manifest|shelfengine\.network|links|agent-mcp)\.json$/.test(req.url ?? '')) {
      res.setHeader('Access-Control-Allow-Origin', '*');
    }
    next();
  });
}

export default defineConfig({
  // Keep the worker's first opt-in and extension builds from reloading an open library in development.
  optimizeDeps: { include: ['@huggingface/transformers'] },
  server: { watch: { ignored: ['**/dist-extension/**'] } },
  plugins: [
    react(),
    { name: 'sample-api', configureServer: sampleApi, configurePreviewServer: sampleApi },
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: 'ShelfEngine',
        short_name: 'ShelfEngine',
        description: 'Find saved links using what you remember',
        theme_color: '#f1f4f9',
        background_color: '#ffffff',
        display: 'standalone',
        start_url: '/',
      },
      workbox: {
        globPatterns: ['**/*.{js,mjs,css,html,ico,png,svg,woff2}'],
        navigateFallbackDenylist: [/^\/api\//, /\.(?:json|hocon)(?:\?|$)/],
      },
    }),
  ],
});
