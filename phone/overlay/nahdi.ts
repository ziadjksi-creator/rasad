/**
 * Smart Nahdi search (can be switched off in the app): the whole hair-care list is kept in memory and
 * matched on the phone, using the names other stores give for the barcode and the user's own choices.
 */
import * as upstream from 'studio:scrapers';
import type { ProductItem, StorePriceResult } from '../../upstream/src/types';
import { kvGet, kvSet } from '../storage';
import { NahdiIndex, type Candidate, type NahdiItem } from './nahdi-match';

type Review = { kind: 'doubt' | 'near'; name: string };
interface State { enabled: boolean; picks: Record<string, string>; review: Record<string, Review>; key: Key | null }
interface Key { app: string; key: string }
const NOT_SOLD = 'none';
let state: State = { enabled: true, picks: {}, review: {}, key: null };

export async function loadNahdi(): Promise<void> {
  const saved = await kvGet<Partial<State>>('nahdi').catch(() => undefined);
  if (saved) state = { ...state, ...saved };
}
let timer: ReturnType<typeof setTimeout> | null = null;
function save(now = false): Promise<void> | void {
  if (now) return kvSet('nahdi', state);
  timer ??= setTimeout(() => {
    timer = null;
    void kvSet('nahdi', state).catch((e) => console.error('nahdi settings not saved', e));
  }, 1000);
}
export const nahdiEnabled = (): boolean => state.enabled;

// --- the list ----------------------------------------------------------------
const SITE = 'https://www.nahdionline.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const FRESH = 30 * 60 * 1000;
const USABLE = 6 * 60 * 60 * 1000;
const FILTER = 'imf_department:"HAIR CARE" AND NOT imf_category:"ELECTRICAL HAIR TOOLS"';
const BANDS = [0, 15, 25, 35, 45, 60, 75, 90, 110, 140, 200, 100000];

