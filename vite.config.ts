import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  base: './',
  resolve: {
    alias: {
      '@discourse-mini-app/sdk': fileURLToPath(new URL('./mapp/sdk/index.mjs', import.meta.url)),
    },
  },
  plugins: [
    tailwindcss(),
    {
      name: 'inject-body-template',
      transformIndexHtml(html) {
        return html.replace(
          '<!--app-->',
          readFileSync(new URL('./src/template.html', import.meta.url), 'utf8'),
        );
      },
    },
  ],
  server: {
    // 默认只绑 ::1 会导致 127.0.0.1 连不上（Windows 常见），
    // 绑定所有网卡同时便于手机同局域网访问调试。
    // 如需仅本机可访问，改为 host: '127.0.0.1'。
    host: true,
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1600,
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
