/** Matches the user marked as the wrong product: never shown again until he takes it back. */
import type { ProductItem, StoreKey, StorePriceResult } from './types';
import { kvGet, kvSet } from './storage';

interface Reject { url: string | null; title: string | null }
let rejects: Record<string, { name: string; stores: Partial<Record<StoreKey, Reject[]>> }> = {};
export async function loadRejects(): Promise<void> {
  rejects = (await kvGet<typeof rejects>('rejects')) || {};
}
export const isRejected = Object.assign(
  (id: string, r: StorePriceResult): boolean => Boolean(rejects[id]?.stores[r.store]?.some((x) => (x.url && x.url === r.url) || (x.title && x.title === r.title?.trim()))),
  { any: (id: string): boolean => id in rejects }
);
export const rejectedStores = (id: string): StoreKey[] => Object.keys(rejects[id]?.stores || {}) as StoreKey[];

export async function forgetRejects(): Promise<void> { rejects = {}; await kvSet('rejects', rejects); }
export async function setReject(product: ProductItem, store: StoreKey, wrong: StorePriceResult | null): Promise<void> {
  const entry = (rejects[product.id] ??= { name: product.name, stores: {} });
  entry.name = product.name;
  if (wrong) (entry.stores[store] ??= []).push({ url: wrong.url, title: wrong.title?.trim() || null });
  else delete entry.stores[store];
  if (Object.keys(entry.stores).length === 0) delete rejects[product.id];
  await kvSet('rejects', rejects);
}
