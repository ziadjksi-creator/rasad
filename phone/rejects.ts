/** Matches the user marked as the wrong product: never shown again until he takes it back. */
import type { ProductItem, StoreKey, StorePriceResult } from '../upstream/src/types';
import { kvGet, kvSet } from './storage';

interface Reject { url: string | null; title: string | null }
let rejects: Record<string, { name: string; stores: Partial<Record<StoreKey, Reject[]>> }> = {};
/** product name -> titles that are not it, so a name search moves on to its next candidate */
let titles = new Map<string, Set<string>>();

function index(): void {
  titles = new Map();
  for (const r of Object.values(rejects)) {
    const set = new Set(Object.values(r.stores).flat().map((x) => x?.title || '').filter(Boolean));
    if (r.name && set.size) titles.set(r.name, set);
  }
}
export async function loadRejects(): Promise<void> {
  rejects = (await kvGet<typeof rejects>('rejects')) || {};
  index();
}
export const isRejectedTitle = (name: string, title: string): boolean => titles.size > 0 && Boolean(titles.get(name)?.has(title.trim()));
export const isRejected = (id: string, r: StorePriceResult): boolean =>
  Boolean(rejects[id]?.stores[r.store]?.some((x) => (x.url && x.url === r.url) || (x.title && x.title === r.title?.trim())));
export const rejectedStores = (id: string): StoreKey[] => Object.keys(rejects[id]?.stores || {}) as StoreKey[];

export const withoutRejected = (id: string, r: StorePriceResult): StorePriceResult =>
  r?.found && isRejected(id, r)
    ? { ...r, found: false, price: null, originalPrice: null, discountPct: null, title: null, url: null, imageUrl: null, inStock: null, stockQty: null, matchMethod: 'not_found', confidence: 0 }
    : r;

export async function setReject(product: ProductItem, store: StoreKey, wrong: StorePriceResult | null): Promise<void> {
  const entry = (rejects[product.id] ??= { name: product.name, stores: {} });
  entry.name = product.name;
  if (wrong) (entry.stores[store] ??= []).push({ url: wrong.url, title: wrong.title?.trim() || null });
  else delete entry.stores[store];
  if (Object.keys(entry.stores).length === 0) delete rejects[product.id];
  index();
  await kvSet('rejects', rejects);
}
