/**
 * How each shop's whole catalogue is read. One entry per shop: what it sells, at what price, with which
 * barcodes. Every source is one the shop's own web page (or its published agent interface) uses.
 */
import type { StoreKey } from '../types';
import { algoliaInit, browse, byNumber, objects, readAll, type Index } from './algolia';
import { each, type Shop } from './http';

/** One product as a shop sells it. Short names: the phone keeps some 200,000 of these. */
export interface Item {
  /** the shop's own number */ i: string;
  /** name, Arabic when there is one */ n: string;
  /** its other name (English, or the words of its page address) */ a?: string;
  /** brand */ g?: string;
  /** price today, VAT included */ p: number;
  /** price before the discount */ o?: number;
  /** 1: cannot be bought now */ x?: 1;
  /** barcodes */ b?: string[];
  /** page address, after the part all its addresses share */ u?: string;
  /** picture, likewise */ m?: string;
  /** an offer on top of the price: "buy 2 for 1" */ f?: string;
}
/** What changes from day to day. No price: the shop dropped the product. */
export interface Price { i: string; p: number; o?: number; x?: 1; f?: string }
export interface Run {
  shop: Shop;
  /** where the last run stopped; null reads everything */ since: string | null;
  take(items: Item[]): void;
  /** has an English name been kept for this product? If not, it can follow later through `alias`. */
  known(id: string): boolean;
  alias(id: string, name: string): void;
  progress(share: number): void;
}
export interface Outcome {
  /** all of the shop was read: what was not seen is gone */ whole: boolean;
  expected: number;
  since?: string;
}
export interface Source { codes: boolean; parallel: number; page: string; image: string; read(run: Run): Promise<Outcome>;
  /** prices alone, for these products only: a thousand a request */ prices?(shop: Shop, ids: string[], take: (list: Price[]) => void, progress: (share: number) => void): Promise<void>;
  /** the same for a handful, where `prices` cannot */ ask?(shop: Shop, ids: string[], take: (list: Price[]) => void): Promise<void>;
  /** one barcode, asked of the shop itself: for a phone that has not read the shop yet */ find?(shop: Shop, code: string): Promise<Item | null>;
  /** many barcodes at once: a short list needs no catalogue. `take` gets the barcodes that were asked, and what carries them */ seek?(shop: Shop, codes: string[], take: (codes: string[], items: Item[]) => void, progress: (share: number) => void): Promise<void>;
  /** how many requests at a time for such small questions, when not `parallel` */ quick?: number }
/** Barcodes in parts, a request or more for each part. */
const inParts = async (codes: string[], size: number, n: number, one: (part: string[]) => Promise<Item[]>, take: (codes: string[], items: Item[]) => void, progress: (share: number) => void): Promise<void> => {
  const parts = Array.from({ length: Math.ceil(codes.length / size) }, (_, i) => codes.slice(i * size, (i + 1) * size));
  let done = 0;
  await each(parts, n, async (part) => { take(part, (await one(part)).filter(good)); progress(++done / parts.length); });
};
/** As written, and with the zero some shops put before twelve digits or leave out. */
const spellings = (codes: string[]): string[] => [...new Set(codes.flatMap((c) => { const bare = c.replace(/^0+/, ''); return bare.length === 13 ? [bare] : [c, bare, bare.padStart(13, '0')]; }))].filter(isCode);