const getText = async (url: string): Promise<string> => {
  const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'ar-SA,ar;q=0.9' }, signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.text();
};
/** The public search key their own pages send to every visitor. */
async function findKey(): Promise<Key> {
  const html = await getText(`${SITE}/ar-sa/search?query=shampoo`);
  const paths = [...new Set(html.match(/\/_next\/static\/chunks\/[^"'\\\s?]+\.js/g) || [])];
  paths.sort((a, b) => Number(/search|slug|layout|page/.test(b)) - Number(/search|slug|layout|page/.test(a)));
  let found: Key | null = null;
  const queue = paths.slice(0, 80);
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (!found && queue.length) {
      const js = await getText(SITE + queue.shift()).catch(() => '');
      const m = js.match(/["'`]([A-Z0-9]{10})["'`]\s*,\s*["'`]([a-f0-9]{32})["'`]/);
      if (m && /algolia|prod_ar_products/i.test(js)) found = { app: m[1], key: m[2] };
    }
  }));
  if (!found) throw new Error('تعذر فتح بحث النهدي');
  return found;
}

interface Hit { sku?: string; name?: string; price?: { SAR?: { default?: number; default_original_formated?: string } }; image_url?: string; max_qty?: number }
type Band = [number, number];
async function download(k: Key, index: string, fields: string[], bands: Band[]): Promise<Hit[]> {
  const requests = bands.map(([lo, hi]) => ({
    indexName: index,
    params: Object.entries({
      query: '', hitsPerPage: '1000', attributesToHighlight: '[]', attributesToRetrieve: JSON.stringify(fields),
      filters: `${FILTER} AND price.SAR.default >= ${lo} AND price.SAR.default < ${hi}`,
    }).map(([a, b]) => `${a}=${encodeURIComponent(b)}`).join('&'),
  }));
  const r = await fetch(`https://${k.app}-dsn.algolia.net/1/indexes/*/queries`, {
    method: 'POST',
    headers: { 'X-Algolia-Application-Id': k.app, 'X-Algolia-API-Key': k.key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ requests }),
    signal: AbortSignal.timeout(25000),
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const { results = [] } = JSON.parse(await r.text()) as { results?: { nbHits?: number; hits?: Hit[] }[] };
  const hits = results.flatMap((x) => x.hits || []);
  // One answer holds 1000 items at most: split the price bands that have more
  const full = bands.filter(([lo, hi], i) => (results[i]?.nbHits || 0) > (results[i]?.hits?.length || 0) && hi - lo > 0.5);
  if (full.length) hits.push(...(await download(k, index, fields, full.flatMap(([lo, hi]): Band[] => [[lo, (lo + hi) / 2], [(lo + hi) / 2, hi]]))));
  return hits;
}

let index: { at: number; ix: NahdiIndex } | null = null;
let loading: Promise<NahdiIndex> | null = null;
let retryAt = 0;

async function loadIndex(): Promise<NahdiIndex> {
  const bands = BANDS.slice(1).map((hi, i): Band => [BANDS[i], hi]);
  const both = (k: Key) => Promise.all([
    download(k, 'prod_ar_products', ['sku', 'name', 'price.SAR.default', 'price.SAR.default_original_formated', 'image_url', 'max_qty'], bands),
    download(k, 'prod_en_products', ['sku', 'name'], bands).catch(() => [] as Hit[]),
  ]);
  const known = state.key;
  const [ar, en] = await (known ? both(known) : Promise.reject(new Error('no key'))).catch(async () => {
    const k = await findKey();
    const got = await both(k);
    state.key = k;
    save();
    return got;
  });
  const english = new Map(en.map((h) => [String(h.sku), h.name || '']));
  const items = new Map<string, NahdiItem>();
  for (const h of ar) {
    const price = Number(h.price?.SAR?.default);
    if (!h.sku || !h.name || !(price > 0)) continue;
    const was = Number(String(h.price?.SAR?.default_original_formated || '').replace(/,/g, '').match(/\d+(?:\.\d+)?/)?.[0]);
    items.set(String(h.sku), {
      sku: String(h.sku), ar: h.name.trim(), en: english.get(String(h.sku)) || '', price, original: was > price ? was : null,
      img: h.image_url?.startsWith('https://') ? h.image_url : null, inStock: h.max_qty === undefined || Number(h.max_qty) > 0,
    });
  }
  if (items.size < 5) throw new Error('قائمة النهدي فارغة');
  // Usually only prices moved: keep the prepared names
  const old = index?.ix;
  if (old && old.items.length === items.size && old.items.every((o) => items.get(o.sku)?.ar === o.ar)) {
    for (const o of old.items) Object.assign(o, items.get(o.sku));
    index = { at: Date.now(), ix: old };
    return old;
  }
  const ix = await NahdiIndex.build([...items.values()], () => new Promise((r) => setTimeout(r)));
  index = { at: Date.now(), ix };
  return ix;
}
async function getIndex(): Promise<NahdiIndex | null> {
  if (index && Date.now() - index.at < FRESH) return index.ix;
  if (Date.now() >= retryAt) {
    loading ??= loadIndex()
      .catch((e) => {
        retryAt = Date.now() + 60_000;
        console.warn('[nahdi] list not loaded:', e?.message);
        throw e;
      })
      .finally(() => (loading = null));
    const ix = await loading.catch(() => null);
    if (ix) return ix;
  }
  return index && Date.now() - index.at < USABLE ? index.ix : null;
}
export const warmNahdi = async (): Promise<void> => void (state.enabled && (await getIndex()));

// --- one product --------------------------------------------------------------
const isPlaceholder = (p: ProductItem): boolean => !p.name?.trim() || p.name.trim() === p.id || /^منتج\s*باركود/.test(p.name.trim());

function toResult(it: NahdiItem, confidence: number, engine: string): StorePriceResult {
  return {
    store: 'nahdi', found: true, price: it.price, originalPrice: it.original,
    discountPct: it.original ? Math.round(((it.original - it.price) / it.original) * 100) : null,
    currency: 'SAR', title: it.ar, url: `${SITE}/ar-sa/pdp/${encodeURIComponent(it.sku)}`, imageUrl: it.img, inStock: it.inStock, stockQty: null,
    matchMethod: confidence >= 76 ? 'name_exact' : 'name_fuzzy', confidence, engine, scrapedAt: new Date().toISOString(),
  } as StorePriceResult;
}
const notFound = (): StorePriceResult => ({
  store: 'nahdi', found: false, price: null, originalPrice: null, discountPct: null, currency: 'SAR', title: null, url: null,
  imageUrl: null, inStock: null, stockQty: null, matchMethod: 'not_found', confidence: 0, engine: 'Nahdi Smart Match', scrapedAt: new Date().toISOString(),
}) as StorePriceResult;

/** `early`: names the fast stores have for this barcode; `late`: the slower ones, asked only when still unsure. */
export async function smartNahdi(product: ProductItem, early: Promise<string[]>, late: Promise<string[]>): Promise<StorePriceResult> {
  const ix = await getIndex();
  if (!ix) return upstream.scrapeStore('nahdi', product); // list not reachable: search their site as before
  const pick = state.picks[product.id];
  if (pick === NOT_SOLD) return notFound();
  if (pick) {
    const it = ix.bySku(pick);
    return it ? toResult(it, 100, 'Nahdi (اختيارك)') : notFound();
  }
  const own = isPlaceholder(product) ? null : product.name;
  let names = await early;
  let m = ix.match(own, names);
  if (m.verdict !== 'sure') {
    names = [...names, ...(await late)];
    m = ix.match(own, names);
  }
  if (m.best) {
    if (m.verdict === 'doubt') state.review[product.id] = { kind: 'doubt', name: own || names[0] || product.id };
    else delete state.review[product.id];
    save();
    return toResult(m.best.item, m.verdict === 'sure' ? m.best.score : Math.min(m.best.score, 74), 'Nahdi Smart Match');
  }
  const near = m.options[0];
  if (near && near.score >= 45 && near.sim >= 0.4) state.review[product.id] = { kind: 'near', name: own || names[0] || product.id };
  else delete state.review[product.id];
  save();
  // Baby, men's and body products are outside the hair list
  const name = own || names[0];
  if (name) {
    const site = await upstream.scrapeStore('nahdi', { ...product, name }).catch(() => null);
    const sku = site?.url?.split('/').pop() || '';
    if (site?.found && site.confidence >= 76 && !ix.bySku(sku)) return site;
  }
  return notFound();
}

// --- settings and the user's choices --------------------------------------------
interface Known { product: ProductItem | null; titles: string[]; price: StorePriceResult | null }
export async function nahdiApi(method: string, url: URL, body: any, known: (id: string) => Promise<Known>): Promise<unknown> {
  const status = () => ({
    enabled: state.enabled, picks: Object.keys(state.picks).length,
    items: index?.ix.items.length ?? 0, at: index?.at ?? null, loading: Boolean(loading),
    review: Object.entries(state.review).map(([id, r]) => ({ id, ...r })),
  });
  const route = `${method} ${url.pathname}`;
  if (route === 'GET /api/phone/nahdi') return status();
  if (route === 'POST /api/phone/nahdi') {
    state.enabled = body?.enabled !== false;
    await save(true);
    if (state.enabled) void getIndex();
    return status();
  }
  if (route === 'POST /api/phone/nahdi/pick') {
    const id = String(body?.id || '');
    if (body?.sku) state.picks[id] = String(body.sku);
    else delete state.picks[id];
    delete state.review[id];
    await save(true);
    return status();
  }
  if (route === 'GET /api/phone/nahdi/options') {
    const id = url.searchParams.get('id') || '';
    const q = (url.searchParams.get('q') || '').trim();
    const k = await known(id);
    const ix = await getIndex();
    if (!ix) throw new Error('تعذر تحميل قائمة النهدي، تأكد من الإنترنت');
    const own = k.product && !isPlaceholder(k.product) ? k.product.name : null;
    let list: Candidate[];
    if (q) list = ix.similar(q, 20, true).map(({ i, sim }) => ({ item: ix.items[i], sim, score: 0 }));
    else list = own || k.titles.length ? ix.match(own, k.titles).options : [];
    return { name: own || k.titles[0] || id, pick: state.picks[id] ?? null, current: k.price?.found ? k.price.title : null, options: list.map((c) => c.item) };
  }
  throw new Error('طلب غير معروف');
}
