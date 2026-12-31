/** Stand-ins for the nine shops: they answer the same questions in the same shapes, from lists of products. */
import type { Item } from '../phone/catalog/stores';
import type { StoreKey } from '../phone/types';

export type Goods = Partial<Record<StoreKey, Item[]>>;
export interface Reply { status: number; body: string }
const DAY = '2026-12-20T10:00:00';

/** How each Algolia shop writes a product down. */
const RAW: Record<string, { store: StoreKey; by: string; of(x: Item, i: number): Record<string, unknown> }> = {
  e49bsrdt7i: { store: 'niceone', by: 'product_id', of: (x) => ({ product_id: Number(x.i), barcodes: x.b, price: x.p, actualPrice: x.o ?? x.p, tax_class_id: 0, productUrl: `https://niceonesa.com/ar/${x.u ?? ''}`, brand: x.g, ar: { name: x.n }, en: { name: x.a } }) },
  h9x4ih7m99: { store: 'nahdi', by: 'price', of: (x) => ({ name: x.n, sku: x.i, manufacturer: x.g, hidden_item: x.x ? 'OOS' : 'Regular', price: { SAR: { default: x.p, default_original_formated: x.o ? `${x.o} SAR` : undefined } } }) },
  y1goq9dtv8: { store: 'united', by: 'price', of: (x) => ({ name: x.n, name_locally_en: x.a, brand: x.g, url: `https://unitedpharmacy.sa/ar/${x.u ?? ''}`, in_stock: x.x ? 0 : 1, offer_label: x.f, price: { SAR: { default: x.p, bv_default_original: x.o } } }) },
  ahyko0telx: { store: 'whites', by: '', of: (x) => ({ id: x.i, title_ar: x.n, title: x.a, brand: x.g, price: `${x.o ?? x.p} SAR`, sale_price: `${x.p} SAR`, gtin: (x.b || []).join(','), image_link: x.m }) },
  zeu2neojn8: { store: 'lemon', by: '', of: (x) => ({ product_id: x.i, name_ar: x.n, 'name_en-gb': x.a, manufacturer: x.g, price_SAR: String(x.o ?? x.p), special_SAR: x.o ? String(x.p) : '' }) },
  lqe0c6vcy3: { store: 'boots', by: 'final_price', of: (x) => ({ sku: x.i, title: x.n, attr_aims_barcode: (x.b || [])[0], attr_brand_full_name: x.g, final_price: x.p, original_price: x.o ?? x.p, in_stock: x.x ? 0 : 1, url: `/ar/${x.u ?? ''}` }) },
};