const money = (v: unknown): number => {
  const n = Math.round(Number(typeof v === 'string' ? v.replace(/<[^>]*>/g, ' ').replace(/[^\d.]/g, '') : v) * 100) / 100;
  return n > 0 ? n : 0;
};
const arabicDigits = (s: string): string => s.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/٫/g, '.').replace(/٬/g, '');
const clean = (s: unknown): string => String(s ?? '').replace(/\s+/g, ' ').trim();
export const isCode = (s: string): boolean => /^\d{8,14}$/.test(s);
export const codesOf = (...raw: unknown[]): string[] => [...new Set(raw.flat().flatMap((r) => String(r ?? '').split(/[,;|\s]+/)).filter(isCode))];
const after = (base: string, s: unknown): string | undefined => {
  const v = clean(s);
  return !v ? undefined : v.startsWith(base) ? v.slice(base.length) : /^https:\/\//.test(v) ? v : undefined;
};
/** Drops empty fields, and a "before" price that is not higher. */
function item(x: Item): Item {
  const out: Item = { i: x.i, n: x.n, p: x.p };
  if (x.a && x.a !== x.n) out.a = x.a;
  if (x.g) out.g = x.g;
  if (x.o && x.o > x.p + 0.01) out.o = x.o;
  if (x.x) out.x = 1;
  if (x.b?.length) out.b = x.b;
  if (x.u) out.u = x.u;
  if (x.m) out.m = x.m;
  if (x.f) out.f = x.f;
  return out;
}
const asPrice = (i: string, p: number, o: number, x: boolean, f?: string): Price => ({ i, p, ...(o > p + 0.01 ? { o } : {}), ...(x ? { x: 1 } : {}), ...(f ? { f } : {}) });
/** `one` reads the price fields of a shop's own record. */
const byObjects = <T extends { objectID: string }>(a: Index, fields: string[], one: (h: T) => Price): Source['prices'] => async (shop, ids, take, progress) => {
  await byNumber<T>(shop, a, ids, fields, (asked, got) => take(asked.map((i, k) => (got[k] ? one(got[k]!) : { i, p: 0 }))), progress);
};
const good = (x: Item): boolean => Boolean(x.i && x.n && x.p > 0);

// --- Nice One ---------------------------------------------------------------------------------------
const NICE: Index = { app: 'E49BSRDT7I', key: 'cd880ab2b70d0c7d0dc6c334a106ccde', index: 'prod_products_data_web_replica' };
interface NiceHit { product_id: number; isbn?: string; barcodes?: string[]; price?: number; actualPrice?: number; tax_class_id?: number; image?: string; productUrl?: string; brand?: string; ar?: { name?: string }; en?: { name?: string } }
const nice: Source = {
  codes: true, parallel: 4, page: 'https://niceonesa.com/ar/', image: 'https://d1aq4ubbxe020v.cloudfront.net/image/product/',
  async read({ shop, take, progress }) {
    // Its products are numbered: windows of numbers, never more than 1,000 wide in products
    const r = await readAll<NiceHit>(shop, NICE, {
      by: 'product_id', cap: 1000, ladder: [0, ...Array.from({ length: 60 }, (_, i) => (i + 1) * 1300), 1e7],
      fields: ['product_id', 'isbn', 'barcodes', 'price', 'actualPrice', 'tax_class_id', 'image', 'productUrl', 'brand', 'ar.name', 'en.name'],
    }, (hits) => take(hits.map((h) => {
      const vat = h.tax_class_id ? 1.15 : 1; // the index holds prices before VAT, the site shows them with it
      return item({ i: String(h.product_id), n: clean(h.ar?.name || h.en?.name), a: clean(h.en?.name), g: clean(h.brand), p: money((h.price || h.actualPrice || 0) * vat), o: money((h.actualPrice || 0) * vat),
        b: codesOf(h.isbn, h.barcodes || []), u: after('https://niceonesa.com/ar/', h.productUrl), m: after('https://d1aq4ubbxe020v.cloudfront.net/image/product/', h.image?.split('?')[0]) });
    }).filter(good)), progress);
    return { whole: true, expected: r.expected };
  },
  prices: byObjects<NiceHit & { objectID: string }>(NICE, ['price', 'actualPrice', 'tax_class_id'], (h) => {
    const vat = h.tax_class_id ? 1.15 : 1;
    return asPrice(h.objectID, money((h.price || h.actualPrice || 0) * vat), money((h.actualPrice || 0) * vat), false);
  }),
};

