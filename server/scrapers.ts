import * as cheerio from 'cheerio';
import pLimit from 'p-limit';
import {
  type ProductItem,
  type ProductPriceRecord,
  type StoreKey,
  STORE_KEYS,
  STORE_META,
  type StorePriceResult,
  type StoreTestResult,
} from '../src/types';
import { analyzeProduct, buildSearchQueries, scoreCandidate } from './matcher';

const BROWSER_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
  'Accept-Language': 'ar-SA,ar;q=0.9,en-US;q=0.8,en;q=0.7',
};

const ALLOWED_STATIC_HOSTS = new Set([
  'daralamirat.com.sa',
  'www.daralamirat.com.sa',
  'niceonesa.com',
  'www.niceonesa.com',
  'nahdionline.com',
  'www.nahdionline.com',
  'care-outlet.com',
  'www.care-outlet.com',
]);

function assertSafeUrl(rawUrl: string, allowAlgoliaHost?: string): URL {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Blocked non-HTTP protocol');
  }
  const host = parsed.hostname.toLowerCase();
  if (allowAlgoliaHost && host === allowAlgoliaHost.toLowerCase()) {
    return parsed;
  }
  if (!ALLOWED_STATIC_HOSTS.has(host)) {
    throw new Error(`Disallowed target host: ${host}`);
  }
  return parsed;
}

export function sanitizeExternalUrl(rawUrl: string | null | undefined, baseOrigin?: string): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  try {
    const resolved = baseOrigin ? new URL(rawUrl, baseOrigin) : new URL(rawUrl);
    if (resolved.protocol !== 'https:' && resolved.protocol !== 'http:') return null;
    return resolved.toString();
  } catch {
    return null;
  }
}

function parsePriceNumber(raw: string | number | null | undefined): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return Math.round(raw * 100) / 100;
  }
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/,/g, '')
    .match(/(\d+(?:\.\d{1,2})?)/);
  if (!cleaned) return null;
  const n = parseFloat(cleaned[1]);
  return Number.isFinite(n) && n > 0 && n < 50000 ? Math.round(n * 100) / 100 : null;
}

function makeEmptyResult(store: StoreKey, matchMethod: 'not_found' | 'error', error?: string): StorePriceResult {
  return {
    store,
    found: false,
    price: null,
    originalPrice: null,
    discountPct: null,
    currency: 'SAR',
    title: null,
    url: null,
    imageUrl: null,
    inStock: null,
    stockQty: null,
    matchMethod,
    confidence: 0,
    engine: STORE_META[store].engineLabel,
    scrapedAt: new Date().toISOString(),
    error,
  };
}

function calcDiscount(price: number | null, orig: number | null): number | null {
  if (!price || !orig || orig <= price) return null;
  return Math.round(((orig - price) / orig) * 100);
}

// Bounded in-memory query cache to avoid re-fetching identical search pages
const QUERY_CACHE_TTL_MS = 1000 * 60 * 5;
const QUERY_CACHE_MAX = 400;
const queryCache = new Map<string, { body: string; ts: number }>();

function getCachedBody(key: string): string | null {
  const hit = queryCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.ts > QUERY_CACHE_TTL_MS) {
    queryCache.delete(key);
    return null;
  }
  return hit.body;
}

function setCachedBody(key: string, body: string): void {
  if (queryCache.size >= QUERY_CACHE_MAX) {
    const oldestKey = queryCache.keys().next().value;
    if (oldestKey) queryCache.delete(oldestKey);
  }
  queryCache.set(key, { body, ts: Date.now() });
}

// Per-host cooldown map to immediately skip hosts returning HTTP 429 (e.g., Cloudflare rate limits)
const hostCooldownUntil = new Map<string, number>();
const darLimiter = pLimit(2);
let darLastReqAt = 0;

function getHostCooldownRemainingSec(host: string): number {
  const until = hostCooldownUntil.get(host.toLowerCase()) || 0;
  const rem = Math.ceil((until - Date.now()) / 1000);
  return rem > 0 ? rem : 0;
}

