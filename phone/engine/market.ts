/** The whole list at a glance: brands, which shop is cheaper, and the widest gaps. */
import { STORE_KEYS, type ProductPriceRecord, type ProductItem, type StoreKey } from '../types';
import { bones, canon, plain } from '../catalog/text';
import { book, READ } from './book';
import { LEFT, OUT } from './shelf';

const NOISE = new Set(['na', 'عام', 'اخري', 'اخرى', 'غير', 'محدد', 'other', 'general']);
/** "Flormar", "FLORMAR" and "فلورمار" are one brand. */
function brandKey(s: string): string {
  const words = plain(s).split(/[^\p{L}\p{N}]+/u).filter((w) => w && !NOISE.has(w));
  const latin = words.filter((w) => /[a-z]/.test(w));
  // Written in both languages: one is enough
  return (latin.length && latin.length < words.length ? latin : words).slice(0, 3).map((w) => { const b = bones(canon(w)); return b.length > 1 ? b : w; }).join('');
}
interface Brands { seq: number; of: Int32Array; names: string[]; counts: number[] }
let brands: Brands | null = null;
/** Shops in the order their brand names are trusted. */
const FROM: StoreKey[] = ['daralamirat', 'niceone', 'nahdi', 'whites', 'united', 'lemon'];
export function brandsNow(): Brands {
  if (brands && brands.of.length === book.n && (brands.seq === book.seq || brands.names.length > 50)) return brands;
  const ids = new Map<string, number>();
  const label: Map<string, number>[] = [];
  const counts: number[] = [];
  const known = new Map<string, number>();
  const idOf = (s: string): number => {
    const at = known.get(s);
    if (at !== undefined) return at;
    const key = brandKey(s);
    let id = key ? ids.get(key) : -1;
    if (id === undefined) { id = ids.size; ids.set(key, id); label.push(new Map()); counts.push(0); }
    known.set(s, id);
    return id;
  };
  const of = new Int32Array(book.n).fill(-1);
  for (let i = 0; i < book.n; i++) {
    let s = book.brands[i];
    if (!s) {
      for (const k of FROM) {
        const at = book.links[k].at[i];
        if (at >= 0 && (s = book.shelves[k].brands[book.shelves[k].brandOf[at]])) break;
      }
    }
    const id = s ? idOf(s) : -1;
    of[i] = id;
    if (id < 0) continue;
    counts[id]++;
    label[id].set(s, (label[id].get(s) ?? 0) + (/[\u0600-\u06FF]/.test(s) ? 3 : 1));
  }
  const names = label.map((m) => [...m].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '');
  return (brands = { seq: book.seq, of, names, counts });
}
export function facets(): { brands: [number, string, number][]; categories: [string, number][] } {
  const b = brandsNow();
  const cats = new Map<string, number>();
  for (const c of book.cats) if (c) cats.set(c, (cats.get(c) ?? 0) + 1);
  return {
    brands: b.names.map((n, i): [number, string, number] => [i, n, b.counts[i]]).filter((x) => x[1] && x[2] > 0).sort((x, y) => y[2] - x[2]).slice(0, 600),
    categories: [...cats].sort((x, y) => y[1] - x[1]).slice(0, 200),
  };
}

export interface StoreStat { store: StoreKey; found: number; wins: number; discounted: number; out: number; /** how much above the cheapest shop, on average, for what others sell too */ above: number | null }
export interface Market {
  total: number; found: number; compared: number; avgSpread: number; stores: StoreStat[];
  brands: { name: string; items: number; best: StoreKey; share: number }[];
  gaps: { product: ProductItem; record: ProductPriceRecord }[];
}
export function market(): Market {
  const k = book.kpis();
  const wide = 2.5; // dearer than that by far: a carton or another product, not a gap
  let compared = 0;
  const pool: number[] = [];
  const believable = (i: number): boolean => Boolean(book.marks[i] & 1) && book.high[i] > book.low[i] && book.high[i] <= book.low[i] * wide;
  for (let i = 0; i < book.n; i++) {
    if (book.found[i] > 1) compared++;
    if (believable(i)) pool.push(i);
  }
  const stores = READ.filter((s) => !book.off.has(s)).map((s): StoreStat => {
    const shelf = book.shelves[s];
    const { at, sure } = book.links[s];
    let found = 0;
    let discounted = 0;
    let out = 0;
    let sum = 0;
    let n = 0;
    for (let i = 0; i < book.n; i++) {
      const a = at[i];
      if (a < 0 || shelf.flags[a] & LEFT || !shelf.price[a] || book.gone(s, a)) continue;
      found++;
      if (shelf.old[a] > shelf.price[a]) discounted++;
      if (shelf.flags[a] & OUT) { out++; continue; }
      if (sure[i] < 88 || book.found[i] < 2 || !book.low[i] || shelf.price[a] > book.low[i] * wide) continue;
      sum += shelf.price[a] / book.low[i] - 1;
      n++;
    }
    return { store: s, found, wins: k.wins[s], discounted, out, above: n > 20 || (n > 0 && book.n < 200) ? sum / n : null };
  });
  const b = brandsNow();
  const wins = new Map<number, Map<number, number>>();
  for (let i = 0; i < book.n; i++) {
    if (b.of[i] < 0 || book.found[i] < 2 || !(book.marks[i] & 1)) continue;
    const m = wins.get(b.of[i]) ?? wins.set(b.of[i], new Map()).get(b.of[i])!;
    m.set(book.lowAt[i], (m.get(book.lowAt[i]) ?? 0) + 1);
  }
  const byBrand = [...wins].map(([id, m]) => {
    const items = [...m.values()].reduce((x, y) => x + y, 0);
    const [best, won] = [...m].sort((x, y) => y[1] - x[1])[0];
    return { name: b.names[id], items, best: STORE_KEYS[best], share: won / items };
  }).filter((x) => x.name).sort((x, y) => y.items - x.items).slice(0, 40);
  pool.sort((x, y) => (book.high[y] - book.low[y]) - (book.high[x] - book.low[x]));
  return { total: k.total, found: k.found, compared, avgSpread: k.avgSpread, stores: stores.sort((x, y) => y.wins - x.wins), brands: byBrand, gaps: pool.slice(0, 20).map((i) => ({ product: book.product(i), record: book.record(i)! })) };
}