// --- Dar Al Amirat (Salla, search by Lableb) ---------------------------------------------------------
interface DarHit { id: string; name?: string; brand?: string; skus?: unknown[]; price?: number; sale_price?: number; is_sale?: boolean; is_available?: boolean; stock_quantity?: number; status?: string; url?: string; main_image?: string; updated_at?: string }
const DAR = 'https://api.lableb.com/v2/projects/salla_1945128061/indices/index/search/default?apikey=jaLzW7576005--A-8-Us-kWgIHki2sYR7YC1S&q=*';
const darPrice = (h: DarHit): number => money(h.sale_price) || money(h.price);
/** Its page goes by the status alone: "sale" can be bought even with nothing counted in stock (9 of 9 pages, December 2026). */
const darOut = (h: DarHit): boolean => (h.status ? h.status !== 'sale' : h.is_available === false);
const darItem = (h: DarHit): Item => item({
  i: String(h.id).replace(/_\w+$/, ''), n: clean(h.name), g: clean(h.brand).split(' - ')[0], p: darPrice(h), o: money(h.price), x: darOut(h) ? 1 : undefined,
  b: codesOf(h.skus || []), u: after('https://daralamirat.com.sa/ar/', h.url), m: after('https://cdn.salla.sa/onqKZz/', h.main_image) });
const darAsk = async (shop: Shop, filter: string, limit = 4): Promise<DarHit[]> =>
  (await shop.json<{ response?: { results?: DarHit[] } }>(`${DAR}&limit=${limit}&filter=${filter}`, { headers: { Accept: 'application/json' } }, limit > 4 ? 20_000 : 8000)).response?.results ?? [];
const sameCode = (b: string[] | undefined, code: string): boolean => Boolean(b?.some((x) => x.replace(/^0+/, '') === code.replace(/^0+/, '')));
const dar: Source = {
  codes: true, parallel: 4, page: 'https://daralamirat.com.sa/ar/', image: 'https://cdn.salla.sa/onqKZz/',
  async read({ shop, since, take, progress }) {
    const page = async (skip: number): Promise<{ hits: DarHit[]; found: number }> => {
      const d = await shop.json<{ response?: { results?: DarHit[]; found_documents?: number } }>(`${DAR}&limit=100&filter=lang:ar&sort=updated_at%20desc&skip=${skip}`, { headers: { Accept: 'application/json' } }, 30_000);
      const hits = d.response?.results || [];
      take(hits.map(darItem).filter(good));
      return { hits, found: d.response?.found_documents ?? 0 };
    };
    // Newest change first: a daily run stops where yesterday's began (an hour earlier, to be sure)
    const first = await page(0);
    const newest = first.hits[0]?.updated_at;
    const stop = since ? new Date(Date.parse(since) - 3600_000).toISOString() : null;
    const reached = (h: DarHit[]): boolean => Boolean(stop && h.length && (h[h.length - 1].updated_at || '') < stop.slice(0, 19));
    const total = Math.ceil(first.found / 100);
    let met = reached(first.hits) || first.hits.length < 100;
    let done = 1;
    for (let from = 1; from < total && !met; from += 8) {
      await each(Array.from({ length: Math.min(8, total - from) }, (_, i) => from + i), shop.parallel, async (n) => {
        const { hits } = await page(n * 100);
        if (reached(hits)) met = true;
        progress(Math.min(1, ++done / total));
      });
    }
    return { whole: !stop, expected: stop ? 0 : first.found, since: newest };
  },
  async ask(shop, ids, take) {
    await each(Array.from({ length: Math.ceil(ids.length / 50) }, (_, n) => ids.slice(n * 50, n * 50 + 50)), 4, async (part) => {
      const got = new Map((await darAsk(shop, encodeURIComponent(`id:(${part.map((i) => `${i}_ar`).join(' ')})`), 100)).map((h) => [String(h.id), h]));
      take(part.map((i) => { const h = got.get(`${i}_ar`); return h ? asPrice(i, darPrice(h), money(h.price), darOut(h)) : { i, p: 0 }; }));
    });
  },
  seek: (shop, codes, take, progress) => inParts(codes, 25, 4, async (part) => (await darAsk(shop, `${encodeURIComponent(`skus:(${spellings(part).join(' ')})`)}&filter=lang:ar`, 100)).map(darItem), take, progress),
  async find(shop, code) {
    const h = (await darAsk(shop, `skus:${code}`)).find((x) => String(x.id).endsWith('_ar'));
    const x = h && darItem(h);
    return x && good(x) && sameCode(x.b, code) ? x : null;
  },
};