async function fetchTextSafe(
  url: string,
  timeoutMs = 6500,
  init?: RequestInit,
  allowAlgoliaHost?: string
): Promise<string> {
  const parsed = assertSafeUrl(url, allowAlgoliaHost);
  const host = parsed.hostname.toLowerCase();

  const cooldownSec = getHostCooldownRemainingSec(host);
  if (cooldownSec > 0) {
    throw new Error(`HTTP 429 (تهدئة ${cooldownSec}ث)`);
  }

  const method = (init?.method || 'GET').toUpperCase();
  const cacheKey = `${method}:${url}:${typeof init?.body === 'string' ? init.body : ''}`;
  const cached = getCachedBody(cacheKey);
  if (cached !== null) return cached;

  const exec = async (): Promise<string> => {
    const insideCooldown = getHostCooldownRemainingSec(host);
    if (insideCooldown > 0) {
      throw new Error(`HTTP 429 (تهدئة ${insideCooldown}ث)`);
    }
    if (host.includes('daralamirat.com.sa')) {
      const waitMs = 350 - (Date.now() - darLastReqAt);
      if (waitMs > 0) await new Promise((r) => setTimeout(r, waitMs));
      darLastReqAt = Date.now();
    }

    const res = await fetch(url, {
      ...init,
      headers: {
        ...BROWSER_HEADERS,
        ...(init?.headers || {}),
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (res.status === 429) {
      const retryHeader = res.headers.get('retry-after');
      const retrySec = retryHeader && /^\d+$/.test(retryHeader.trim()) ? parseInt(retryHeader.trim(), 10) : 120;
      const boundedSec = Math.max(60, Math.min(retrySec, 900));
      hostCooldownUntil.set(host, Date.now() + boundedSec * 1000);
      throw new Error(`HTTP 429 (تهدئة ${boundedSec}ث)`);
    }

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const text = await res.text();
    setCachedBody(cacheKey, text);
    return text;
  };

  return host.includes('daralamirat.com.sa') ? darLimiter(exec) : exec();
}

// ---------------------------------------------------------------------------
// 1. DAR AL AMIRAT (Salla storefront — Cheerio HTML extraction)
// ---------------------------------------------------------------------------
interface CandidateItem {
  title: string;
  price: number | null;
  originalPrice: number | null;
  url: string | null;
  imageUrl: string | null;
  inStock: boolean | null;
  stockQty: number | null;
  barcode?: string | null;
}

function parseSallaCards(html: string): CandidateItem[] {
  const $ = cheerio.load(html);
  const items: CandidateItem[] = [];

  $('.s-product-card, .s-product-card-entry').each((_, el) => {
    const card = $(el);
    const titleEl = card.find('.s-product-card-content-title a').first();
    const title = (titleEl.attr('aria-label') || titleEl.text() || card.find('img').first().attr('alt') || '').trim();
    if (!title) return;

    const href = titleEl.attr('href') || card.find('a').first().attr('href') || '';
    const url = sanitizeExternalUrl(href, 'https://daralamirat.com.sa');

    const imgEl = card.find('img').first();
    const rawImg = imgEl.attr('data-src') || imgEl.attr('src') || '';
    const imageUrl = sanitizeExternalUrl(rawImg, 'https://daralamirat.com.sa');

    const salePriceText =
      card.find('.s-product-card-sale-price h4, .s-product-card-sale-price').first().text() ||
      card.find('.s-product-card-price').first().text();
    const origPriceText = card.find('.s-product-card-sale-price span, .before-price, del').first().text();

    const price = parsePriceNumber(salePriceText);
    let originalPrice = parsePriceNumber(origPriceText);
    if (originalPrice && price && originalPrice <= price) originalPrice = null;

    const cardText = card.text();
    const outOfStock = /نفذت\s*الكمية|غير\s*متوفر|out of stock/i.test(cardText);

    if (price) {
      items.push({
        title,
        price,
        originalPrice,
        url,
        imageUrl,
        inStock: !outOfStock,
        stockQty: null,
      });
    }
  });

  // Deduplicate by URL
  const seen = new Set<string>();
  return items.filter((item) => {
    const k = item.url || item.title;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

function isBarcodeOnlyName(product: ProductItem): boolean {
  const name = (product.name || '').trim();
  return !name || name === product.id || /^منتج\s*باركود\s*/i.test(name);
}

async function scrapeDarAlAmirat(product: ProductItem): Promise<StorePriceResult> {
  const barcodeOnly = isBarcodeOnlyName(product);
  const targetInfo = analyzeProduct(barcodeOnly ? '' : product.name);
  const queries = barcodeOnly ? [product.id] : [product.id, ...buildSearchQueries(product.name)];

  try {
    let best: { item: CandidateItem; score: number; exactBarcode: boolean } | null = null;

    for (let i = 0; i < queries.length; i++) {
      const q = queries[i];
      const url = `https://daralamirat.com.sa/ar/search?q=${encodeURIComponent(q)}`;
      const html = await fetchTextSafe(url, 9000);
      const cards = parseSallaCards(html);
      if (cards.length === 0) continue;

      // Exact barcode search with a single unambiguous card returned directly by Salla
      if (i === 0 && cards.length === 1 && html.includes(product.id)) {
        const only = cards[0];
        const check = scoreCandidate(targetInfo, only.title, product.id, product.id);
        best = { item: only, score: Math.max(96, check.score), exactBarcode: true };
        break;
      }

      for (const c of cards) {
        const scored = scoreCandidate(targetInfo, c.title, c.barcode, product.id);
        if (i === 0 && cards.length <= 2 && html.includes(product.id) && scored.score >= 45) {
          scored.exactBarcode = true;
          scored.score = Math.max(scored.score, 95);
        }
        if (!best || scored.score > best.score) {
          best = { item: c, score: scored.score, exactBarcode: scored.exactBarcode };
        }
      }

      if (best && (best.exactBarcode || best.score >= 72)) break;
    }

    if (!best || (!best.exactBarcode && best.score < 62)) {
      return makeEmptyResult('daralamirat', 'not_found');
    }

    return {
      store: 'daralamirat',
      found: true,
      price: best.item.price,
      originalPrice: best.item.originalPrice,
      discountPct: calcDiscount(best.item.price, best.item.originalPrice),
      currency: 'SAR',
      title: best.item.title,
      url: best.item.url,
      imageUrl: best.item.imageUrl,
      inStock: best.item.inStock,
      stockQty: null,
      matchMethod: best.exactBarcode ? 'barcode' : best.score >= 75 ? 'name_exact' : 'name_fuzzy',
      confidence: best.score,
      engine: 'Cheerio + Salla DOM Parser',
      scrapedAt: new Date().toISOString(),
    };
  } catch (err) {
    return makeEmptyResult('daralamirat', 'error', err instanceof Error ? err.message : 'فشل الاتصال');
  }
}

// ---------------------------------------------------------------------------
// 2. CARE OUTLET (Zid storefront — Cheerio HTML + exact stock quantity)
// ---------------------------------------------------------------------------
function parseZidCards(html: string): CandidateItem[] {
  const $ = cheerio.load(html);
  const items: CandidateItem[] = [];

  $('.tp-content-wrapper').each((_, el) => {
    const wrap = $(el);
    const parent = wrap.parent();
    const titleLink = wrap.find('a.tp-content-product').first();
    const title = wrap.find('.product-card-title').first().text().trim();
    if (!title) return;

    const href = titleLink.attr('href') || '';
    const url = sanitizeExternalUrl(href, 'https://care-outlet.com');

    const imgEl = parent.find('img').first();
    const rawImg = imgEl.attr('data-src') || imgEl.attr('src') || '';
    const imageUrl = sanitizeExternalUrl(rawImg, 'https://care-outlet.com');

    const priceNew = parsePriceNumber(wrap.find('.price-new, .tp-price-product p').first().text());
    let priceOld = parsePriceNumber(wrap.find('.price-old, del, .old-price').first().text());
    if (priceOld && priceNew && priceOld <= priceNew) priceOld = null;

    const qtyText = wrap.find('.quantity-value').first().text().trim();
    const qtyNum = qtyText ? parseInt(qtyText.replace(/\D/g, ''), 10) : NaN;
    const stockQty = Number.isFinite(qtyNum) ? qtyNum : null;
    const outOfStock = /نفذت|غير متوفر/i.test(wrap.text()) || stockQty === 0;

    if (priceNew) {
      items.push({
        title,
        price: priceNew,
        originalPrice: priceOld,
        url,
        imageUrl,
        inStock: !outOfStock,
        stockQty,
      });
    }
  });

  const seen = new Set<string>();
  return items.filter((item) => {
    const k = item.url || item.title;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

async function scrapeCareOutlet(product: ProductItem): Promise<StorePriceResult> {
  const barcodeOnly = isBarcodeOnlyName(product);
  const targetInfo = analyzeProduct(barcodeOnly ? '' : product.name);
  const queries = barcodeOnly ? [product.id] : [product.id, ...buildSearchQueries(product.name)];

  try {
    let best: { item: CandidateItem; score: number; exactBarcode: boolean } | null = null;

    for (let i = 0; i < queries.length; i++) {
      const q = queries[i];
      // Care Outlet Zid search uses ?q= (not ?search=)
      const url = `https://care-outlet.com/products?q=${encodeURIComponent(q)}`;
      const html = await fetchTextSafe(url, 9500);
      const cards = parseZidCards(html);
      if (cards.length === 0) continue;

      if (i === 0 && cards.length === 1) {
        const only = cards[0];
        const check = scoreCandidate(targetInfo, only.title, product.id, product.id);
        best = { item: only, score: Math.max(96, check.score), exactBarcode: true };
        break;
      }

      for (const c of cards) {
        const scored = scoreCandidate(targetInfo, c.title, c.barcode, product.id);
        if (!best || scored.score > best.score) {
          best = { item: c, score: scored.score, exactBarcode: scored.exactBarcode };
        }
      }

      if (best && (best.exactBarcode || best.score >= 72)) break;
    }

    if (!best || (!best.exactBarcode && best.score < 62)) {
      return makeEmptyResult('careoutlet', 'not_found');
    }

    return {
      store: 'careoutlet',
      found: true,
      price: best.item.price,
      originalPrice: best.item.originalPrice,
      discountPct: calcDiscount(best.item.price, best.item.originalPrice),
      currency: 'SAR',
      title: best.item.title,
      url: best.item.url,
      imageUrl: best.item.imageUrl,
      inStock: best.item.inStock,
      stockQty: best.item.stockQty,
      matchMethod: best.exactBarcode ? 'barcode' : best.score >= 75 ? 'name_exact' : 'name_fuzzy',
      confidence: best.score,
      engine: 'Cheerio + Zid Stock Extractor',
      scrapedAt: new Date().toISOString(),
    };
  } catch (err) {
    return makeEmptyResult('careoutlet', 'error', err instanceof Error ? err.message : 'فشل الاتصال');
  }
}

// ---------------------------------------------------------------------------
// 3. NICE ONE (Nuxt 3 SSR __NUXT_DATA__ devalue decoder + JSON-LD fallback)
// ---------------------------------------------------------------------------
function resolveDevalue(pool: unknown[], rawVal: unknown, depth = 0): unknown {
  if (depth > 8) return undefined;
  if (typeof rawVal === 'number' && Number.isInteger(rawVal) && rawVal >= 0 && rawVal < pool.length) {
    const entry = pool[rawVal];
    if (Array.isArray(entry) && (entry[0] === 'ShallowReactive' || entry[0] === 'Reactive' || entry[0] === 'Ref')) {
      return resolveDevalue(pool, entry[1], depth + 1);
    }
    return entry;
  }
  return rawVal;
}

function parseNiceOneHtml(html: string): CandidateItem[] {
  const items: CandidateItem[] = [];
  const $ = cheerio.load(html);

  // Strategy A: Decode Nuxt 3 __NUXT_DATA__ to capture exact barcode/EAN + discount
  const nuxtRaw = $('#__NUXT_DATA__').html();
  if (nuxtRaw) {
    try {
      const pool = JSON.parse(nuxtRaw) as unknown[];
      if (Array.isArray(pool)) {
        for (const entry of pool) {
          if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
          const obj = entry as Record<string, unknown>;
          if (!('name' in obj) || !('url' in obj || 'seo_url' in obj)) continue;
          const hasPrice = 'priceWithoutCurrency' in obj || 'price' in obj || 'price_formated' in obj || 'special' in obj;
          if (!hasPrice) continue;

          const name = resolveDevalue(pool, obj.name);
          const rawUrl = resolveDevalue(pool, obj.url) || resolveDevalue(pool, obj.seo_url);
          if (typeof name !== 'string' || name.length < 4) continue;

          // Extract price & original price
          let price = parsePriceNumber(resolveDevalue(pool, obj.priceWithoutCurrency) as string | number);
          let origPrice = parsePriceNumber(resolveDevalue(pool, obj.originalPriceWithoutCurrency) as string | number);

          // Check special[] discount array if present
          const specials = resolveDevalue(pool, obj.special);
          if (Array.isArray(specials) && specials.length > 0) {
            const firstSpec = resolveDevalue(pool, specials[0]);
            if (firstSpec && typeof firstSpec === 'object' && !Array.isArray(firstSpec)) {
              const sObj = firstSpec as Record<string, unknown>;
              const sp = parsePriceNumber(resolveDevalue(pool, sObj.priceWithoutCurrency) as string | number);
              const op = parsePriceNumber(resolveDevalue(pool, sObj.originalPriceWithoutCurrency) as string | number);
              if (sp) price = sp;
              if (op) origPrice = op;
            }
          }

          if (!price) {
            price = parsePriceNumber(resolveDevalue(pool, obj.price_formated) as string);
          }
          if (!price) {
            price = parsePriceNumber(resolveDevalue(pool, obj.price) as string | number);
          }

          // Check barcode / ean / sku
          const sku = resolveDevalue(pool, obj.sku);
          const ean = resolveDevalue(pool, obj.ean) || resolveDevalue(pool, obj.barcode);
          let barcode: string | null = null;
          if (typeof ean === 'string' && /^\d{8,14}$/.test(ean.trim())) barcode = ean.trim();
          else if (typeof sku === 'string' && /^\d{8,14}$/.test(sku.trim())) barcode = sku.trim();

          // Fallback: scan scalar string fields on the object for an 8-14 digit EAN
          if (!barcode) {
            for (const v of Object.values(obj)) {
              const rv = resolveDevalue(pool, v);
              if (typeof rv === 'string' && /^\d{12,14}$/.test(rv.trim())) {
                barcode = rv.trim();
                break;
              }
            }
          }

          const rawImg = resolveDevalue(pool, obj.thumb) || resolveDevalue(pool, obj.image);
          const imageUrl = typeof rawImg === 'string' ? sanitizeExternalUrl(rawImg, 'https://niceonesa.com') : null;
          const url = typeof rawUrl === 'string' ? sanitizeExternalUrl(rawUrl.startsWith('http') ? rawUrl : `/ar/${rawUrl.replace(/^\/+/, '')}`, 'https://niceonesa.com') : null;

          const qtyVal = resolveDevalue(pool, obj.quantity);
          const inStockVal = resolveDevalue(pool, obj.in_stock);
          const stockQty = typeof qtyVal === 'number' ? qtyVal : null;
          const inStock = typeof inStockVal === 'boolean' ? inStockVal : stockQty !== null ? stockQty > 0 : true;

          if (price) {
            if (origPrice && origPrice <= price) origPrice = null;
            items.push({
              title: name.trim(),
              price,
              originalPrice: origPrice,
              url,
              imageUrl,
              inStock,
              stockQty,
              barcode,
            });
          }
        }
      }
    } catch {
      // Fallback to JSON-LD below
    }
  }

  // Strategy B: Schema.org JSON-LD ItemList
  $('script[type="application/ld+json"]').each((_, el) => {
    const raw = $(el).html();
    if (!raw) return;
    try {
      const json = JSON.parse(raw) as {
        '@type'?: string;
        itemListElement?: Array<{
          name?: string;
          image?: string;
          offers?: { price?: number | string; url?: string; availability?: string };
        }>;
      };
      if (json['@type'] === 'ItemList' && Array.isArray(json.itemListElement)) {
        for (const elItem of json.itemListElement) {
          const name = elItem.name?.trim();
          const price = parsePriceNumber(elItem.offers?.price);
          if (!name || !price) continue;
          items.push({
            title: name,
            price,
            originalPrice: null,
            url: sanitizeExternalUrl(elItem.offers?.url, 'https://niceonesa.com'),
            imageUrl: sanitizeExternalUrl(elItem.image, 'https://niceonesa.com'),
            inStock: !/OutOfStock/i.test(elItem.offers?.availability || ''),
            stockQty: null,
          });
        }
      }
    } catch {
      // Ignore malformed LD block
    }
  });

  // Merge duplicates preferring entries with barcode & originalPrice
  const byKey = new Map<string, CandidateItem>();
  for (const item of items) {
    const key = item.url || item.title;
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, item);
    } else if (
      (!prev.barcode && item.barcode) ||
      (!prev.originalPrice && item.originalPrice) ||
      (prev.price && item.price && item.price < prev.price && item.originalPrice)
    ) {
      byKey.set(key, {
        ...prev,
        ...item,
        barcode: item.barcode || prev.barcode,
        originalPrice: item.originalPrice || prev.originalPrice,
        imageUrl: item.imageUrl || prev.imageUrl,
      });
    }
  }
  return Array.from(byKey.values());
}

async function scrapeNiceOne(product: ProductItem): Promise<StorePriceResult> {
  const barcodeOnly = isBarcodeOnlyName(product);
  const targetInfo = analyzeProduct(barcodeOnly ? '' : product.name);
  // Note: Nice One search matches Arabic product names much more reliably than barcodes,
  // and exposes exact EAN barcode inside __NUXT_DATA__ for exact verification!
  const queries = barcodeOnly ? [product.id] : buildSearchQueries(product.name);

  try {
    let best: { item: CandidateItem; score: number; exactBarcode: boolean } | null = null;

    for (const q of queries) {
      const url = `https://niceonesa.com/ar/search?q=${encodeURIComponent(q)}`;
      const html = await fetchTextSafe(url, 6500);
      const candidates = parseNiceOneHtml(html);

      for (const c of candidates) {
        const scored = scoreCandidate(targetInfo, c.title, c.barcode, product.id);
        if (!best || scored.score > best.score) {
          best = { item: c, score: scored.score, exactBarcode: scored.exactBarcode };
        }
      }

      if (best && (best.exactBarcode || (!barcodeOnly && best.score >= 82))) break;
    }

    if (!best || (barcodeOnly ? !best.exactBarcode : !best.exactBarcode && best.score < 64)) {
      return makeEmptyResult('niceone', 'not_found');
    }

    return {
      store: 'niceone',
      found: true,
      price: best.item.price,
      originalPrice: best.item.originalPrice,
      discountPct: calcDiscount(best.item.price, best.item.originalPrice),
      currency: 'SAR',
      title: best.item.title,
      url: best.item.url,
      imageUrl: best.item.imageUrl,
      inStock: best.item.inStock,
      stockQty: best.item.stockQty,
      matchMethod: best.exactBarcode ? 'barcode' : best.score >= 76 ? 'name_exact' : 'name_fuzzy',
      confidence: best.score,
      engine: 'Nuxt __NUXT_DATA__ + JSON-LD',
      scrapedAt: new Date().toISOString(),
    };
  } catch (err) {
    return makeEmptyResult('niceone', 'error', err instanceof Error ? err.message : 'فشل الاتصال');
  }
}

// ---------------------------------------------------------------------------
// 4. NAHDI ONLINE (Dynamic Algolia Storefront Search Config — no hardcoded keys!)
// ---------------------------------------------------------------------------
interface AlgoliaConfig {
  appId: string;
  searchKey: string;
  fetchedAt: number;
}

let cachedNahdiConfig: AlgoliaConfig | null = null;
const CONFIG_TTL_MS = 1000 * 60 * 60 * 6; // 6 hours

async function resolveNahdiAlgoliaConfig(): Promise<AlgoliaConfig> {
  // Optional environment override
  const envAppId = process.env.NAHDI_ALGOLIA_APP_ID?.trim();
  const envKey = process.env.NAHDI_ALGOLIA_SEARCH_KEY?.trim();
  if (envAppId && envKey && /^[A-Z0-9]{8,16}$/i.test(envAppId) && /^[a-f0-9]{20,64}$/i.test(envKey)) {
    return { appId: envAppId, searchKey: envKey, fetchedAt: Date.now() };
  }

  if (cachedNahdiConfig && Date.now() - cachedNahdiConfig.fetchedAt < CONFIG_TTL_MS) {
    return cachedNahdiConfig;
  }

  const html = await fetchTextSafe('https://www.nahdionline.com/ar-sa/search?q=shampoo', 10000);
  const chunkMatches = [...html.matchAll(/src="(\/_next\/static\/chunks\/[^"]+\.js)"/g)].map((m) => m[1]);
  const prioritised = [
    ...chunkMatches.filter((c) => /slug|search|app|layout/.test(c)),
    ...chunkMatches.filter((c) => !/slug|search|app|layout/.test(c)),
  ].slice(0, 35);

  const limiter = pLimit(6);
  let found: AlgoliaConfig | null = null;

  await Promise.all(
    prioritised.map((chunkPath) =>
      limiter(async () => {
        if (found) return;
        try {
          const js = await fetchTextSafe(`https://www.nahdionline.com${chunkPath}`, 7000);
          if (!js.includes('prod_ar_products') && !js.includes('algolia')) return;
          const m = js.match(/["']([A-Z0-9]{10})["']\s*,\s*["']([a-f0-9]{32})["']/);
          if (m && m[1] && m[2]) {
            found = { appId: m[1], searchKey: m[2], fetchedAt: Date.now() };
          }
        } catch {
          // Skip failing chunk
        }
      })
    )
  );

  if (!found) {
    throw new Error('تعذر استخراج إعدادات البحث العلني من موقع النهدي');
  }

  cachedNahdiConfig = found;
  return found;
}

export async function warmScraperConfig(): Promise<void> {
  try {
    await resolveNahdiAlgoliaConfig();
  } catch {
    // Non-fatal; individual requests will retry
  }
}

interface AlgoliaHit {
  name?: string;
  sku?: string;
  url?: string;
  image_url?: string;
  in_stock?: boolean | number;
  price?: {
    SAR?: {
      default?: number;
      default_original_formated?: string;
      default_formated?: string;
    };
  };
}

async function scrapeNahdi(product: ProductItem): Promise<StorePriceResult> {
  const barcodeOnly = isBarcodeOnlyName(product);
  const targetInfo = analyzeProduct(barcodeOnly ? '' : product.name);
  const queries = barcodeOnly ? [product.id] : buildSearchQueries(product.name);

  try {
    const cfg = await resolveNahdiAlgoliaConfig();
    const algoliaHost = `${cfg.appId}-dsn.algolia.net`;
    const endpoint = `https://${algoliaHost}/1/indexes/prod_ar_products/query`;

    let best: { hit: AlgoliaHit; score: number } | null = null;

    for (const q of queries) {
      const text = await fetchTextSafe(
        endpoint,
        6000,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Algolia-Application-Id': cfg.appId,
            'X-Algolia-API-Key': cfg.searchKey,
          },
          body: JSON.stringify({ query: q, hitsPerPage: 8 }),
        },
        algoliaHost
      );
      const data = JSON.parse(text) as { hits?: AlgoliaHit[] };
      const hits = Array.isArray(data.hits) ? data.hits : [];

      for (const hit of hits) {
        if (!hit.name || !hit.price?.SAR?.default) continue;
        if (barcodeOnly) {
          const hitSku = String(hit.sku || '').replace(/\D/g, '');
          if (hitSku && hitSku === product.id.replace(/\D/g, '')) {
            best = { hit, score: 100 };
            break;
          }
          continue;
        }
        const scored = scoreCandidate(targetInfo, hit.name, null, product.id);
        if (!best || scored.score > best.score) {
          best = { hit, score: scored.score };
        }
      }

      if (best && best.score >= 76) break;
    }

    if (!best || best.score < 62) {
      return makeEmptyResult('nahdi', 'not_found');
    }

    const price = parsePriceNumber(best.hit.price?.SAR?.default);
    let origPrice = parsePriceNumber(best.hit.price?.SAR?.default_original_formated);
    if (origPrice && price && origPrice <= price) origPrice = null;

    const webUrl = best.hit.sku
      ? `https://www.nahdionline.com/ar-sa/pdp/${encodeURIComponent(best.hit.sku)}`
      : sanitizeExternalUrl(best.hit.url, 'https://www.nahdionline.com');

    return {
      store: 'nahdi',
      found: true,
      price,
      originalPrice: origPrice,
      discountPct: calcDiscount(price, origPrice),
      currency: 'SAR',
      title: best.hit.name || null,
      url: webUrl,
      imageUrl: sanitizeExternalUrl(best.hit.image_url, 'https://ecombe.nahdionline.com'),
      inStock: best.hit.in_stock === undefined ? true : Boolean(best.hit.in_stock),
      stockQty: null,
      matchMethod: best.score >= 76 ? 'name_exact' : 'name_fuzzy',
      confidence: best.score,
      engine: 'Algolia Index Storefront Engine',
      scrapedAt: new Date().toISOString(),
    };
  } catch (err) {
    return makeEmptyResult('nahdi', 'error', err instanceof Error ? err.message : 'فشل الاتصال');
  }
}

// ---------------------------------------------------------------------------
// Unified orchestrator
// ---------------------------------------------------------------------------
export async function scrapeStore(store: StoreKey, product: ProductItem): Promise<StorePriceResult> {
  switch (store) {
    case 'daralamirat':
      return scrapeDarAlAmirat(product);
    case 'niceone':
      return scrapeNiceOne(product);
    case 'nahdi':
      return scrapeNahdi(product);
    case 'careoutlet':
      return scrapeCareOutlet(product);
  }
}

export function buildProductRecord(
  productId: string,
  stores: Record<StoreKey, StorePriceResult>
): ProductPriceRecord {
  let lowestStore: StoreKey | null = null;
  let lowestPrice: number | null = null;
  let highestPrice: number | null = null;
  let availableCount = 0;

  for (const key of STORE_KEYS) {
    const r = stores[key];
    if (r?.found && r.price !== null && r.price > 0) {
      availableCount += 1;
      if (lowestPrice === null || r.price < lowestPrice) {
        lowestPrice = r.price;
        lowestStore = key;
      }
      if (highestPrice === null || r.price > highestPrice) {
        highestPrice = r.price;
      }
    }
  }

  return {
    productId,
    stores,
    lowestStore,
    lowestPrice,
    highestPrice,
    spread: lowestPrice !== null && highestPrice !== null ? Math.round((highestPrice - lowestPrice) * 100) / 100 : null,
    availableCount,
    updatedAt: new Date().toISOString(),
  };
}

export async function scrapeProductAllStores(
  product: ProductItem,
  stores: StoreKey[] = STORE_KEYS,
  existing?: ProductPriceRecord
): Promise<ProductPriceRecord> {
  const resultMap: Record<StoreKey, StorePriceResult> = {
    daralamirat: existing?.stores.daralamirat ?? makeEmptyResult('daralamirat', 'not_found'),
    niceone: existing?.stores.niceone ?? makeEmptyResult('niceone', 'not_found'),
    nahdi: existing?.stores.nahdi ?? makeEmptyResult('nahdi', 'not_found'),
    careoutlet: existing?.stores.careoutlet ?? makeEmptyResult('careoutlet', 'not_found'),
  };

  await Promise.all(
    stores.map(async (store) => {
      const fresh = await scrapeStore(store, product);
      const prev = existing?.stores[store];
      if (!fresh.found && fresh.matchMethod === 'error' && prev?.found && prev.price !== null) {
        resultMap[store] = prev;
      } else {
        resultMap[store] = fresh;
      }
    })
  );

  return buildProductRecord(product.id, resultMap);
}

export async function testAllStoresLive(): Promise<StoreTestResult[]> {
  const probeProduct: ProductItem = {
    id: '3610340673801',
    name: 'شامبو لوريال باريس جليكو جلوس 400 مل',
    brand: 'لوريال باريس',
    category: 'شامبو',
    size: '400مل',
  };

  return Promise.all(
    STORE_KEYS.map(async (store): Promise<StoreTestResult> => {
      const start = Date.now();
      const res = await scrapeStore(store, probeProduct);
      const latencyMs = Date.now() - start;
      return {
        store,
        ok: res.found && res.price !== null,
        status: res.found ? 200 : res.matchMethod === 'error' ? 502 : 404,
        latencyMs,
        sampleTitle: res.title,
        samplePrice: res.price,
        engineUsed: res.engine,
        message: res.found
          ? `تم استخراج السعر بنجاح (${res.matchMethod === 'barcode' ? 'باركود مطابق' : 'مطابقة اسم وحجم'})`
          : res.error || 'لم يتم العثور على المنتج التجريبي',
      };
    })
  );
}
