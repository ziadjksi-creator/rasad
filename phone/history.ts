/**
 * Phone-only memory around the engine: price history per product, price-change events and the watch list.
 * Lives in the worker and is served to the phone screens under /api/phone/*.
 */
import type { ProductItem, ProductPriceRecord, StoreKey } from '../upstream/src/types';
import { STORE_KEYS } from '../upstream/src/types';
import * as live from './live';
import { setManual } from './manual';
import { rejectedStores, setReject } from './rejects';
import { kvGet, kvSet } from './storage';

export interface HistoryPoint { t: string; p: Partial<Record<StoreKey, number>> }
export interface PriceEvent { id: string; name: string; store: StoreKey; from: number; to: number; t: string }
export interface WatchEntry { id: string; name: string; target: number | null; since: string; startPrice: number | null }

const MAX_POINTS = 60;
const MAX_EVENTS = 300;
let history: Record<string, HistoryPoint[]> = {};
let events: PriceEvent[] = [];
let watch: WatchEntry[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;

export async function loadHistory(): Promise<void> {
  const saved = await kvGet<{ history: typeof history; events: PriceEvent[]; watch: WatchEntry[] }>('phone');
  if (saved) ({ history, events, watch } = saved);
}
function save(): void {
  timer ??= setTimeout(() => {
    timer = null;
    void kvSet('phone', { history, events, watch }).catch((e) => console.error('history not saved', e));
  }, 1000);
}

const pricesOf = (r: ProductPriceRecord | undefined): HistoryPoint['p'] => {
  const p: HistoryPoint['p'] = {};
  for (const k of STORE_KEYS) {
    const s = r?.stores?.[k];
    if (s?.found && s.price) p[k] = s.price;
  }
  return p;
};
const lowest = (p: HistoryPoint['p']): number | null => {
  const v = Object.values(p);
  return v.length ? Math.min(...v) : null;
};

/** Called for every finished scrape. Only a store's own price moving counts as a change. */
export function recordPrices(product: ProductItem, before: ProductPriceRecord | undefined, after: ProductPriceRecord): void {
  const now = new Date().toISOString();
  const next = pricesOf(after);
  if (Object.keys(next).length === 0) return;
  const points = (history[product.id] ??= []);
  const old = pricesOf(before);
  if (points.length === 0 && Object.keys(old).length > 0) points.push({ t: before!.updatedAt || now, p: old });
  const last = points[points.length - 1];
  if (last && STORE_KEYS.every((k) => last.p[k] === next[k])) return;
  for (const k of STORE_KEYS) {
    const from = last?.p[k];
    const to = next[k];
    // An approximate match may have jumped to another product: that is not a price change
    const sameProduct = before?.stores?.[k]?.title === after.stores[k]?.title;
    if (from && to && from !== to && sameProduct) events.unshift({ id: product.id, name: product.name, store: k, from, to, t: now });
  }
  events.length = Math.min(events.length, MAX_EVENTS);
  points.push({ t: now, p: next });
  if (points.length > MAX_POINTS) points.splice(0, points.length - MAX_POINTS);
  save();
}

/** Prices of a wrong product are not this product's history. */
export function forgetStore(id: string, store: StoreKey): void {
  for (const pt of history[id] ?? []) delete pt.p[store];
  if (history[id]) history[id] = history[id].filter((pt) => Object.keys(pt.p).length > 0);
  events = events.filter((e) => !(e.id === id && e.store === store));
  save();
}

/** The user wiped the prices: the history built from them goes too. The watch list is his own, it stays. */
export function clearHistory(): void {
  history = {};
  events = [];
  for (const w of watch) w.startPrice = null;
  save();
}

interface Data { catalog: ProductItem[]; prices: Record<string, ProductPriceRecord> }

export function phoneApi(method: string, path: string, body: any, data: () => Promise<Data>): Promise<unknown> | null {
  const url = new URL(path, 'https://app.local');
  const view = (d: Data, id: string) => ({
    product: d.catalog.find((p) => p.id === id) ?? null,
    record: d.prices[id] ?? null,
    history: history[id] ?? [],
    watch: watch.find((w) => w.id === id) ?? null,
    rejected: rejectedStores(id),
  });
  switch (`${method} ${url.pathname}`) {
    case 'GET /api/phone/summary':
      return Promise.resolve({ watch: watch.map((w) => w.id), latestEvent: events[0]?.t ?? null, events: events.length });
    case 'GET /api/phone/watch':
      return data().then((d) => ({ items: watch.map((w) => ({ ...view(d, w.id), id: w.id })), events: events.slice(0, 100) }));
    case 'GET /api/phone/live':
      return Promise.resolve(live.status(url.searchParams.get('id') || ''));
    case 'GET /api/phone/product':
      return data().then((d) => view(d, url.searchParams.get('id') || ''));
    case 'GET /api/phone/events':
      return Promise.resolve(events);
    case 'POST /api/phone/reject':
      return data().then(async (d) => {
        const id = String(body?.id || '');
        const store = body?.store as StoreKey;
        const product = d.catalog.find((p) => p.id === id);
        const now = d.prices[id]?.stores?.[store];
        if (!product || !STORE_KEYS.includes(store)) throw new Error('المنتج غير موجود في القائمة');
        if (body?.on !== false && !now?.found) throw new Error('لا يوجد سعر لهذا المتجر');
        await setReject(product, store, body?.on === false ? null : now!);
        if (body?.on !== false) forgetStore(id, store);
        return { rejected: rejectedStores(id) };
      });
    case 'POST /api/phone/manual': {
      const id = String(body?.id || '');
      const price = body?.price === null ? null : Math.round(Number(body?.price) * 100) / 100;
      if (!id || (price !== null && !(price > 0 && price < 50000))) return Promise.reject(new Error('اكتب سعراً صحيحاً'));
      return setManual(id, price).then(() => {
        if (price === null) forgetStore(id, 'dawaa');
        return { ok: true };
      });
    }
    case 'POST /api/phone/watch':
      return data().then((d) => {
        const id = String(body?.id || '');
        const found = watch.find((w) => w.id === id);
        if (body?.on === false) watch = watch.filter((w) => w.id !== id);
        else {
          const t = Number(body?.target);
          const target = Number.isFinite(t) && t > 0 && t < 50000 ? Math.round(t * 100) / 100 : null;
          if (found) {
            if ('target' in body) found.target = target;
          } else {
            const p = d.catalog.find((x) => x.id === id);
            if (!p) throw new Error('المنتج غير موجود في القائمة');
            watch.unshift({ id, name: p.name, target, since: new Date().toISOString(), startPrice: lowest(pricesOf(d.prices[id])) });
          }
        }
        save();
        return view(d, id);
      });
    default:
      return null;
  }
}
