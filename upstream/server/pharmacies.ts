/** Al-Dawaa and Whites (V2). Whites is searched by barcode; Al-Dawaa prices are typed by the user. */
import type { ProductItem, StoreKey, StorePriceResult } from '../src/types';
import { MANUAL, manualPrice } from '../../phone/manual';
import { analyzeProduct, scoreCandidate } from './matcher';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const get = async (url: string, headers: Record<string, string>, ms: number): Promise<string> => {
  const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'ar-sa', ...headers }, signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.text();
};
const isCode = (id: string): boolean => /^\d{8,14}$/.test(id);
const bare = (c: unknown): string => String(c ?? '').trim().replace(/^0+/, '');
const money = (v: unknown): number | null => {
  const n = Math.round(Number(v) * 100) / 100;
  return n > 0 ? n : null;
};

function result(store: StoreKey, engine: string, p: Partial<StorePriceResult> & { price: number }): StorePriceResult {
  const original = p.originalPrice && p.originalPrice > p.price + 0.01 ? p.originalPrice : null;
  return {
    store, found: true, currency: 'SAR', title: null, url: null, imageUrl: null, inStock: null, stockQty: null,
    matchMethod: 'barcode', confidence: 100, engine, scrapedAt: new Date().toISOString(), ...p,
    originalPrice: original, discountPct: original ? Math.round(((original - p.price) / original) * 100) : null,
  };
}
const empty = (store: StoreKey, engine: string, error?: string): StorePriceResult => ({
  store, found: false, price: null, originalPrice: null, discountPct: null, currency: 'SAR', title: null, url: null, imageUrl: null,
  inStock: null, stockQty: null, matchMethod: error ? 'error' : 'not_found', confidence: 0, engine, scrapedAt: new Date().toISOString(), ...(error ? { error } : {}),
});
const failed = (store: StoreKey, engine: string, e: unknown): StorePriceResult => empty(store, engine, e instanceof Error ? e.message : 'فشل الاتصال');

// --- Whites (Akinon) ---------------------------------------------------------------
const WHITES = 'Whites Barcode Search';
interface WhitesItem {
  name?: string; price?: string; retail_price?: string; absolute_url?: string; is_ready_to_basket?: boolean;
  attributes?: { GTIN?: string; Size?: string }; productimage_set?: { image?: string }[];
}
export async function scrapeWhites(product: ProductItem): Promise<StorePriceResult> {
  try {
    const code = isCode(product.id);
    const q = code ? product.id : product.name;
    const data = JSON.parse(await get(`https://www.whites.sa/api/client/list/?search_text=${encodeURIComponent(q)}`, { Accept: 'application/json' }, 9000)) as { products?: WhitesItem[] };
    const title = (x: WhitesItem): string => [x.name, x.attributes?.Size && !/\d\s*(?:مل|ml)/i.test(x.name || '') ? x.attributes.Size.replace(/\s*ML$/i, ' مل') : ''].filter(Boolean).join(' - ');
    let item: WhitesItem | undefined;
    let confidence = 100;
    // One product can carry several barcodes, comma separated
    if (code) item = data.products?.find((x) => String(x.attributes?.GTIN ?? '').split(/[,;\s]+/).some((g) => bare(g) === bare(product.id)));
    else {
      const target = analyzeProduct(product.name);
      const best = (data.products || []).map((x) => ({ x, s: scoreCandidate(target, title(x)).score })).sort((a, b) => b.s - a.s)[0];
      if (best && best.s >= 62) ({ x: item, s: confidence } = best);
    }
    const price = money(item?.price);
    if (!item || !price) return empty('whites', WHITES);
    const path = item.absolute_url?.startsWith('/') && !item.absolute_url.startsWith('//') ? item.absolute_url : null;
    const image = item.productimage_set?.[0]?.image;
    return result('whites', WHITES, {
      price, originalPrice: money(item.retail_price), title: title(item) || `وايتس ${product.id}`,
      url: path ? `https://www.whites.sa/ar-sa${path}` : null, imageUrl: image?.startsWith('https://') ? image : null,
      // The list never says how many are left, only when an item cannot be bought at all
      inStock: item.is_ready_to_basket === false ? false : null,
      matchMethod: code ? 'barcode' : confidence >= 76 ? 'name_exact' : 'name_fuzzy', confidence,
    });
  } catch (e) {
    return failed('whites', WHITES, e);
  }
}

// --- United Pharmacy (Magento + Algolia) --------------------------------------------
/** The shop's public search-only key, as its web page sends it to every visitor. It holds no barcodes. */
const UNITED = { app: 'Y1GOQ9DTV8', key: 'NGFkYzM5MDgzYjA0YmI2YzdlYjk4YjIwNDFjZjQzZTg2ZDQ4M2Q0ZGM5ZTVjYTgxYTNjZWRlMjllZDg0YTg3Y3RhZ0ZpbHRlcnM9', index: 'unitedpharmacy_livear_products', engine: 'United Multi-Name Search' };
interface UnitedHit { name?: string; url?: string; in_stock?: number; image_url?: string; price?: { SAR?: { default?: number; bv_default_original?: number } } }

