/**
 * Rasad engine core: catalog + price cache state, background scan job and the /api/* routes.
 * Shared verbatim by the web server (server.ts, Express + disk) and the phone app
 * (src/mobile/engine.worker.ts, in-app router + IndexedDB), so both behave identically.
 */
import pLimit from 'p-limit';
import {
  type ProductItem,
  type ProductPriceRecord,
  type StoreKey,
  STORE_KEYS,
} from '../src/types';
import { buildProductRecord, scrapeProductAllStores, testAllStoresLive, warmScraperConfig } from './scrapers';
import { analyzeProduct, scoreCandidate } from './matcher';

export type StoreFile = 'cache' | 'catalog';

export interface EngineIO {
  read<T>(file: StoreFile): T | null;
  write(file: StoreFile, data: unknown): void;
  remove(file: StoreFile): void;
  defaultCatalog(): ProductItem[];
  /** Phone only: false while on mobile data, so unattended scans never burn the data plan. */
  canAutoScan?(): boolean;
}

export interface EngineSettings {
  autoScanEnabled: boolean;
  refreshIntervalMin: number;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
type Handler = (req: any, res: any) => unknown;
export interface RouterLike {
  get(path: string, handler: Handler): unknown;
  post(path: string, handler: Handler): unknown;
}

export function createEngine(io: EngineIO, initial?: Partial<EngineSettings>) {
const CACHE_FILE: StoreFile = 'cache';
const CATALOG_FILE: StoreFile = 'catalog';
const writeJsonAtomic = (file: StoreFile, data: unknown): void => io.write(file, data);

let catalog: ProductItem[] = io.read<ProductItem[]>(CATALOG_FILE) ?? io.defaultCatalog();
let priceCache: Record<string, ProductPriceRecord> =
  io.read<Record<string, ProductPriceRecord>>(CACHE_FILE) ?? {};

function sanitizeCachedMatches(): number {
  const catMap = new Map(catalog.map((p) => [p.id, p]));
  let cleanedCount = 0;
  for (const rec of Object.values(priceCache)) {
    const prod = catMap.get(rec.productId);
    if (!prod) continue;
    const target = analyzeProduct(prod.name);
    let dirty = false;
    for (const k of STORE_KEYS) {
      const s = rec.stores?.[k];
      if (!s?.found || !s.title || s.matchMethod === 'barcode') continue;
      const scored = scoreCandidate(target, s.title, null, prod.id);
      const minScore = k === 'niceone' ? 64 : 62;
      if (scored.score < minScore) {
        rec.stores[k] = {
          ...s,
          found: false,
          price: null,
          originalPrice: null,
          discountPct: null,
          title: null,
          url: null,
          imageUrl: null,
          inStock: null,
          stockQty: null,
          matchMethod: 'not_found',
          confidence: 0,
        };
        cleanedCount += 1;
        dirty = true;
      } else if (scored.score !== s.confidence) {
        s.confidence = scored.score;
        s.matchMethod = scored.score >= (k === 'niceone' ? 76 : 75) ? 'name_exact' : 'name_fuzzy';
        dirty = true;
      }
    }
    if (dirty) {
      priceCache[rec.productId] = buildProductRecord(rec.productId, rec.stores);
    }
  }
  if (cleanedCount > 0) {
    console.log(`[matcher-audit] Purged ${cleanedCount} low-confidence/wrong-brand cached matches.`);
    writeJsonAtomic(CACHE_FILE, priceCache);
  }
  return cleanedCount;
}

sanitizeCachedMatches();

function isValidStoreKey(v: unknown): v is StoreKey {
  return typeof v === 'string' && (STORE_KEYS as string[]).includes(v);
}

function normalizeStoreList(raw: unknown): StoreKey[] {
  if (!Array.isArray(raw) || raw.length === 0) return [...STORE_KEYS];
  const filtered = raw.filter(isValidStoreKey);
  return filtered.length > 0 ? filtered : [...STORE_KEYS];
}

// Background full-catalog job state (persists while browsing tabs)
interface ScrapeJobState {
  running: boolean;
  total: number;
  completed: number;
  foundCount: number;
  startedAt: string | null;
  finishedAt: string | null;
  currentProductName: string | null;
  abortController: AbortController | null;
}

let autoScanEnabled = initial?.autoScanEnabled ?? true;
let refreshIntervalMin = initial?.refreshIntervalMin ?? 30; // Default automatic refresh cycle every 30 min
let nextAutoRefreshAt: string | null = null;
let autoRefreshTimer: ReturnType<typeof setTimeout> | null = null;

let changeSeq = 0;
const recordSeqMap = new Map<string, number>();

function markRecordUpdated(productId: string, record: ProductPriceRecord): void {
  priceCache[productId] = record;
  changeSeq += 1;
  recordSeqMap.set(productId, changeSeq);
}

const scrapeJob: ScrapeJobState = {
  running: false,
  total: 0,
  completed: 0,
  foundCount: 0,
  startedAt: null,
  finishedAt: null,
  currentProductName: null,
  abortController: null,
};

function scheduleNextAutoRefresh(): void {
  if (autoRefreshTimer) {
    clearTimeout(autoRefreshTimer);
    autoRefreshTimer = null;
  }
  if (!autoScanEnabled || refreshIntervalMin <= 0) {
    nextAutoRefreshAt = null;
    return;
  }
  const ms = refreshIntervalMin * 60 * 1000;
  nextAutoRefreshAt = new Date(Date.now() + ms).toISOString();
  autoRefreshTimer = setTimeout(() => {
    autoRefreshTimer = null;
    if (io.canAutoScan && !io.canAutoScan()) {
      scheduleNextAutoRefresh();
      return;
    }
    if (autoScanEnabled && !scrapeJob.running && catalog.length > 0) {
      console.log(`[auto-refresh] Starting scheduled full refresh of ${catalog.length} products...`);
      void runBackgroundScrape([...catalog], [...STORE_KEYS], 8);
    }
  }, ms);
}

function ensureAutoScanRunning(concurrency = 8): boolean {
  if (!autoScanEnabled || scrapeJob.running) return false;
  const remaining = catalog.filter((p) => !priceCache[p.id]);
  if (remaining.length === 0) {
    scheduleNextAutoRefresh();
    return false;
  }
  console.log(`[auto-scan] Starting automatic scan for ${remaining.length} unscraped products (concurrency=${concurrency})...`);
  void runBackgroundScrape(remaining, [...STORE_KEYS], concurrency);
  return true;
}

let diskSaveTimer: ReturnType<typeof setTimeout> | null = null;
function scheduleCacheSave(): void {
  if (diskSaveTimer) return;
  diskSaveTimer = setTimeout(() => {
    diskSaveTimer = null;
    try {
      writeJsonAtomic(CACHE_FILE, priceCache);
    } catch {
      // ignore transient fs errors
    }
  }, 700);
}

function computeStoreHits(): Record<StoreKey, number> {
  const hits: Record<StoreKey, number> = {
    daralamirat: 0,
    niceone: 0,
    nahdi: 0,
    careoutlet: 0,
  };
  for (const rec of Object.values(priceCache)) {
    for (const k of STORE_KEYS) {
      if (rec.stores[k]?.found) hits[k] += 1;
    }
  }
  return hits;
}

function getJobSnapshot() {
  let ratePerMin = 0;
  let etaSeconds: number | null = null;
  if (scrapeJob.running && scrapeJob.startedAt && scrapeJob.completed > 0) {
    const elapsedSec = Math.max(1, (Date.now() - new Date(scrapeJob.startedAt).getTime()) / 1000);
    const ratePerSec = scrapeJob.completed / elapsedSec;
    ratePerMin = Math.round(ratePerSec * 60);
    const remaining = Math.max(0, scrapeJob.total - scrapeJob.completed);
    etaSeconds = ratePerSec > 0 ? Math.round(remaining / ratePerSec) : null;
  }
  return {
    running: scrapeJob.running,
    autoScanEnabled,
    refreshIntervalMin,
    nextAutoRefreshAt,
    total: scrapeJob.total,
    completed: scrapeJob.completed,
    foundCount: scrapeJob.foundCount,
    startedAt: scrapeJob.startedAt,
    finishedAt: scrapeJob.finishedAt,
    currentProductName: scrapeJob.currentProductName,
    scrapedTotal: Object.keys(priceCache).length,
    catalogTotal: catalog.length,
    ratePerMin,
    etaSeconds,
    storeHits: computeStoreHits(),
    seq: changeSeq,
  };
}

function isPlaceholderName(product: ProductItem): boolean {
  const n = (product.name || '').trim();
  return !n || n === product.id || /^منتج\s*باركود\s*/i.test(n);
}

function enrichProductFromRecord(product: ProductItem, record: ProductPriceRecord): boolean {
  if (!isPlaceholderName(product)) return false;
  // Some stores cut long titles ("...") and drop the size; the fullest one makes the best search name
  const quality = (t: string): number => (/(?:\.\.\.|…)\s*$/.test(t) ? 0 : 2) + (analyzeProduct(t).sizeMl ? 1 : 0);
  const bestStore = STORE_KEYS.map((k) => record.stores[k])
    .filter((s) => s?.found && s.title)
    .sort((a, b) => quality(b.title!) - quality(a.title!))[0];
  if (!bestStore?.title) return false;
  const title = bestStore.title.trim().slice(0, 300);
  const info = analyzeProduct(title);
  product.name = title;
  if (info.sizeMl) product.size = `${info.sizeMl}مل`;
  if (info.brandKey) {
    const brandMap: Record<string, string> = {
      loreal: 'لوريال باريس',
      garnier: 'غارنييه',
      herbal: 'هيربل إيسنسز',
      sunsilk: 'صانسيلك',
      dove: 'دوف',
      headshoulders: 'هيد آند شولدرز',
      pantene: 'بانتين',
      clear: 'كلير',
      tresemme: 'تريسمي',
      vatika: 'فاتيكا',
      creamsilk: 'كريم سيلك',
      matrix: 'لوريال باريس',
    };
    product.brand = brandMap[info.brandKey] || product.brand;
  }
  const typeMap: Record<string, string> = {
    shampoo: 'شامبو',
    conditioner: 'بلسم',
    spray: 'بخاخ',
    cream: 'كريم شعر',
    oil: 'زيت شعر',
    treatment: 'معالج شعر',
    wash: 'غسول جسم',
  };
  if (info.type !== 'other' && typeMap[info.type]) {
    product.category = typeMap[info.type];
  }
  return true;
}

/** Start scanning a freshly uploaded list (called right after the previous job was aborted). */
let pendingStart: ReturnType<typeof setTimeout> | null = null;
function startWhenIdle(targets: ProductItem[]): void {
  if (pendingStart) clearTimeout(pendingStart);
  pendingStart = setTimeout(() => {
    pendingStart = null;
    if (!scrapeJob.running && targets.length > 0 && autoScanEnabled) {
      void runBackgroundScrape(targets, [...STORE_KEYS], 8);
    }
  }, 150);
}

async function runBackgroundScrape(products: ProductItem[], stores: StoreKey[], concurrency: number): Promise<void> {
  const controller = new AbortController();
  scrapeJob.running = true;
  scrapeJob.total = products.length;
  scrapeJob.completed = 0;
  scrapeJob.foundCount = 0;
  scrapeJob.startedAt = new Date().toISOString();
  scrapeJob.finishedAt = null;
  scrapeJob.currentProductName = products[0]?.name || null;
  scrapeJob.abortController = controller;
  nextAutoRefreshAt = null;

  const limiter = pLimit(concurrency);
  let catalogEnriched = false;

  // Aborting ends the job at once: requests still in flight finish on their own and are dropped,
  // so a list uploaded mid-scan starts immediately and old results never leak into it.
  const aborted = new Promise<void>((resolve) =>
    controller.signal.addEventListener('abort', () => resolve(), { once: true })
  );

  try {
    const work = Promise.all(
      products.map((product) =>
        limiter(async () => {
          if (controller.signal.aborted) return;
          scrapeJob.currentProductName = product.name;
          try {
            const record = await scrapeProductAllStores(product, stores, priceCache[product.id]);
            if (controller.signal.aborted) return;
            if (enrichProductFromRecord(product, record)) {
              catalogEnriched = true;
              // Re-run once against remaining stores using the newly discovered real Arabic product name
              const missingStores = stores.filter((st) => !record.stores[st]?.found);
              if (missingStores.length > 0) {
                const enrichedRecord = await scrapeProductAllStores(product, missingStores, record);
                if (controller.signal.aborted) return;
                markRecordUpdated(product.id, enrichedRecord);
                if (enrichedRecord.availableCount > 0) scrapeJob.foundCount += 1;
              } else {
                markRecordUpdated(product.id, record);
                if (record.availableCount > 0) scrapeJob.foundCount += 1;
              }
            } else {
              markRecordUpdated(product.id, record);
              if (record.availableCount > 0) scrapeJob.foundCount += 1;
            }
            scheduleCacheSave();
          } catch {
            // Keep going on individual product error
          } finally {
            if (controller.signal.aborted) return;
            scrapeJob.completed += 1;
            if (scrapeJob.completed % 25 === 0 || scrapeJob.completed === scrapeJob.total) {
              console.log(`[auto-scan] Progress: ${scrapeJob.completed}/${scrapeJob.total} (found: ${scrapeJob.foundCount})`);
            }
          }
        })
      )
    );
    await Promise.race([work, aborted]);
  } finally {
    if (diskSaveTimer) {
      clearTimeout(diskSaveTimer);
      diskSaveTimer = null;
    }
    writeJsonAtomic(CACHE_FILE, priceCache);
    if (catalogEnriched) {
      writeJsonAtomic(CATALOG_FILE, catalog);
    }
    const wasAborted = controller.signal.aborted;
    scrapeJob.running = false;
    scrapeJob.finishedAt = new Date().toISOString();
    scrapeJob.currentProductName = null;
    scrapeJob.abortController = null;
    if (!wasAborted && autoScanEnabled) {
      const stillMissing = catalog.filter((p) => !priceCache[p.id]);
      if (stillMissing.length > 0 && stillMissing.length < products.length) {
        setTimeout(() => ensureAutoScanRunning(concurrency), 1000);
      } else {
        scheduleNextAutoRefresh();
      }
    }
  }
}

function registerRoutes(app: RouterLike): void {
  // GET /api/catalog — load full product catalog + persisted scraped cache + active job
  app.get('/api/catalog', (_req, res) => {
    res.json({
      catalog,
      prices: priceCache,
      job: getJobSnapshot(),
      stats: {
        totalProducts: catalog.length,
        scrapedProducts: Object.keys(priceCache).length,
      },
    });
  });

  // GET /api/scrape/status — fast seq-based delta polling endpoint
  app.get('/api/scrape/status', (req, res) => {
    const sinceSeqRaw = Number(req.query.sinceSeq);
    const updatedRecords: Record<string, ProductPriceRecord> = {};
    if (Number.isFinite(sinceSeqRaw) && sinceSeqRaw >= 0 && sinceSeqRaw < changeSeq) {
      for (const [id, seqVal] of recordSeqMap.entries()) {
        if (seqVal > sinceSeqRaw && priceCache[id]) {
          updatedRecords[id] = priceCache[id];
        }
      }
    }
    res.json({
      job: getJobSnapshot(),
      updated: updatedRecords,
      serverTime: new Date().toISOString(),
    });
  });

  // POST /api/scrape/config — configure periodic automatic refresh interval
  app.post('/api/scrape/config', (req, res) => {
    const rawMin = Number(req.body?.refreshIntervalMin);
    if ([0, 15, 30, 60].includes(rawMin)) {
      refreshIntervalMin = rawMin;
      if (!scrapeJob.running) scheduleNextAutoRefresh();
    }
    if (typeof req.body?.autoScanEnabled === 'boolean') {
      autoScanEnabled = req.body.autoScanEnabled;
      if (autoScanEnabled && !scrapeJob.running) {
        ensureAutoScanRunning(8);
      }
    }
    res.json({ job: getJobSnapshot() });
  });

  // POST /api/scrape/all — launch background scrape for ALL unscraped (or ALL) products
  app.post('/api/scrape/all', (req, res) => {
    if (scrapeJob.running) {
      res.status(409).json({ error: 'يوجد فحص قيد التشغيل حالياً', job: getJobSnapshot() });
      return;
    }
    const mode = req.body?.mode === 'all' ? 'all' : 'unscraped';
    const rawIds: unknown = req.body?.productIds;
    const stores = normalizeStoreList(req.body?.stores);
    const rawConc = Number(req.body?.concurrency);
    const concurrency = Number.isFinite(rawConc) ? Math.min(10, Math.max(1, Math.round(rawConc))) : 8;

    let targets: ProductItem[];
    if (Array.isArray(rawIds) && rawIds.length > 0) {
      const idSet = new Set(rawIds.filter((x): x is string => typeof x === 'string'));
      targets = catalog.filter((p) => idSet.has(p.id));
    } else if (mode === 'all') {
      targets = [...catalog];
    } else {
      targets = catalog.filter((p) => !priceCache[p.id]);
    }

    if (targets.length === 0) {
      res.json({ started: false, message: 'جميع المنتجات مفحوصة بالفعل', job: getJobSnapshot() });
      return;
    }

    // Fire asynchronously in background
    autoScanEnabled = true;
    void runBackgroundScrape(targets, stores, concurrency);
    res.json({ started: true, job: getJobSnapshot(), serverTime: new Date().toISOString() });
  });

  // POST /api/scrape/stop — gracefully stop running background job
  app.post('/api/scrape/stop', (_req, res) => {
    autoScanEnabled = false;
    if (autoRefreshTimer) {
      clearTimeout(autoRefreshTimer);
      autoRefreshTimer = null;
    }
    nextAutoRefreshAt = null;
    if (scrapeJob.running && scrapeJob.abortController) {
      scrapeJob.abortController.abort();
    }
    res.json({ stopping: true, job: getJobSnapshot() });
  });

  // POST /api/scrape/one — scrape a single product across all or selected stores
  app.post('/api/scrape/one', async (req, res) => {
    try {
      const productId = typeof req.body?.productId === 'string' ? req.body.productId.trim() : '';
      if (!productId || productId.length > 64) {
        res.status(400).json({ error: 'معرف المنتج غير صالح' });
        return;
      }
      const product = catalog.find((p) => p.id === productId);
      if (!product) {
        res.status(404).json({ error: 'المنتج غير موجود في الكتالوج' });
        return;
      }

      const stores = normalizeStoreList(req.body?.stores);
      const record = await scrapeProductAllStores(product, stores, priceCache[product.id]);
      markRecordUpdated(product.id, record);
      writeJsonAtomic(CACHE_FILE, priceCache);

      res.json({ record });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'خطأ في السحب' });
    }
  });

