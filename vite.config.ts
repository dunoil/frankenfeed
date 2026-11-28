import { defineConfig } from 'vite';

// Frontend SPA lives in src/web; the build output goes to dist/web.
export default defineConfig({
  root: 'src/web',
  build: { outDir: '../../dist/web', emptyOutDir: true },
  server: { proxy: { '/api': 'http://localhost:8787' } },
});
