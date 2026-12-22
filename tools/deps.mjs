// The AI Studio project may gain packages over time: install the ones this repo does not have yet.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
const up = JSON.parse(fs.readFileSync('upstream/package.json', 'utf8'));
const serverOnly = new Set(['express', 'dotenv', 'vite', 'tsx', 'esbuild', 'typescript']);
const missing = Object.entries(up.dependencies || {}).filter(([n]) => !serverOnly.has(n) && !fs.existsSync(`node_modules/${n}`));
if (missing.length) {
  console.log('new packages from AI Studio:', missing.map(([n]) => n).join(', '));
  execFileSync('npm', ['i', '--no-save', '--no-audit', '--no-fund', '--ignore-scripts', ...missing.map(([n, v]) => `${n}@${v}`)], { stdio: 'inherit' });
}