  // POST /api/scrape/batch — stream NDJSON progress for batch scraping (up to entire catalog)
  app.post('/api/scrape/batch', async (req, res) => {
    const rawIds: unknown = req.body?.productIds;
    if (!Array.isArray(rawIds) || rawIds.length === 0) {
      res.status(400).json({ error: 'يرجى تحديد منتج واحد على الأقل' });
      return;
    }

    const ids = Array.from(
      new Set(rawIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0))
    ).slice(0, 2000);

    const products = ids
      .map((id) => catalog.find((p) => p.id === id))
      .filter((p): p is ProductItem => Boolean(p));

    if (products.length === 0) {
      res.status(404).json({ error: 'لم يتم العثور على المنتجات المحددة' });
      return;
    }

    const stores = normalizeStoreList(req.body?.stores);
    const rawConc = Number(req.body?.concurrency);
    const concurrency = Number.isFinite(rawConc) ? Math.min(8, Math.max(1, Math.round(rawConc))) : 4;

    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    let aborted = false;
    req.on('close', () => {
      aborted = true;
    });

    const limiter = pLimit(concurrency);
    let completed = 0;

    res.write(JSON.stringify({ type: 'start', total: products.length }) + '\n');

    await Promise.all(
      products.map((product) =>
        limiter(async () => {
          if (aborted) return;
          try {
            const record = await scrapeProductAllStores(product, stores, priceCache[product.id]);
            markRecordUpdated(product.id, record);
            completed += 1;
            scheduleCacheSave();
            if (!aborted) {
              res.write(
                JSON.stringify({
                  type: 'progress',
                  completed,
                  total: products.length,
                  productId: product.id,
                  record,
                }) + '\n'
              );
            }
          } catch (err) {
            completed += 1;
            if (!aborted) {
              res.write(
                JSON.stringify({
                  type: 'error',
                  completed,
                  total: products.length,
                  productId: product.id,
                  message: err instanceof Error ? err.message : 'خطأ في السحب',
                }) + '\n'
              );
            }
          }
        })
      )
    );

    if (diskSaveTimer) {
      clearTimeout(diskSaveTimer);
      diskSaveTimer = null;
    }
    writeJsonAtomic(CACHE_FILE, priceCache);

    if (!aborted) {
      res.write(JSON.stringify({ type: 'done', completed, total: products.length }) + '\n');
      res.end();
    }
  });

  // POST /api/stores/test — live connectivity diagnostic across all 4 retailers
  app.post('/api/stores/test', async (_req, res) => {
    try {
      const results = await testAllStoresLive();
      res.json({ results, testedAt: new Date().toISOString() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'فشل اختبار الاتصال' });
    }
  });

  // POST /api/lookup/one — search & scrape a single barcode live (even if not yet in catalog)
  app.post('/api/lookup/one', async (req, res) => {
    try {
      const barcode = typeof req.body?.barcode === 'string'
        ? req.body.barcode.replace(/[٠-٩]/g, (d: string) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).trim()
        : '';
      if (!barcode || barcode.length < 4 || barcode.length > 64 || !/^[A-Za-z0-9\-_]+$/.test(barcode)) {
        res.status(400).json({ error: 'يرجى إدخال باركود صالح (4 أحرف/أرقام على الأقل)' });
        return;
      }
      const optionalName = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 300) : '';
      let product = catalog.find((p) => p.id === barcode);
      if (!product) {
        product = {
          id: barcode,
          name: optionalName || `منتج باركود ${barcode}`,
          brand: 'غير محدد',
          category: 'عناية بالشعر',
          size: '',
        };
        catalog = [product, ...catalog];
        writeJsonAtomic(CATALOG_FILE, catalog);
      } else if (optionalName && isPlaceholderName(product)) {
        product.name = optionalName;
      }

      let record = await scrapeProductAllStores(product, [...STORE_KEYS], priceCache[product.id]);
      if (enrichProductFromRecord(product, record)) {
        writeJsonAtomic(CATALOG_FILE, catalog);
        const missingStores = STORE_KEYS.filter((st) => !record.stores[st]?.found);
        if (missingStores.length > 0) {
          record = await scrapeProductAllStores(product, missingStores, record);
        }
      }
      markRecordUpdated(product.id, record);
      writeJsonAtomic(CACHE_FILE, priceCache);
      res.json({ product, record, catalog, job: getJobSnapshot() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'تعذر البحث عن الباركود' });
    }
  });

  // POST /api/lookup/barcodes — add manual bulk barcodes and start live scanning immediately
  app.post('/api/lookup/barcodes', (req, res) => {
    const mode = req.body?.mode === 'replace' ? 'replace' : 'merge';
    const rawList: unknown = req.body?.items;
    if (!Array.isArray(rawList) || rawList.length === 0) {
      res.status(400).json({ error: 'يرجى إدخال باركود واحد على الأقل' });
      return;
    }

    const sanitized: ProductItem[] = [];
    const seen = new Set<string>();
    for (const r of rawList.slice(0, 2000)) {
      if (!r || typeof r !== 'object') continue;
      const obj = r as Record<string, unknown>;
      const rawId = typeof obj.id === 'string' ? obj.id : '';
      const id = rawId.replace(/[٠-٩]/g, (d: string) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).trim().slice(0, 64);
      if (!id || id.length < 4 || !/^[A-Za-z0-9\-_]+$/.test(id) || seen.has(id)) continue;
      seen.add(id);
      const rawName = typeof obj.name === 'string' ? obj.name.trim().slice(0, 300) : '';
      sanitized.push({
        id,
        name: rawName || `منتج باركود ${id}`,
        brand: typeof obj.brand === 'string' && obj.brand.trim() ? obj.brand.trim().slice(0, 80) : 'غير محدد',
        category: typeof obj.category === 'string' && obj.category.trim() ? obj.category.trim().slice(0, 80) : 'عناية بالشعر',
        size: typeof obj.size === 'string' ? obj.size.trim().slice(0, 30) : '',
      });
    }

    if (sanitized.length === 0) {
      res.status(400).json({ error: 'لم يتم العثور على باركودات صالحة' });
      return;
    }

    if (scrapeJob.running && scrapeJob.abortController) {
      scrapeJob.abortController.abort();
    }

    if (mode === 'replace') {
      catalog = sanitized;
      priceCache = {};
      recordSeqMap.clear();
      changeSeq += 1;
      writeJsonAtomic(CACHE_FILE, priceCache);
    } else {
      const existingMap = new Map(catalog.map((item) => [item.id, item]));
      const added: ProductItem[] = [];
      for (const item of sanitized) {
        if (!existingMap.has(item.id)) {
          added.push(item);
        }
        existingMap.set(item.id, existingMap.get(item.id) || item);
      }
      catalog = [...added, ...catalog.filter((item) => !added.some((a) => a.id === item.id))];
    }

    writeJsonAtomic(CATALOG_FILE, catalog);
    autoScanEnabled = true;
    const targets = catalog.filter((p) => seen.has(p.id));
    startWhenIdle(targets);

    res.json({
      added: sanitized.length,
      totalProducts: catalog.length,
      catalog,
      job: getJobSnapshot(),
    });
  });

  // POST /api/catalog/import — merge or replace product catalog (supports Excel upload auto-start)
  app.post('/api/catalog/import', (req, res) => {
    const mode = req.body?.mode === 'replace' ? 'replace' : 'merge';
    const clearOldPrices = Boolean(req.body?.clearOldPrices);
    const autoStart = req.body?.autoStart !== false;
    const rawItems: unknown = req.body?.items;
    if (!Array.isArray(rawItems) || rawItems.length === 0) {
      res.status(400).json({ error: 'لا توجد منتجات صالحة للاستيراد' });
      return;
    }

    const sanitized: ProductItem[] = [];
    const seen = new Set<string>();
    for (const r of rawItems.slice(0, 5000)) {
      if (!r || typeof r !== 'object') continue;
      const obj = r as Record<string, unknown>;
      const id = typeof obj.id === 'string' ? obj.id.trim().slice(0, 64) : '';
      const name = typeof obj.name === 'string' ? obj.name.trim().slice(0, 300) : '';
      if (!id || !name || seen.has(id)) continue;
      seen.add(id);
      sanitized.push({
        id,
        name,
        brand: typeof obj.brand === 'string' && obj.brand.trim() ? obj.brand.trim().slice(0, 80) : 'أخرى',
        category: typeof obj.category === 'string' && obj.category.trim() ? obj.category.trim().slice(0, 80) : 'عناية بالشعر',
        size: typeof obj.size === 'string' ? obj.size.trim().slice(0, 30) : '',
      });
    }

    if (sanitized.length === 0) {
      res.status(400).json({ error: 'لم يتم العثور على صفوف صالحة تحتوي على الباركود والاسم' });
      return;
    }

    if (scrapeJob.running && scrapeJob.abortController) {
      scrapeJob.abortController.abort();
    }

    if (mode === 'replace') {
      catalog = sanitized;
      if (clearOldPrices) {
        priceCache = {};
        recordSeqMap.clear();
        changeSeq += 1;
        writeJsonAtomic(CACHE_FILE, priceCache);
      }
    } else {
      const map = new Map(catalog.map((item) => [item.id, item]));
      for (const item of sanitized) {
        map.set(item.id, item);
      }
      catalog = Array.from(map.values());
    }

    writeJsonAtomic(CATALOG_FILE, catalog);
    if (autoStart) {
      autoScanEnabled = true;
      const targets = mode === 'replace' ? [...catalog] : catalog.filter((p) => seen.has(p.id));
      startWhenIdle(targets);
    }
    res.json({ totalProducts: catalog.length, imported: sanitized.length, catalog, job: getJobSnapshot() });
  });

  // POST /api/catalog/reset — restore original 601-product catalog
  app.post('/api/catalog/reset', (_req, res) => {
    catalog = io.defaultCatalog();
    io.remove(CATALOG_FILE);
    autoScanEnabled = true;
    ensureAutoScanRunning(8);
    res.json({ totalProducts: catalog.length, catalog, job: getJobSnapshot() });
  });

  // POST /api/cache/clear — clear latest scraped prices (optionally catalog too) without forcing re-scan
  app.post('/api/cache/clear', (req, res) => {
    const rescan = Boolean(req.body?.rescan);
    const clearCatalog = Boolean(req.body?.clearCatalog);
    if (autoRefreshTimer) {
      clearTimeout(autoRefreshTimer);
      autoRefreshTimer = null;
    }
    nextAutoRefreshAt = null;
    if (scrapeJob.running && scrapeJob.abortController) {
      scrapeJob.abortController.abort();
    }
    priceCache = {};
    recordSeqMap.clear();
    changeSeq += 1;
    writeJsonAtomic(CACHE_FILE, priceCache);
    if (clearCatalog) {
      catalog = [];
      writeJsonAtomic(CATALOG_FILE, catalog);
    }
    autoScanEnabled = rescan;
    if (rescan && catalog.length > 0) {
      setTimeout(() => ensureAutoScanRunning(8), 300);
    }
    res.json({ cleared: true, catalog, job: getJobSnapshot() });
  });
}

/** Pre-warm Nahdi storefront search config, then launch automatic scan across all items. */
async function boot(): Promise<void> {
  if (io.canAutoScan && !io.canAutoScan()) return;
  await warmScraperConfig();
  ensureAutoScanRunning(8);
}

return {
  registerRoutes,
  boot,
  isRunning: (): boolean => scrapeJob.running,
  getSettings: (): EngineSettings => ({ autoScanEnabled, refreshIntervalMin }),
};
}
