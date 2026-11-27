import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  base: './',
  resolve: {
    alias: {
      '@discourse-mini-app/sdk': fileURLToPath(new URL('./mapp/sdk/index.mjs', import.meta.url)),
    },
  },
  define: {
    'process.env.NODE_ENV': JSON.stringify('production'),
  },
  plugins: [
    tailwindcss(),
    {
      name: 'mapp-dev-html',
      transformIndexHtml(html) {
        return html
          .replace('<!--app-->', readFileSync(new URL('./src/template.html', import.meta.url), 'utf8'))
          .replace('/src/main.ts', '/mapp/src/main.ts');
      },
    },
    {
      name: 'mapp-escape-closing-tags',
      renderChunk(code) {
        return {
          code: code.replace(/<\/(script)/gi, '<\\/$1'),
          map: null,
        };
      },
    },
  ],
  server: {
    host: '127.0.0.1',
    port: 5191,
    strictPort: true,
  },
  build: {
    outDir: 'dist-mapp/web',
    emptyOutDir: true,
    target: 'es2022',
    minify: process.env.MINI_APP_DEBUG === '1' ? false : 'esbuild',
    sourcemap: process.env.MINI_APP_DEBUG === '1' ? 'inline' : false,
    cssCodeSplit: false,
    chunkSizeWarningLimit: 1600,
    lib: {
      entry: fileURLToPath(new URL('./mapp/src/main.ts', import.meta.url)),
      name: 'BeastKillMapp',
      formats: ['iife'],
      fileName: () => 'app.js',
      cssFileName: 'app',
    },
    rollupOptions: {
      output: {
        inlineDynamicImports: true,
      },
    },
  },
});