export class Shops {
  readonly asked: Record<string, number> = {};
  /** shops that are down right now */ readonly down = new Set<StoreKey>();
  /** milliseconds each answer takes */ slow = 0;
  private ids = new Map<StoreKey, Map<string, Item>>();
  constructor(readonly goods: Goods, readonly english: Record<string, string> = {}) {}
  private list = (k: StoreKey): Item[] => this.goods[k] ?? [];
  private byId(k: StoreKey): Map<string, Item> {
    let m = this.ids.get(k);
    if (!m) this.ids.set(k, (m = new Map(this.list(k).map((x) => [x.i, x]))));
    return m;
  }
  /** Null: not one of the shops. */
  answer(address: string, body?: string | null): Reply | null {
    const url = new URL(address);
    const ok = (d: unknown): Reply => ({ status: 200, body: JSON.stringify(d) });
    const enter = (k: StoreKey): boolean => { this.asked[k] = (this.asked[k] ?? 0) + 1; return !this.down.has(k); };
    const closed: Reply = { status: 403, body: 'no' };
    if (url.hostname.endsWith('.algolia.net')) {
      const kind = RAW[url.hostname.split('-dsn')[0]];
      if (!enter(kind.store)) return closed;
      const d = JSON.parse(body || '{}');
      const hit = (x: Item) => ({ objectID: x.i, ...kind.of(x, 0) });
      const path = url.pathname.split('/').pop();
      if (path === 'objects') return ok({ results: d.requests.map((r: { indexName: string; objectID: string }) => {
        const x = this.byId(kind.store).get(r.objectID);
        return r.indexName === 'prod_en_products' ? (x && this.english[x.i] ? { objectID: x.i, name: this.english[x.i] } : null) : x ? hit(x) : null;
      }) });
      if (path === 'browse') {
        const from = Number(d.cursor || 0);
        const all = this.list(kind.store);
        return ok({ hits: all.slice(from, from + 1000).map(hit), nbHits: all.length, ...(from + 1000 < all.length ? { cursor: String(from + 1000) } : {}) });
      }
      if (path === 'query' && d.filters) return ok({ hits: this.list(kind.store).filter((x) => x.b?.some((c) => d.filters.split(' OR ').includes(`attr_aims_barcode=${Number(c)}`))).map(hit) });
      if (path === 'query') return ok({ nbHits: this.list(kind.store).length, hits: d.hitsPerPage ? this.list(kind.store).filter((x) => x.b?.includes(d.query)).map(hit) : [] });
      if (d.requests.length > 50) return { status: 400, body: 'Too many queries' };
      return ok({ results: d.requests.map((r: { params: string; query?: string }) => {
        if (r.query) return { hits: this.list(kind.store).filter((x) => x.b?.includes(r.query!)).map(hit) };
        const p = new URLSearchParams(r.params);
        const [lo, hi] = (JSON.parse(p.get('numericFilters') || '[]') as string[]).map((f) => Number(f.split(/[<>]=?/)[1]));
        const f = p.get('filters');
        const all = this.list(kind.store).filter((x) => { const v = kind.by === 'product_id' ? Number(x.i) : x.p; return v >= lo && v < hi && (!f || f.endsWith(x.x ? 'OOS' : 'Regular')); });
        const n = Number(p.get('hitsPerPage'));
        return { nbHits: all.length, hits: all.slice(Number(p.get('page') || 0) * n).slice(0, n).map(hit) };
      }) });
    }
    if (url.hostname === 'api.lableb.com') {
      if (!enter('daralamirat')) return closed;
      const f = url.searchParams.get('filter') || '';
      const all = this.list('daralamirat');
      const many = new Set(f.slice(f.indexOf(':') + 1).replace(/[()]/g, '').split(' '));
      const got = f.startsWith('id:') ? all.filter((x) => many.has(`${x.i}_ar`)) : f.startsWith('skus:') ? all.filter((x) => x.b?.some((c) => many.has(c))) : all;
      const skip = Number(url.searchParams.get('skip') || 0);
      return ok({ response: { found_documents: got.length, results: got.slice(skip, skip + Number(url.searchParams.get('limit'))).map((x) => ({ id: `${x.i}_ar`, name: x.n, brand: x.g, skus: x.b, price: x.o ?? x.p, sale_price: x.o ? x.p : 0, is_available: !x.x, url: `https://daralamirat.com.sa/ar/${x.u ?? ''}`, updated_at: DAY })) } });
    }
    if (url.hostname === 'care-outlet.com') {
      if (!enter('careoutlet')) return closed;
      const d = JSON.parse(body || '{}');
      const all = this.list('careoutlet');
      const got = d.ids ? all.filter((x) => d.ids.includes(x.i)) : d.query ? all.filter((x) => x.b?.includes(d.query)) : all.filter((x) => x.p * 100 >= d.filters.price.min && x.p * 100 <= d.filters.price.max);
      const page = Number(d.pagination?.cursor || 1);
      return ok({ pagination: { total_count: got.length }, products: got.slice((page - 1) * 100, page * 100).map((x) => ({ id: x.i, title: x.n, handle: x.u, variants: [{ id: x.i, sku: x.b?.[0], price: { amount: Math.round(x.p * 100) }, list_price: { amount: Math.round((x.o ?? x.p) * 100) }, availability: { available: !x.x } }] })) });
    }
    if (url.hostname === 'bader-intl.com') {
      if (!enter('bader')) return closed;
      const d = JSON.parse(body || '{}');
      const all = this.list('bader');
      // Fifteen a page whatever is asked, like the shop itself; the cursor names the next page
      const got = d.ids ? all.filter((x) => d.ids.includes(x.i)) : d.query ? all.filter((x) => x.b?.includes(d.query)) : all;
      const page = Number(d.pagination?.cursor || 1);
      const more = !d.ids && page * 15 < got.length;
      return ok({ products: (d.ids ? got : got.slice((page - 1) * 15, page * 15)).map((x) => ({ id: x.i, title: x.n, brand: { name: x.g }, url: `https://bader-intl.com/ar/${x.u ?? `p${x.i}`}`, variants: [{ id: x.i, sku: x.b?.[0], price: { amount: Math.round(x.p * 100) }, availability: { available: !x.x } }] })), ...(more ? { next_cursor: String(page + 1) } : {}) });
    }
    return null;
  }
}

