/**
 * Builds the phone app out of the untouched AI Studio project in ./upstream:
 * its UI as is, plus phone/ around it, and its server.ts inside a worker with small Node stand-ins.
 */
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';

const at = (p: string) => path.resolve(__dirname, p).replace(/\\/g, '/');
const up = at('upstream');

const serverOnPhone = (): Plugin => ({
  name: 'server-on-phone',
  enforce: 'pre',
  resolveId(source, importer) {
    if (source === 'studio:matcher') return `${up}/server/matcher.ts`;
    if (source === 'studio:scrapers') return `${up}/server/scrapers.ts`;
    const from = (importer || '').split('?')[0].replace(/\\/g, '/');
    if (!from.startsWith(`${up}/`) || from.includes('/node_modules/')) return null;
    const node = source.replace(/^node:/, '');
    if (['fs', 'path', 'express', 'dotenv', 'vite'].includes(node)) return at(`phone/shims/${node}.ts`);
    if (node === 'fs/promises') return at('phone/shims/fs.ts');
    if (node === 'url') return at('phone/shims/path.ts');
    if (node === 'dotenv/config') return at('phone/shims/dotenv.ts');
    if (from.startsWith(`${up}/server`)) {
      if (/(^|\/)matcher(\.ts)?$/.test(source)) return at('phone/overlay/matcher.ts');
      if (/(^|\/)scrapers(\.ts)?$/.test(source)) return at('phone/overlay/scrapers.ts');
    }
    return null;
  },
});

const phoneShell = (): Plugin => ({
  name: 'phone-shell',
  enforce: 'pre',
  transformIndexHtml: (html) =>
    html
      .replace(/\s*<link[^>]+fonts\.g[^>]+>/g, '') // fonts are bundled, so it looks right offline too
      .replace('initial-scale=1.0', 'initial-scale=1.0, viewport-fit=cover'),
  transform(code, id) {
    if (id.split('?')[0].replace(/\\/g, '/') === `${up}/src/main.tsx`) return `import ${JSON.stringify(at('phone/bootstrap.ts'))};\n${code}`;
    return null;
  },
});

/** V2 wears navy, indigo and lavender, so it is never mistaken for the original. Done on the finished files: class names and rules change together. */
const PALETTE: [string, string][] = [['0f6a5f', '4a45c4'], ['0b554c', '1b1c3e'], ['e8f3f1', 'ecebfd'], ['d5ebe7', 'dddbfa'],
  ['f5f7f8', 'eef0fb'], ['f8fafc', 'f6f7fe'], ['e2e8f0', 'e3e5f6'], ['0f172a', '1b1c3e']];
const v2Look = (): Plugin => ({
  name: 'v2-look',
  enforce: 'post',
  generateBundle(_, bundle) {
    const paint = (s: string): string => PALETTE.reduce((a, [from, to]) => a.replaceAll(from, to).replaceAll(from.toUpperCase(), to.toUpperCase()), s).replaceAll('رصد الأسعار', 'رصد V2');
    for (const f of Object.values(bundle)) {
      if (f.type === 'chunk') f.code = paint(f.code);
      else if (/\.(css|html)$/.test(f.fileName)) f.source = paint(String(f.source));
    }
  },
});

export default defineConfig({
  root: up,
  base: './',
  publicDir: false,
  plugins: [phoneShell(), react(), tailwindcss(), v2Look()],
  resolve: { dedupe: ['react', 'react-dom'], alias: { '@': up } },
  worker: { format: 'es', plugins: () => [serverOnPhone()] },
  build: { outDir: at('dist-mobile'), emptyOutDir: true, target: 'chrome87' },
});
