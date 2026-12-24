import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
// 1.2.2-alpha → alpha 1.2.2, 1.2.0-alpha → alpha 1.2
const [, version, stage] = /^(\d+\.\d+(?:\.[1-9]\d*)?)[^-]*(?:-(\w+))?/.exec(JSON.parse(readFileSync('package.json', 'utf8')).version)!;
// Nur beim Veröffentlichen gesetzt (scripts/publish.mjs): Adresse der App und des Quellcodes
const { SITE_URL = '', SOURCE_URL = '' } = process.env;
// cacheDir im Projektordner: Mehrere Arbeitskopien können sich node_modules teilen, ohne sich den Cache zu überschreiben
export default defineConfig({ base: './', cacheDir: '.vite', define: { __VERSION__: JSON.stringify([stage, version].filter(Boolean).join(' ')), __SOURCE_URL__: JSON.stringify(SOURCE_URL) },
  plugins: [
    react(),
    // Vorschaubild, wenn jemand den Link in einem Messenger verschickt; braucht die volle Adresse
    { name: 'vorschau', transformIndexHtml: () => (SITE_URL ? [['og:url', SITE_URL], ['og:image', `${SITE_URL}icon-512.png`]].map(([property, content]) => ({ tag: 'meta', attrs: { property, content }, injectTo: 'head' as const })) : []) },
  ],
  // Der Export in .online/ und alte Testfassungen in e2e-out/ enthalten eigene Tests und Seiten; die gehören nicht dazu
  test: { dir: 'tests' },
  optimizeDeps: { entries: ['*.html'] },
  server: { watch: { ignored: ['**/.online/**', '**/e2e-out/**'] } },
  build: { chunkSizeWarningLimit: 900 },
  // Fertige App: auf 127.0.0.1 statt nur [::1]. So erreicht jeder Browser auf diesem Rechner sie unter localhost und 127.0.0.1;
  // im Heimnetz bleibt sie unsichtbar
  preview: { host: '127.0.0.1' },
});
