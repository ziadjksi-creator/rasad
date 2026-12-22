/**
 * Al-Dawaa and Whites (V2). Whites is searched by barcode. Al-Dawaa is searched by name, and the barcode
 * printed in the product's own page then proves (or refutes) the match; what was learnt is kept on the phone.
 */
import type { ProductItem, StoreKey, StorePriceResult } from '../src/types';
import { ownGet, ownSet } from '../../phone/storage';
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
    if (code) item = data.products?.find((x) => bare(x.attributes?.GTIN) === bare(product.id));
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

// --- Al-Dawaa -----------------------------------------------------------------------
const DAWAA = 'Al-Dawaa Name Search + Barcode Check';
const SITE = 'https://www.al-dawaa.com';
interface Card { code: string; name: string; image?: { url?: string } | null; offer?: { price?: { amount?: number } | null; was?: { amount?: number } | null; stock?: string } | null }
interface Found { href: string; card: Card }

/** Al-Dawaa product number -> barcode in its page ('' when the page has none). Never changes, so it is kept. */
let codes: Record<string, string> = {};
let byBarcode = new Map<string, string>();
let loaded: Promise<void> | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
const load = (): Promise<void> => (loaded ??= ownGet<string>('dawaa').then((t) => {
  if (t) codes = { ...JSON.parse(t), ...codes };
  byBarcode = new Map(Object.entries(codes).filter(([, g]) => g).map(([c, g]) => [bare(g), c]));
}).catch(() => undefined));
function learn(code: string, gtin: string): void {
  codes[code] = gtin;
  if (gtin) byBarcode.set(bare(gtin), code);
  timer ??= setTimeout(() => {
    timer = null;
    void ownSet('dawaa', JSON.stringify(codes)).catch(() => undefined);
  }, 1500);
}

/** The shop said no: respect it and leave it alone for a while, instead of asking for every product. */
const REST = 15 * 60 * 1000;
let refusals = 0;
let restUntil = 0;
const REFUSED = 'موقع الدواء رفض الطلب';
async function dawaaGet(url: string, headers: Record<string, string>, ms: number): Promise<string> {
  if (Date.now() < restUntil) throw new Error(REFUSED);
  try {
    const text = await get(url, headers, ms);
    refusals = 0;
    return text;
  } catch (e) {
    if (!/HTTP (401|403|429)/.test(String(e))) throw e;
    if (++refusals >= 2) {
      refusals = 0;
      restUntil = Date.now() + REST;
    }
    throw new Error(REFUSED);
  }
}

async function suggest(q: string): Promise<Found[]> {
  const d = JSON.parse(await dawaaGet(`${SITE}/api/search/suggest?lang=ar&q=${encodeURIComponent(q)}`, { Accept: 'application/json' }, 9000)) as { products?: Found[] };
  return (d.products || []).filter((p) => p?.card?.code && p.card.name && p.href?.startsWith('/ar/p/'));
}
async function gtinOf(p: Found): Promise<string | null> {
  if (p.card.code in codes) return codes[p.card.code];
  try {
    // The data half of the page: half its size
    const page = await dawaaGet(SITE + p.href, { RSC: '1' }, 12000);
    const gtin = page.match(/gtin[^0-9]{1,12}(\d{8,14})/)?.[1] ?? '';
    learn(p.card.code, gtin);
    return gtin;
  } catch {
    return null; // not learnt: asked again next time
  }
}
function priced(p: Found, matchMethod: StorePriceResult['matchMethod'], confidence: number): StorePriceResult {
  const price = money(p.card.offer?.price?.amount);
  if (!price) return empty('dawaa', DAWAA);
  const image = p.card.image?.url;
  return result('dawaa', DAWAA, {
    price, originalPrice: money(p.card.offer?.was?.amount), title: p.card.name.trim(), url: SITE + p.href,
    imageUrl: image?.startsWith('https://') ? image : null, matchMethod, confidence,
    inStock: p.card.offer?.stock === 'in' ? true : p.card.offer?.stock === 'out' ? false : null,
  });
}
/** Carton notes such as 24*350مل confuse the shop's search. */
const tidy = (n: string): string => n.replace(/\d+\s*[*×x]\s*(?=\d{2,})/gi, '').replace(/\s+[كخ]\s*\*\s*\d+/g, '').replace(/\.{2,}|…/g, ' ').replace(/[|&]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90);

/** `early`: what fast shops call this barcode. `late`: slower ones, asked only if still not found. */
export async function scrapeDawaa(product: ProductItem, early: Promise<string[]> = Promise.resolve([]), late: Promise<string[]> = Promise.resolve([])): Promise<StorePriceResult> {
  try {
    await load();
    const code = isCode(product.id) ? bare(product.id) : null;
    const known = code ? byBarcode.get(code) : undefined;
    if (known) {
      const hit = (await suggest(known)).find((p) => p.card.code === known);
      if (hit) return priced(hit, 'barcode', 100);
    }
    const own = !product.name || product.name === product.id || /^منتج\s*باركود/.test(product.name) ? [] : [product.name];
    const seen = new Map<string, Found>();
    const asked = new Set<string>();
    const names: string[] = [];
    const round = async (more: string[]): Promise<StorePriceResult | null> => {
      const fresh = [...new Set(more.map(tidy))].filter((n) => n.length > 5 && !asked.has(n)).slice(0, 2);
      if (!fresh.length) return null;
      fresh.forEach((n) => { asked.add(n); names.push(n); });
      for (const list of await Promise.all(fresh.map(suggest))) for (const p of list) seen.set(p.card.code, p);
      if (!code) return null;
      const targets = names.map((n) => analyzeProduct(n));
      const likely = [...seen.values()]
        .map((p) => ({ p, s: Math.max(...targets.map((t) => scoreCandidate(t, p.card.name).score)) }))
        .filter((x) => x.s >= 40 && !(codes[x.p.card.code] && bare(codes[x.p.card.code]) !== code))
        .sort((a, b) => b.s - a.s).slice(0, 3);
      for (const { p } of likely) if (bare(await gtinOf(p)) === code) return priced(p, 'barcode', 100);
      return null;
    };
    const sure = (await round([...(await early), ...own])) ?? (await round(await late));
    if (sure) return sure;
    // Nothing carries this barcode. A page without one can still match by name; one with another barcode is only a hint.
    const targets = names.map((n) => analyzeProduct(n));
    const best = [...seen.values()].map((p) => ({ p, s: targets.length ? Math.max(...targets.map((t) => scoreCandidate(t, p.card.name).score)) : 0 })).sort((a, b) => b.s - a.s)[0];
    if (!best || best.s < (code ? 76 : 62)) return empty('dawaa', DAWAA);
    const other = code && codes[best.p.card.code];
    return priced(best.p, !other && best.s >= 76 ? 'name_exact' : 'name_fuzzy', other ? Math.min(best.s, 74) : best.s);
  } catch (e) {
    return failed('dawaa', DAWAA, e);
  }
}
