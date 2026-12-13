import { readFile } from 'node:fs/promises';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { albumTemplates } from './album-templates.ts';
import { pages } from './templates.ts';

export default defineConfig({
  base: './',
  plugins: [
    react(),
    {
      name: 'logbuch-template-links',
      apply: 'build',
      async buildStart() {
        // Keep previously published direct URLs alongside Vite's hashed assets.
        const files = [...pages, ...albumTemplates.map((template) => template.file)];
        for (const file of files) {
          this.emitFile({
            type: 'asset',
            fileName: file,
            source: await readFile(new URL(file, import.meta.url)),
          });
        }
      },
    },
  ],
  server: { host: '0.0.0.0', port: 3000, strictPort: true },
  preview: { host: '0.0.0.0', port: 3000, strictPort: true },
  build: {
    rolldownOptions: { input: ['index.html', 'index-album.html'] },
  },
});