/** The Arabic name often drops words that the page address keeps ("elvive-glyco-gloss-shampoo-400ml"). */
function spellings(x: UnitedHit): string[] {
  const slug = decodeURIComponent(x.url!).replace(/\/$/, '').split('/').pop()!.replace(/\.html$/, '').replace(/[-_]+/g, ' ').replace(/\bglyco\b/gi, 'glycolic').replace(/\s\d{1,2}$/, '');
  return /[a-z]{3}/i.test(slug) ? [x.name!, `${x.name} ${slug}`] : [x.name!];
}

/** `titles`: what other shops call this very barcode. Every name votes; the best supported product wins. */
export async function scrapeUnited(product: ProductItem, titles: Promise<string[]> = Promise.resolve([])): Promise<StorePriceResult> {
  try {
    const own = !product.name || product.name === product.id || /^منتج\s*باركود/.test(product.name) ? [] : [product.name];
    const names = [...new Set([...own, ...(await titles)].map(tidy))].filter((n) => n.length > 5).slice(0, 4);
    if (!names.length) return empty('united', UNITED.engine);
    const r = await fetch(`https://${UNITED.app}-dsn.algolia.net/1/indexes/*/queries`, {
      method: 'POST', headers: { 'X-Algolia-Application-Id': UNITED.app, 'X-Algolia-API-Key': UNITED.key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ requests: names.map((n) => ({
        indexName: UNITED.index,
        params: `query=${encodeURIComponent(n)}&hitsPerPage=10&removeWordsIfNoResults=allOptional&attributesToHighlight=%5B%5D&attributesToRetrieve=${encodeURIComponent('["name","url","in_stock","image_url","price"]')}`,
      })) }),
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const data = JSON.parse(await r.text()) as { results?: { hits?: UnitedHit[] }[] };
    const hits = new Map<string, UnitedHit>();
    for (const x of (data.results || []).flatMap((q) => q.hits || [])) if (x.name && x.url && money(x.price?.SAR?.default)) hits.set(x.url, x);
    const targets = names.map((n) => analyzeProduct(n));
    // A slightly different size (340 / 350) may be a new bottle or another item: shown, never as certain
    const size = targets.find((t) => t.sizeMl)?.sizeMl;
    const cap = (x: UnitedHit): number => { const c = analyzeProduct(x.name!).sizeMl; return size && c !== size ? 74 : 100; };
    const best = [...hits.values()].map((x) => ({ x, s: Math.min(cap(x), Math.max(...targets.flatMap((t) => spellings(x).map((n) => scoreCandidate(t, n).score)))) })).sort((a, b) => b.s - a.s)[0];
    if (!best || best.s < 62) return empty('united', UNITED.engine);
    const { x, s } = best;
    return result('united', UNITED.engine, {
      price: money(x.price!.SAR!.default)!, originalPrice: money(x.price!.SAR!.bv_default_original), title: x.name!.replace(/\s+/g, ' ').trim(),
      url: x.url!.startsWith('https://unitedpharmacy.sa/') ? x.url! : null, imageUrl: x.image_url?.startsWith('https://') ? x.image_url : null,
      inStock: x.in_stock === undefined ? null : x.in_stock === 1, matchMethod: s >= 76 ? 'name_exact' : 'name_fuzzy', confidence: s,
    });
  } catch (e) {
    return failed('united', UNITED.engine, e);
  }
}

// --- Al-Dawaa -----------------------------------------------------------------------
/**
 * Al-Dawaa's site turns programs away (a "prove you are human" page) and its robots.txt closes the search to
 * them, so the app does not ask it. The user opens the shop's own page and types the price he sees; it is kept
 * and compared like the others.
 */
export async function scrapeDawaa(product: ProductItem, named?: string): Promise<StorePriceResult> {
  const own = !product.name || /^منتج\s*باركود/.test(product.name) ? '' : product.name;
  const url = `https://www.al-dawaa.com/ar/search?q=${encodeURIComponent(tidy(own || named || product.id))}`;
  const typed = manualPrice(product.id);
  if (!typed) return { ...empty('dawaa', MANUAL), url };
  return result('dawaa', MANUAL, { price: typed.price, title: own || named || product.id, url, matchMethod: 'name_exact', scrapedAt: typed.at });
}
/** Carton notes such as 24*350مل confuse the shop's search. */
const tidy = (n: string): string => n.replace(/\d+\s*[*×x]\s*(?=\d{2,})/gi, '').replace(/\s+[كخ]\s*\*\s*\d+/g, '').replace(/\.{2,}|…/g, ' ').replace(/[|&]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90);
