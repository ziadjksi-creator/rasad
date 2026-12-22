/** The user's own sale price and cost next to the market. Read only when a screen asks: scanning never touches it. */
import type { ProductItem, ProductPriceRecord, StoreKey } from '../upstream/src/types';
import { STORE_KEYS } from '../upstream/src/types';
import { barKey } from './bar-key';
import { ownGet, ownSet } from './storage';

/** barcode -> [sale price, cost or 0, supplier index or -1] */
export interface OwnData { file: string; at: string; rows: Record<string, [number, number, number]>; suppliers: string[] }
export type Status = 'above' | 'near' | 'below' | 'no-market' | 'no-own';
export interface CompareRow {
  id: string; name: string; sale: number | null; cost: number | null; supplier: string;
  prices: Partial<Record<StoreKey, number>>; notes: string[];
  low: number | null; lowStore: StoreKey | null; diff: number | null; pct: number | null; status: Status; underCost: boolean;
  /** Too far apart for the same bottle: more likely a wrong match or a carton price */
  suspect: boolean;
}
export interface OwnStatus { file: string | null; at: string | null; count: number; vat: boolean }

let cache: Promise<OwnData | null> | null = null;
let vat: Promise<boolean> | null = null;
const data = () => (cache ??= ownGet<string>('prices').then((t) => (t ? (JSON.parse(t) as OwnData) : null)));
const withVat = () => (vat ??= ownGet<boolean>('vat').then(Boolean));

/** Within 2% counts as the same price. */
const NEAR = 0.02;
const STORE_AR: Record<StoreKey, string> = { daralamirat: 'دار الأميرات', niceone: 'نايس ون', nahdi: 'النهدي', careoutlet: 'أوت لت العناية', dawaa: 'الدواء', whites: 'وايتس', united: 'المتحدة' };

export function compare(p: ProductItem, r: ProductPriceRecord | null | undefined, own: OwnData | null, addVat: boolean): CompareRow {
  const mine = own?.rows[barKey(p.id)];
  const sale = mine?.[0] ?? null;
  const cost = mine?.[1] ? Math.round(mine[1] * (addVat ? 1.15 : 1) * 100) / 100 : null;
  const prices: CompareRow['prices'] = {};
  const notes: string[] = [];
  for (const k of STORE_KEYS) {
    const s = r?.stores?.[k];
    if (!s?.found || !s.price) continue;
    // A price that may belong to another product, or cannot be bought now, decides nothing
    if (s.matchMethod === 'name_fuzzy') notes.push(`${STORE_AR[k]} تقريبي ${s.price.toFixed(2)}`);
    else if (s.inStock === false) notes.push(`${STORE_AR[k]} نفد ${s.price.toFixed(2)}`);
    else prices[k] = s.price;
  }
  const lowStore = (Object.keys(prices) as StoreKey[]).reduce<StoreKey | null>((a, k) => (a === null || prices[k]! < prices[a]! ? k : a), null);
  const low = lowStore ? prices[lowStore]! : null;
  const diff = sale !== null && low !== null ? Math.round((sale - low) * 100) / 100 : null;
  const pct = diff !== null ? diff / low! : null;
  const status: Status = sale === null ? 'no-own' : pct === null ? 'no-market' : pct > NEAR ? 'above' : pct < -NEAR ? 'below' : 'near';
  const suspect = pct !== null && Math.abs(pct) > 0.5;
  if (suspect) notes.unshift('فرق كبير: راجع المطابقة');
  return {
    id: p.id, name: p.name, sale, cost, supplier: mine && mine[2] >= 0 ? own!.suppliers[mine[2]] || '' : '',
    prices, notes, low, lowStore, diff, pct, status, underCost: cost !== null && low !== null && low < cost, suspect,
  };
}

/** Unpack the list while nothing is waiting for it, so the first scan does not. */
export const warmOwn = (): void => void data().catch(() => undefined);

interface Data { catalog: ProductItem[]; prices: Record<string, ProductPriceRecord> }
export async function ownApi(method: string, url: URL, body: any, engine: () => Promise<Data>): Promise<unknown> {
  const route = `${method} ${url.pathname}`;
  if (route === 'POST /api/phone/own') {
    if (body?.reload) cache = null;
    if (typeof body?.vat === 'boolean') {
      await ownSet('vat', body.vat);
      vat = null;
    }
  }
  const [own, addVat] = await Promise.all([data(), withVat()]);
  const status: OwnStatus = { file: own?.file ?? null, at: own?.at ?? null, count: own ? Object.keys(own.rows).length : 0, vat: addVat };
  if (route === 'POST /api/phone/own/prices') {
    return Object.fromEntries((body?.ids as string[] ?? []).map((id) => [id, own?.rows[barKey(id)]?.[0] ?? null]));
  }
  if (route === 'GET /api/phone/own/compare') {
    const d = await engine();
    return { ...status, rows: d.catalog.map((p) => compare(p, d.prices[p.id], own, addVat)) };
  }
  if (route === 'GET /api/phone/own/item') {
    if (!own) return { ...status, row: null };
    const id = url.searchParams.get('id') || '';
    const d = await engine();
    return { ...status, row: compare(d.catalog.find((p) => p.id === id) ?? ({ id, name: id } as ProductItem), d.prices[id], own, addVat) };
  }
  return status;
}
