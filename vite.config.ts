import react from '@vitejs/plugin-react';
import path from 'node:path';
import { defineConfig } from 'vite';

const at = (p: string): string => path.resolve(__dirname, p).replace(/\\/g, '/');
export default defineConfig({
  root: at('phone'),
  base: './',
  publicDir: false,
  plugins: [react()],
  worker: { format: 'es' },
  build: { outDir: at('dist-mobile'), emptyOutDir: true, target: 'chrome87' },
});
