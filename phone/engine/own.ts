/** The user's own sale price and cost next to the market. */
import { STORE_KEYS, STORES, type StoreKey } from '../types';
import { ownGet, ownSet } from '../storage';
import { book } from './book';

/** barcode -> [sale price, cost or 0, supplier index or -1]; `names`: what his file calls the item */
export interface OwnData { file: string; at: string; rows: Record<string, [number, number, number]>; suppliers: string[] }
export const STATUSES = ['above', 'near', 'below', 'no-market', 'no-own'] as const;
export type Status = (typeof STATUSES)[number];
export type Tab = Status | 'under-cost' | 'suspect';
export interface CompareRow {
  id: string; name: string; sale: number | null; cost: number | null; supplier: string;
  prices: Partial<Record<StoreKey, number>>; notes: string[];
  low: number | null; lowStore: StoreKey | null; diff: number | null; pct: number | null; status: Status; underCost: boolean;
  /** Too far apart for the same bottle: more likely a wrong match or a carton price */
  suspect: boolean;
}
export interface OwnStatus { file: string | null; at: string | null; count: number; vat: boolean }
export interface OwnPage extends OwnStatus { counts: Record<Tab, number>; rows: CompareRow[]; total: number; onList: number }

/** Within 2% counts as the same price. */
const NEAR = 0.02;
const FAR = 0.5;
let vat: Promise<boolean> | null = null;
export const withVat = (): Promise<boolean> => (vat ??= ownGet<boolean>('vat').then(Boolean));
export async function setVat(on: boolean): Promise<void> {
  await ownSet('vat', on);
  vat = null;
  laid = null;
}

/** Every item's place among the statuses, worked out in one pass and kept until something changes. */
interface Laid { key: string; status: Uint8Array; pct: Float32Array; under: Uint8Array; counts: Record<Tab, number> }
let laid: Laid | null = null;
async function lay(stock: boolean): Promise<Laid | null> {
  const own = await book.loadOwn();
  const k = (await withVat()) ? 1.15 : 1;
  const only = stock ? book.qty : null;
  const key = `${book.seq}|${Boolean(only)}`;
  if (!own) return null;
  if (laid?.key === key) return laid;
  const n = book.n;
  const l: Laid = { key, status: new Uint8Array(n).fill(9), pct: new Float32Array(n), under: new Uint8Array(n), counts: { above: 0, near: 0, below: 0, 'no-market': 0, 'no-own': 0, 'under-cost': 0, suspect: 0 } };
  for (let i = 0; i < n; i++) {
    if (only && !(only[i] > 0)) continue;
    const sale = own.sale[i];
    const low = book.marks[i] & 1 ? book.low[i] : 0; // only sure, buyable prices decide
    let s = 0;
    if (!sale) s = 4;
    else if (!low) s = 3;
    else {
      const p = (sale - low) / low;
      l.pct[i] = p;
      s = p > NEAR ? 0 : p < -NEAR ? 2 : 1;
      if (Math.abs(p) > FAR) l.counts.suspect++;
    }
    l.status[i] = s;
    l.counts[STATUSES[s]]++;
    if (low && own.cost[i] && low < own.cost[i] * k) { l.under[i] = 1; l.counts['under-cost']++; }
  }
  return (laid = l);
}

export async function compare(i: number): Promise<CompareRow> {
  const own = await book.loadOwn();
  const k = (await withVat()) ? 1.15 : 1;
  const sale = own?.sale[i] ? own.sale[i] / 100 : null;
  const cost = own?.cost[i] ? Math.round(own.cost[i] * k) / 100 : null;
  const prices: CompareRow['prices'] = {};
  const notes: string[] = [];
  const stores = book.record(i)?.stores ?? {};
  for (const s of STORE_KEYS) {
    const r = stores[s];
    if (!r?.found || !r.price) continue;
    // A price that may belong to another product, or cannot be bought now, decides nothing
    if (r.matchMethod === 'name_fuzzy') notes.push(`${STORES[s].name} تقريبي ${r.price.toFixed(2)}`);
    else if (r.old) notes.push(`${STORES[s].name} سعر قديم ${r.price.toFixed(2)}`);
    else if (r.inStock === false) notes.push(`${STORES[s].name} نفد ${r.price.toFixed(2)}`);
    else prices[s] = r.price;
    if (r.offer) notes.push(`${STORES[s].name}: ${r.offer}`);
  }
  const lowStore = (Object.keys(prices) as StoreKey[]).reduce<StoreKey | null>((a, s) => (a === null || prices[s]! < prices[a]! ? s : a), null);
  const low = lowStore ? prices[lowStore]! : null;
  const diff = sale !== null && low !== null ? Math.round((sale - low) * 100) / 100 : null;
  const pct = diff !== null ? diff / low! : null;
  const status: Status = sale === null ? 'no-own' : pct === null ? 'no-market' : pct > NEAR ? 'above' : pct < -NEAR ? 'below' : 'near';
  const suspect = pct !== null && Math.abs(pct) > FAR;
  if (suspect) notes.unshift('فرق كبير: راجع المطابقة');
  return { id: book.ids[i], name: book.names[i], sale, cost, supplier: own && own.supplier[i] >= 0 ? own.suppliers[own.supplier[i]] || '' : '', prices, notes, low, lowStore, diff, pct, status, underCost: cost !== null && low !== null && low < cost, suspect };
}

export async function ownStatus(): Promise<OwnStatus> {
  const own = await book.loadOwn();
  return { file: own?.file ?? null, at: own?.at ?? null, count: own?.total ?? 0, vat: await withVat() };
}
const picked = new Map<string, Int32Array>();
let pickedAt = '';
/** The items of one tab, the furthest from the market first. */
export async function tabItems(tab: Tab, stock = false): Promise<Int32Array> {
  const l = await lay(stock);
  if (!l) return new Int32Array(0);
  if (pickedAt !== l.key) { picked.clear(); pickedAt = l.key; }
  let out = picked.get(tab);
  if (out) return out;
  const s = STATUSES.indexOf(tab as Status);
  out = Int32Array.from({ length: book.n }, (_, i) => i).filter((i) => (tab === 'under-cost' ? l.under[i] : tab === 'suspect' ? l.status[i] < 3 && Math.abs(l.pct[i]) > FAR : l.status[i] === s));
  // Far-off prices are mostly wrong matches: after the believable ones
  const far = (i: number): number => +(Math.abs(l.pct[i]) > FAR);
  if (tab === 'below') out.sort((a, b) => far(a) - far(b) || l.pct[a] - l.pct[b]);
  else if (tab !== 'no-market' && tab !== 'no-own') out.sort((a, b) => (tab === 'suspect' ? 0 : far(a) - far(b)) || Math.abs(l.pct[b]) - Math.abs(l.pct[a]));
  picked.set(tab, out);
  return out;
}
export async function ownPage(tab: Tab, from: number, size: number, stock = false): Promise<OwnPage> {
  const items = await tabItems(tab, stock);
  const own = await book.loadOwn();
  const counts = (await lay(stock))?.counts ?? { above: 0, near: 0, below: 0, 'no-market': 0, 'no-own': 0, 'under-cost': 0, suspect: 0 };
  return { ...(await ownStatus()), counts, total: items.length, onList: own ? own.sale.reduce((c, x) => c + +(x > 0), 0) : 0, rows: await Promise.all(Array.from(items.subarray(from, from + size), compare)) };
}

