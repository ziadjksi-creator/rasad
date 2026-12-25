/** Prices the user reads on a shop's own page himself: typed, or taken from the page he has open. */
import type { StoreKey } from './types';
import { kvGet, kvSet } from './storage';

export const MANUAL = 'manual';
/** `url`, `title`: the page it was taken from, so that next time it opens there */
export interface Typed { price: number; at: string; url?: string; title?: string }
/** Nobody renews these but him: after this many days one is shown as old and decides nothing. */
export const OLD_AFTER = 30;
export const isOld = (t: Typed): boolean => Date.now() - Date.parse(t.at) > OLD_AFTER * 86400_000;
/** by shop and barcode; up to 2.0.8 only Al-Dawaa, by barcode alone */
let typed: Partial<Record<StoreKey, Record<string, Typed>>> = {};
export async function loadManual(): Promise<void> {
  const saved = (await kvGet<Record<string, Typed> | typeof typed>('manual')) || {};
  const first = Object.values(saved)[0];
  typed = first && 'price' in first ? { dawaa: saved as Record<string, Typed> } : (saved as typeof typed);
}
export const manualPrice = (store: StoreKey, id: string): Typed | null => typed[store]?.[id] ?? null;
export const manualKeys = (store: StoreKey): string[] => Object.keys(typed[store] ?? {});
export async function forgetManual(): Promise<void> { typed = {}; await kvSet('manual', typed); }
export async function setManual(store: StoreKey, id: string, price: number | null, page: { url?: string; title?: string } = {}): Promise<void> {
  const mine = (typed[store] ??= {});
  if (price === null) delete mine[id];
  else mine[id] = { price, at: new Date().toISOString(), ...page };
  await kvSet('manual', typed);
}
