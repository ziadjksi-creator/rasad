/**
 * Exact-barcode engines, adapted from the ScrapeGraph Studio project. The keys are the stores' own
 * public, search-only keys (their web pages send them to every visitor).
 */
import type { StoreKey, StorePriceResult } from '../../upstream/src/types';

const round = (n: number): number => Math.round(n * 100) / 100;

function result(store: StoreKey, engine: string, p: {
  title: string; price: number; original: number | null; url: string | null; image: string | null;
  inStock: boolean | null; qty: number | null;
}): StorePriceResult {
  const original = p.original && p.original > p.price + 0.01 ? round(p.original) : null;
  return {
    store, found: true, price: round(p.price), originalPrice: original,
    discountPct: original ? Math.round(((original - p.price) / original) * 100) : null,
    currency: 'SAR', title: p.title, url: p.url, imageUrl: p.image, inStock: p.inStock, stockQty: p.qty,
    matchMethod: 'barcode', confidence: 100, engine, scrapedAt: new Date().toISOString(),
  } as StorePriceResult;
}
const sameCode = (a: string, b: string): boolean => a.replace(/^0+/, '') === b.replace(/^0+/, '');

// --- Nice One: the whole catalogue (13k products) in a handful of requests -------------------------
const NICE = { app: 'E49BSRDT7I', key: 'cd880ab2b70d0c7d0dc6c334a106ccde', index: 'prod_products_data_web_replica' };
const NICE_TTL = 30 * 60 * 1000;
interface NiceHit {
  product_id: string | number; isbn?: string; barcodes?: string[]; inStock?: number; price?: number; actualPrice?: number;
  tax_class_id?: number; image?: string; productUrl?: string; ar?: { name?: string }; en?: { name?: string };
}
let nice: { at: number; byCode: Map<string, NiceHit> } | null = null;
let niceLoading: Promise<Map<string, NiceHit>> | null = null;

async function loadNice(): Promise<Map<string, NiceHit>> {
  const attrs = encodeURIComponent(JSON.stringify(['product_id', 'isbn', 'barcodes', 'inStock', 'price', 'actualPrice', 'tax_class_id', 'image', 'productUrl', 'ar.name']));
  const requests: { indexName: string; params: string }[] = [];
  for (let from = 0; from < 78000; from += 1300) {
    const range = encodeURIComponent(JSON.stringify([`product_id>=${from}`, `product_id<${from + 1300}`]));
    requests.push({ indexName: NICE.index, params: `query=&hitsPerPage=1000&attributesToHighlight=%5B%5D&numericFilters=${range}&attributesToRetrieve=${attrs}` });
  }
  const byCode = new Map<string, NiceHit>();
  const batches = Array.from({ length: Math.ceil(requests.length / 12) }, (_, i) => requests.slice(i * 12, i * 12 + 12));
  await Promise.all(
    batches.map(async (batch) => {
      const r = await fetch(`https://${NICE.app}-dsn.algolia.net/1/indexes/*/queries`, {
        method: 'POST',
        headers: { 'X-Algolia-Application-Id': NICE.app, 'X-Algolia-API-Key': NICE.key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ requests: batch }),
        signal: AbortSignal.timeout(30000),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const data = JSON.parse(await r.text()) as { results?: { hits?: NiceHit[] }[] };
      for (const res of data.results || []) {
        for (const h of res.hits || []) {
          for (const raw of [h.isbn, ...(Array.isArray(h.barcodes) ? h.barcodes : [])]) {
            for (const code of String(raw || '').split(/[,;\s]+/)) if (/^\d{8,14}$/.test(code)) byCode.set(code.replace(/^0+/, ''), h);
          }
        }
      }
    })
  );
  if (byCode.size < 1000) throw new Error('Nice One index looks empty');
  nice = { at: Date.now(), byCode };
  return byCode;
}

let niceRetryAt = 0;
async function niceone(barcode: string): Promise<StorePriceResult | null> {
  let index = nice && Date.now() - nice.at < NICE_TTL ? nice.byCode : null;
  if (!index) {
    if (Date.now() < niceRetryAt) return null;
    niceLoading ??= loadNice()
      .catch((e) => {
        niceRetryAt = Date.now() + 30_000;
        console.warn('[niceone] list not loaded:', e?.message);
        throw e;
      })
      .finally(() => (niceLoading = null));
    index = await niceLoading;
  }
  const h = index.get(barcode.replace(/^0+/, ''));
  const vat = h?.tax_class_id ? 1.15 : 1; // the index stores prices before VAT, the site shows them with it
  const sale = Number(h?.price || h?.actualPrice || 0) * vat;
  if (!h || !(sale > 0)) return null;
  const url = h.productUrl && /^https:\/\/([\w-]+\.)*niceonesa\.com\//.test(h.productUrl) ? h.productUrl : null;
  return result('niceone', 'Nice One Barcode Index', {
    title: String(h.ar?.name || '').replace(/\s+/g, ' ').trim() || `نايس ون ${barcode}`,
    price: sale, original: Number(h.actualPrice || 0) * vat,
    url: url || `https://niceonesa.com/ar/search?q=${encodeURIComponent(h.ar?.name || barcode)}`,
    image: h.image?.startsWith('https://') ? h.image : null,
    inStock: h.inStock === 1 ? true : null, // 0 is unreliable here: shown as in stock on the site
    qty: null,
  });
}

// --- Dar Al Amirat: the store's own search service, not behind the /ar/search rate limit --------------
interface DarHit {
  name?: string; lang?: string; skus?: unknown[]; price?: number; sale_price?: number; is_sale?: boolean;
  is_available?: boolean; stock_quantity?: number; url?: string; main_image?: string; images?: string[];
}
async function daralamirat(barcode: string): Promise<StorePriceResult | null> {
  const r = await fetch(
    `https://api.lableb.com/v2/projects/salla_1945128061/indices/index/search/default?q=${barcode}&apikey=jaLzW7576005--A-8-Us-kWgIHki2sYR7YC1S&limit=6`,
    { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(6000) }
  );
  if (!r.ok) return null;
  const data = JSON.parse(await r.text()) as { response?: { results?: DarHit[] } };
  const hits = (data.response?.results || []).filter((h) => (h.skus || []).some((s) => sameCode(String(s).trim(), barcode)));
  const h = hits.find((x) => x.lang === 'ar') || hits[0];
  const price = Number(h?.sale_price ?? h?.price ?? 0);
  if (!h || !(price > 0)) return null;
  const image = h.main_image || h.images?.[0] || '';
  return result('daralamirat', 'Dar Al Amirat Barcode Search', {
    title: String(h.name || '').replace(/\s+/g, ' ').trim() || `دار الأميرات ${barcode}`,
    price, original: h.is_sale ? Number(h.price || 0) : null,
    url: h.url?.startsWith('https://daralamirat.com.sa/') ? h.url.replace('/en/', '/ar/') : null,
    image: image.startsWith('https://') ? image : null,
    inStock: h.is_available === undefined ? null : h.is_available && (h.stock_quantity === undefined || h.stock_quantity > 0),
    qty: null,
  });
}

export const barcodeEngines: Partial<Record<string, (barcode: string) => Promise<StorePriceResult | null>>> = { niceone, daralamirat };