/** A small town: one shampoo everybody sells, things that look like it but are not, and enough others to fill a list. */
const W = ['ورد', 'لافندر', 'نعناع', 'عسل', 'ليمون', 'زعتر', 'جوز الهند', 'الصبار', 'المسك', 'العود', 'الزنجبيل', 'الخزامى'];
const K: [string, string][] = [['شامبو', 'Shampoo'], ['بلسم', 'Conditioner'], ['لوشن جسم', 'Body Lotion'], ['صابون سائل', 'Liquid Soap'], ['غسول وجه', 'Face Wash']];
const B: [string, string][] = [['نيفيا', 'Nivea'], ['دوف', 'Dove'], ['فاتيكا', 'Vatika'], ['جونسون', 'Johnson']];
const EN: Record<string, string> = { ورد: 'Rose', لافندر: 'Lavender', نعناع: 'Mint', عسل: 'Honey', ليمون: 'Lemon', زعتر: 'Thyme', 'جوز الهند': 'Coconut', الصبار: 'Aloe Vera', المسك: 'Musk', العود: 'Oud', الزنجبيل: 'Ginger', الخزامى: 'Lavandin' };
export const TOWN: { code: string; ar: string; en: string; brand: string; price: number }[] = B.flatMap(([ba, be], b) => K.flatMap(([ka, ke], k) => W.map((w, i) => {
  const ml = [200, 250, 400, 500][(i + k) % 4];
  return { code: String(6280000000000 + b * 10000 + k * 100 + i), ar: `${ba} ${ka} ب${w} ${ml} مل`, en: `${be} ${ke} ${EN[w]} ${ml}ml`, brand: ba, price: 8 + ((b * 7 + k * 5 + i * 3) % 40) };
})));
export const LOREAL = { code: '3610340673801', ar: 'لوريال باريس شامبو جليكو جلوس 400 مل', en: 'Loreal Paris Elvive Glycolic Gloss Shampoo 400ml' };
export function town(): Shops {
  const g: Goods = {};
  const put = (k: StoreKey, x: Item): void => void (g[k] ??= []).push(x);
  put('daralamirat', { i: '9001', n: LOREAL.ar, g: 'لوريال', p: 13.57, o: 27.15, b: [LOREAL.code] });
  put('niceone', { i: '9001', n: LOREAL.ar, a: LOREAL.en, g: 'Loreal', p: 15, b: [LOREAL.code] });
  put('careoutlet', { i: 'c-9001', n: LOREAL.ar, p: 13.8, b: [LOREAL.code] });
  put('whites', { i: '9001', n: LOREAL.ar, a: LOREAL.en, g: 'Loreal', p: 24.27, b: [LOREAL.code] });
  put('nahdi', { i: '100009001', n: 'لوريال باريس الفيف جليكو جلوس شامبو 400 مل', g: 'لوريال', p: 18.95, o: 27.05 });
  put('nahdi', { i: '100009002', n: 'لوريال باريس الفيف جليكو جلوس بلسم 400 مل', g: 'لوريال', p: 17.5 });
  put('nahdi', { i: '100009003', n: 'لوريال باريس الفيف جليكو جلوس شامبو 200 مل', g: 'لوريال', p: 11.5 });
  put('united', { i: '209001', n: 'لوريال باريس شامبو جليكو جلوس 400 مل', a: LOREAL.en, g: 'لوريال', p: 21.16, f: 'اشتر 2 بسعر 1' });
  put('lemon', { i: '901', n: LOREAL.ar, a: LOREAL.en, g: 'لوريال', p: 22 });
  TOWN.forEach((t, i) => {
    const at = (d: number): number => Math.round((t.price + d) * 100) / 100;
    const n = 1000 + i;
    if (i % 5) put('daralamirat', { i: String(n), n: t.ar, g: t.brand, p: at(0.5), b: [t.code] });
    if (i % 3) put('niceone', { i: String(n), n: t.ar, a: t.en, g: t.brand, p: at(2), b: [t.code] });
    if (i % 2) put('careoutlet', { i: `c-${n}`, n: t.ar, p: at(-0.75), b: [t.code] });
    if (i % 4) put('whites', { i: String(n), n: t.ar, a: t.en, g: t.brand, p: at(5), o: at(9), b: [t.code] });
    if (i % 7 === 0) put('boots', { i: `B${n}`, n: t.ar, g: t.brand, p: at(6), b: [t.code] });
    put('nahdi', { i: String(100000000 + n), n: t.ar, g: t.brand, p: at(3.25), x: i % 11 === 0 ? 1 : undefined });
    if (i % 6) put('united', { i: String(200000 + n), n: t.ar, a: t.en, g: t.brand, p: at(1.75) });
    if (i % 4 === 1) put('lemon', { i: String(i + 1), n: t.ar, a: t.en, g: t.brand, p: at(4) });
    if (i % 3 === 2) put('bader', { i: String(5000 + n), n: t.ar, g: t.brand, p: at(-1.25), b: [t.code], x: i % 13 === 2 ? 1 : undefined });
  });
  return new Shops(g, Object.fromEntries([['100009001', LOREAL.en], ...TOWN.map((t, i): [string, string] => [String(100001000 + i), t.en])]));
}