// --- Al-Nahdi ---------------------------------------------------------------------------------------
export const NAHDI: Index = { app: 'H9X4IH7M99', key: '2bbce1340a1cab2ccebe0307b1310881', index: 'prod_ar_products' };
interface MagentoHit { objectID: string; hidden_item?: string; offer_label?: string; offer_start_date?: string; offer_end_date?: string; name?: string; sku?: string; manufacturer?: string; brand?: string; url?: string; image_url?: string; in_stock?: number; name_locally_en?: string; price?: { SAR?: { default?: number; default_original_formated?: string; bv_default_original?: number } } }
const nahdi: Source = {
  codes: false, parallel: 4, page: 'https://www.nahdionline.com/ar-sa/pdp/', image: 'https://ecombe.nahdionline.com/media/catalog/product/',
  async read({ shop, take, progress, known, alias }) {
    let expected = 0;
    const todo: string[] = [];
    // Two halves of one shop. "OOS" does not mean what it says: 37 of 37 such pages offered the product for sale
    for (const [k, facet] of [[0, 'Regular'], [1, 'OOS']] as const) {
      const r = await readAll<MagentoHit>(shop, NAHDI, { by: 'price.SAR.default', cap: 4000, filters: `hidden_item:${facet}`, fields: ['name', 'sku', 'price', 'manufacturer', 'image_url'] }, (hits) => take(hits.map((h) => item({
        i: h.objectID, n: clean(h.name), g: clean(h.manufacturer), p: money(h.price?.SAR?.default), o: money(h.price?.SAR?.default_original_formated),
        u: String(h.sku), m: after('https://ecombe.nahdionline.com/media/catalog/product/', h.image_url?.split('?')[0]),
      })).filter((x) => good(x) && (known(x.i) || todo.push(x.i)))), (s) => progress((k + s) * 0.45));
      expected += r.expected;
    }
    // The English name is in a second index under the same number: asked once for each product
    await byNumber<MagentoHit>(shop, { ...NAHDI, index: 'prod_en_products' }, todo, ['name'], (ids, got) => {
      got.forEach((h, k) => h?.name && alias(ids[k], clean(h.name)));
    }, (s) => progress(0.9 + s * 0.1));
    return { whole: true, expected };
  },
  prices: byObjects<MagentoHit>(NAHDI, ['price'], (h) => asPrice(h.objectID, money(h.price?.SAR?.default), money(h.price?.SAR?.default_original_formated), false)),
};

// --- United Pharmacy --------------------------------------------------------------------------------
export const UNITED: Index = { app: 'Y1GOQ9DTV8', key: 'NGFkYzM5MDgzYjA0YmI2YzdlYjk4YjIwNDFjZjQzZTg2ZDQ4M2Q0ZGM5ZTVjYTgxYTNjZWRlMjllZDg0YTg3Y3RhZ0ZpbHRlcnM9', index: 'unitedpharmacy_livear_products' };
const slug = (u: unknown): string => {
  try { return decodeURIComponent(String(u ?? '')).replace(/\/$/, '').split('/').pop()!.replace(/\.html$/, '').replace(/[-_]+/g, ' '); } catch { return ''; }
};
/** "2025-12-04 00:00:00" to "2025-12-24 23:59:00", Riyadh time */
const offerNow = (h: MagentoHit): string | undefined => {
  const at = (t?: string): number => Date.parse(`${(t || '').replace(' ', 'T')}+03:00`);
  const label = clean(h.offer_label);
  return label && !(at(h.offer_start_date) > Date.now()) && !(at(h.offer_end_date) < Date.now()) ? label.slice(0, 60) : undefined;
};
const UNITED_PRICE = ['price', 'in_stock', 'offer_label', 'offer_start_date', 'offer_end_date'];
const before = (h: MagentoHit): number => money(h.price?.SAR?.bv_default_original ?? arabicDigits(h.price?.SAR?.default_original_formated || ''));
const united: Source = {
  codes: false, parallel: 4, page: 'https://unitedpharmacy.sa/ar/', image: 'https://imagenew.unitedpharmacy.sa/live/media/catalog/product/',
  async read({ shop, take, progress }) {
    const r = await readAll<MagentoHit>(shop, UNITED, { by: 'price.SAR.default', cap: 1000, fields: ['name', 'url', 'brand', 'image_url', 'name_locally_en', ...UNITED_PRICE] }, (hits) => take(hits.map((h) => item({
      i: h.objectID, n: clean(h.name), a: clean([h.name_locally_en, slug(h.url)].filter(Boolean).join(' | ')), g: clean(h.brand), p: money(h.price?.SAR?.default), o: before(h), f: offerNow(h),
      x: h.in_stock === 0 ? 1 : undefined, u: after('https://unitedpharmacy.sa/ar/', h.url), m: after('https://imagenew.unitedpharmacy.sa/live/media/catalog/product/', h.image_url?.split('?')[0]),
    })).filter(good)), progress);
    return { whole: true, expected: r.expected };
  },
  prices: byObjects<MagentoHit>(UNITED, UNITED_PRICE, (h) => asPrice(h.objectID, money(h.price?.SAR?.default), before(h), h.in_stock === 0, offerNow(h))),
};

