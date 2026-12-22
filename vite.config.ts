import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

// `vite build --mode mobile` produces the phone bundle (engine runs on the device, see src/mobile)
export default defineConfig(({mode}) => {
  const mobile = mode === 'mobile';
  return {
    ...(mobile
      ? {
          base: './',
          publicDir: false as const,
          build: {outDir: 'dist-mobile', target: 'chrome87'},
          worker: {format: 'es' as const},
          define: {'process.env.NAHDI_ALGOLIA_APP_ID': 'undefined', 'process.env.NAHDI_ALGOLIA_SEARCH_KEY': 'undefined'},
        }
      : {}),
    plugins: [
      react(),
      tailwindcss(),
      // The phone app ships its own fonts, so it also looks right offline
      mobile && {
        name: 'strip-remote-fonts',
        transformIndexHtml: (html: string) =>
          html
            .replace(/\s*<link[^>]+fonts\.g[^>]+>/g, '')
            .replace('initial-scale=1.0', 'initial-scale=1.0, viewport-fit=cover'),
      },
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    // Pre-bundle pre-installed React hook libraries at boot so lazy discovery
    // with HMR disabled cannot split React across mismatched .vite/deps hashes.
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
