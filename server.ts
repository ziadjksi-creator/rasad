import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { type ProductItem } from './src/types';
import { createEngine, type StoreFile } from './server/core';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const ROOT_DIR = process.cwd();
const DATA_DIR = path.resolve(ROOT_DIR, 'data');
const FILES: Record<StoreFile, string> = {
  cache: path.resolve(DATA_DIR, 'price-cache.json'),
  catalog: path.resolve(DATA_DIR, 'custom-catalog.json'),
};
const DEFAULT_CATALOG_FILE = path.resolve(ROOT_DIR, 'src/data/catalog.json');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

function readJsonSafe<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(filePath: string, data: unknown): void {
  const tmp = `${filePath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, filePath);
}

const engine = createEngine({
  read: <T,>(file: StoreFile) => readJsonSafe<T | null>(FILES[file], null),
  write: (file, data) => writeJsonAtomic(FILES[file], data),
  remove: (file) => {
    if (fs.existsSync(FILES[file])) fs.unlinkSync(FILES[file]);
  },
  defaultCatalog: () => readJsonSafe<ProductItem[]>(DEFAULT_CATALOG_FILE, []),
});

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '4mb' }));
  engine.registerRoutes(app);

  // Vite middleware in dev, static dist in production
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(ROOT_DIR, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Rasad Price Scraper server running on http://localhost:${PORT}`);
    void engine.boot();
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