// --- Whites -----------------------------------------------------------------------------------------
export const WHITES: Index = { app: 'AHYKO0TELX', key: 'b0bbe4982fcf187041bf7bfb53afbfb1', index: 'whites_extensions_prod' };
interface WhitesHit { objectID?: string; id?: string; sku?: string; title?: string; title_ar?: string; brand?: string; price?: string; sale_price?: string; gtin?: string; image_link?: string }
const WHITES_FIELDS = ['id', 'sku', 'title', 'title_ar', 'brand', 'price', 'sale_price', 'gtin', 'image_link'];
const whitesItem = (h: WhitesHit): Item => {
  const b = codesOf(h.gtin);
  return item({ i: String(h.objectID || h.sku || h.id), n: clean(h.title_ar || h.title), a: clean(h.title), g: clean(h.brand), p: money(h.sale_price) || money(h.price), o: money(h.price), b,
    u: b[b.length - 1] ?? encodeURIComponent(clean(h.title_ar || h.title)), m: after('https://cd3c14-whites.akinoncloudcdn.com/products/', h.image_link) });
};
const whites: Source = {
  codes: true, parallel: 1, page: 'https://www.whites.sa/ar-sa/list/?search_text=', image: 'https://cd3c14-whites.akinoncloudcdn.com/products/',
  async read({ shop, take, progress }) {
    const r = await browse<WhitesHit>(shop, WHITES, WHITES_FIELDS, (hits) => take(hits.map(whitesItem).filter(good)), progress);
    return { whole: true, expected: r.expected };
  },
  prices: byObjects<WhitesHit & { objectID: string }>(WHITES, ['price', 'sale_price'], (h) => asPrice(h.objectID, money(h.sale_price) || money(h.price), money(h.price), false)),
  async find(shop, code) {
    const d = await shop.json<{ hits?: WhitesHit[] }>(`https://${WHITES.app.toLowerCase()}-dsn.algolia.net/1/indexes/${WHITES.index}/query`, algoliaInit(WHITES, { query: code, hitsPerPage: 5, typoTolerance: false, attributesToRetrieve: WHITES_FIELDS, attributesToHighlight: [] }), 8000);
    return (d.hits || []).map(whitesItem).find((x) => good(x) && sameCode(x.b, code)) ?? null;
  },
  seek: (shop, codes, take, progress) => inParts(codes, 16, 4, async (part) => { // fifty questions a request at most, and a barcode may be written three ways
    const d = await shop.json<{ results?: { hits?: WhitesHit[] }[] }>(`https://${WHITES.app.toLowerCase()}-dsn.algolia.net/1/indexes/*/queries`, algoliaInit(WHITES, { requests: spellings(part).map((query) => ({ indexName: WHITES.index, query, hitsPerPage: 5, typoTolerance: false, attributesToRetrieve: WHITES_FIELDS, attributesToHighlight: [] })) }), 20_000);
    return (d.results || []).flatMap((r) => (r.hits || []).map(whitesItem));
  }, take, progress),
};

