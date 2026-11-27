// Browser build: the same UI, talking to the keyboard through WebHID (Chrome / Edge).
import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  root: resolve('src/renderer'),
  base: './',
  plugins: [react()],
  build: { outDir: resolve('out/web'), emptyOutDir: true },
});