// --- Care Outlet (Zid): its published interface for shopping agents, https://ucp.dev -----------------
export const AGENT = 'https://raw.githubusercontent.com/ziadjksi-creator/rasad/refs/heads/v2/agent.json';
const UCP = 'https://care-outlet.com/api/v1/ucp/catalog';
export const CARE = `${UCP}/search`;
export interface UcpProduct { id: string; handle?: string; title?: string; url?: string; brand?: { name?: string }; media?: { url?: string }[]; variants?: { id: string; sku?: string; title?: string; price?: { amount?: number }; list_price?: { amount?: number }; availability?: { available?: boolean } }[] }
interface UcpAnswer { products?: UcpProduct[]; pagination?: { has_next_page?: boolean; cursor?: string; total_count?: number }; next_cursor?: string }
export const ucpInit = (body: unknown): RequestInit => ({ method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'UCP-Agent': `profile="${AGENT}"` }, body: JSON.stringify(body) });
/** One product of a UCP catalogue as the shop's own pages show it: `page` and `image` start its addresses. */
const ucpItems = (list: UcpProduct[], page: string, image: string, brand: boolean, trim: (u: string) => string = (u) => u): Item[] => list.flatMap((p) => (p.variants || []).map((v) => item({
  i: v.id, n: clean((p.variants || []).length > 1 && v.title && !clean(p.title).includes(clean(v.title)) ? `${p.title} ${v.title}` : p.title), g: brand ? clean(p.brand?.name) : undefined, p: money((v.price?.amount ?? 0) / 100), o: money((v.list_price?.amount ?? 0) / 100),
  x: v.availability?.available === false ? 1 : undefined, b: codesOf(v.sku), u: p.handle ? encodeURIComponent(p.handle) : after(page, p.url?.split('?')[0]), m: after(image, trim(p.media?.[0]?.url ?? '')),
}))).filter(good);
export const careItems = (list: UcpProduct[]): Item[] => ucpItems(list, 'https://care-outlet.com/products/', 'https://media.zid.store/', false, (u) => u.replace(/^https:\/\/img\.zid\.store\/img\/[^/]*\//, ''));
const care: Source = {
  codes: true, parallel: 4, page: 'https://care-outlet.com/products/', image: 'https://media.zid.store/',
  async read({ shop, take, progress }) {
    const ask = (min: number, max: number, cursor?: string): Promise<UcpAnswer> => shop.json<UcpAnswer>(CARE, ucpInit({ filters: { price: { min, max } }, pagination: { limit: 100, ...(cursor ? { cursor } : {}) } }), 45_000);
    const ladder = [0, 500, 1000, 1500, 2000, 3000, 5000, 10000, 100000000];
    const jobs: { min: number; max: number; page: number }[] = [];
    let expected = 0;
    let done = 0;
    await each(ladder.slice(0, -1).map((min, i) => ({ min, max: ladder[i + 1] - 1 })), shop.parallel, async ({ min, max }) => {
      const d = await ask(min, max);
      take(careItems(d.products || []));
      const n = d.pagination?.total_count ?? 0;
      expected += n;
      done++;
      for (let page = 2; page <= Math.ceil(n / 100); page++) jobs.push({ min, max, page });
    });
    const total = done + jobs.length;
    await each(jobs, shop.parallel, async (j) => {
      take(careItems((await ask(j.min, j.max, String(j.page))).products || []));
      progress(++done / total);
    });
    return { whole: true, expected };
  },
  async ask(shop, ids, take) {
    // Ten a request is what the shop allows here
    await each(Array.from({ length: Math.ceil(ids.length / 10) }, (_, i) => ids.slice(i * 10, i * 10 + 10)), 3, async (part) => {
      const got = new Map(careItems((await shop.json<UcpAnswer>(`${UCP}/lookup`, ucpInit({ ids: part }), 20_000)).products || []).map((x) => [x.i, x]));
      take(part.map((i) => { const x = got.get(i); return x ? asPrice(i, x.p, x.o ?? 0, Boolean(x.x)) : { i, p: 0 }; }));
    });
  },
  async find(shop, code) {
    return careItems((await shop.json<UcpAnswer>(CARE, ucpInit({ query: code, pagination: { limit: 5 } }), 9000)).products || []).find((x) => sameCode(x.b, code)) ?? null;
  },
  quick: 8,
  seek: (shop, codes, take, progress) => inParts(codes, 1, 8, async ([code]) => careItems((await shop.json<UcpAnswer>(CARE, ucpInit({ query: code, pagination: { limit: 5 } }), 15_000)).products || []), take, progress),
};

// --- Bader International (Salla): the same kind of interface for shopping agents, published by the shop ----
// https://bader-intl.com/agents.md: fifteen products a page, the next page by the cursor of the one before
export const BADER = 'https://bader-intl.com/_app/ucp/catalog';
const BADER_PAGE = 'https://bader-intl.com/ar/';
const BADER_IMAGE = 'https://cdn.salla.sa/Rvrqw/';
export const baderItems = (list: UcpProduct[]): Item[] => ucpItems(list, BADER_PAGE, BADER_IMAGE, true);
const baderAsk = async (shop: Shop, body: unknown, timeout = 20_000): Promise<UcpAnswer> => shop.json<UcpAnswer>(`${BADER}/search`, ucpInit(body), timeout);
const bader: Source = {
  codes: true, parallel: 1, page: BADER_PAGE, image: BADER_IMAGE,
  async read({ shop, take, progress }) {
    let cursor: string | undefined;
    let pages = 0;
    const seen = new Set<string>();
    do {
      const d = await baderAsk(shop, cursor ? { pagination: { cursor } } : {}, 45_000);
      const list = d.products || [];
      // A cursor that gives back what was already read would go round for ever
      if (!list.length || list.every((p) => seen.has(p.id))) break;
      list.forEach((p) => seen.add(p.id));
      take(baderItems(list));
      cursor = d.next_cursor || d.pagination?.cursor;
      // About 4,000 products: some 270 pages
      progress(Math.min(0.99, ++pages / 280));
    } while (cursor && pages < 3000);
    return { whole: !cursor, expected: seen.size };
  },
  async ask(shop, ids, take) {
    await each(Array.from({ length: Math.ceil(ids.length / 10) }, (_, i) => ids.slice(i * 10, i * 10 + 10)), 2, async (part) => {
      const got = new Map(baderItems((await shop.json<UcpAnswer>(`${BADER}/lookup`, ucpInit({ ids: part }), 20_000)).products || []).map((x) => [x.i, x]));
      take(part.map((i) => { const x = got.get(i); return x ? asPrice(i, x.p, x.o ?? 0, Boolean(x.x)) : { i, p: 0 }; }));
    });
  },
  async find(shop, code) {
    return baderItems((await baderAsk(shop, { query: code, pagination: { limit: 5 } }, 9000)).products || []).find((x) => sameCode(x.b, code)) ?? null;
  },
  quick: 3,
  seek: (shop, codes, take, progress) => inParts(codes, 1, 3, async ([code]) => baderItems((await baderAsk(shop, { query: code, pagination: { limit: 5 } }, 15_000)).products || []), take, progress),
};

// --- Lemon Pharmacy ---------------------------------------------------------------------------------
export const LEMON: Index = { app: 'ZEU2NEOJN8', key: '0d3928c0f3a533082e5daf03872349e2', index: 'products2024' };
interface LemonHit { product_id?: string; objectID?: string; name_ar?: string; 'name_en-gb'?: string; manufacturer?: string; price_SAR?: string; special_SAR?: string; image?: string }
const lemon: Source = {
  codes: false, parallel: 3, page: 'https://lemon.sa/index.php?route=product/product&product_id=', image: 'https://lemon.sa/image/cache/catalog/',
  async read({ shop, take, progress }) {
    // Its products are numbered from 1; how many there are is asked first
    const head = await shop.json<{ nbHits?: number }>(`https://${LEMON.app.toLowerCase()}-dsn.algolia.net/1/indexes/${LEMON.index}/query`, algoliaInit(LEMON, { query: '', hitsPerPage: 0 }));
    const expected = head.nbHits ?? 0;
    let got = 0;
    let empty = 0;
    for (let from = 1; empty < 3 && from < 200_000; from += 3000) {
      const found: LemonHit[] = [];
      await each([0, 1000, 2000], shop.parallel, async (d) => {
        found.push(...await objects<LemonHit>(shop, LEMON, Array.from({ length: 1000 }, (_, k) => from + d + k), ['product_id', 'name_ar', 'name_en-gb', 'manufacturer', 'price_SAR', 'special_SAR', 'image']));
      });
      got += found.length;
      empty = found.length ? 0 : empty + 1;
      take(found.map((h) => item({ i: String(h.objectID || h.product_id), n: clean(h.name_ar || h['name_en-gb']), a: clean(h['name_en-gb']), g: clean(h.manufacturer), p: money(h.special_SAR) || money(h.price_SAR), o: money(h.price_SAR),
        u: String(h.objectID || h.product_id), m: after('https://lemon.sa/image/cache/catalog/', h.image) })).filter(good));
      progress(Math.min(1, got / Math.max(1, expected)));
      if (got >= expected) break;
    }
    return { whole: true, expected };
  },
  prices: byObjects<LemonHit & { objectID: string }>(LEMON, ['price_SAR', 'special_SAR'], (h) => asPrice(h.objectID, money(h.special_SAR) || money(h.price_SAR), money(h.price_SAR), false)),
};

// --- Boots ------------------------------------------------------------------------------------------
export const BOOTS: Index = { app: 'LQE0C6VCY3', key: 'f12de14eaa992a4ae3a13f40b61c3978', index: 'bp_prod_sa_ar' };
interface BootsHit { sku?: string; title?: string; attr_aims_barcode?: string; attr_brand_full_name?: string; final_price?: number; original_price?: number; in_stock?: number; url?: string; media?: { url?: string }[] }
const BOOTS_FIELDS = ['sku', 'title', 'attr_aims_barcode', 'attr_brand_full_name', 'final_price', 'original_price', 'in_stock', 'url', 'media'];
const bootsItem = (h: BootsHit): Item => item({
  i: String(h.sku), n: clean(h.title), a: slug(h.url).replace(/^buy /, ''), g: clean(h.attr_brand_full_name), p: money(h.final_price), o: money(h.original_price), x: h.in_stock === 0 ? 1 : undefined,
  b: codesOf(h.attr_aims_barcode), u: h.url?.replace(/^\/ar\//, ''), m: after('https://media.alshaya.com/', h.media?.[0]?.url?.split('?')[0]) });
const boots: Source = {
  codes: true, parallel: 3, page: 'https://sa.boots.com/ar/', image: 'https://media.alshaya.com/',
  async read({ shop, take, progress }) {
    const r = await readAll<BootsHit>(shop, BOOTS, { by: 'final_price', cap: 2000, ladder: [0, 40, 100, 1e7], fields: BOOTS_FIELDS }, (hits) => take(hits.map(bootsItem).filter(good)), progress);
    return { whole: true, expected: r.expected };
  },
  prices: byObjects<BootsHit & { objectID: string }>(BOOTS, ['final_price', 'original_price', 'in_stock'], (h) => asPrice(h.objectID, money(h.final_price), money(h.original_price), h.in_stock === 0)),
  async find(shop, code) {
    let x: Item | null = null;
    await boots.seek!(shop, [code], (_, items) => { x = items[0] ?? null; }, () => undefined);
    return x;
  },
  // The barcode is a number there: found by filter, not by words
  seek: (shop, codes, take, progress) => inParts(codes, 50, 3, async (part) => (await shop.json<{ hits?: BootsHit[] }>(`https://${BOOTS.app.toLowerCase()}-dsn.algolia.net/1/indexes/${BOOTS.index}/query`,
    algoliaInit(BOOTS, { query: '', filters: part.map((c) => `attr_aims_barcode=${Number(c)}`).join(' OR '), hitsPerPage: 200, attributesToRetrieve: BOOTS_FIELDS, attributesToHighlight: [] }), 20_000)).hits?.map(bootsItem) ?? [], take, progress),
};

export const SOURCES: Partial<Record<StoreKey, Source>> = { daralamirat: dar, niceone: nice, nahdi, careoutlet: care, whites, united, lemon, boots, bader };
