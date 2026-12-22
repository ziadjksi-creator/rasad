/** Progress of a single lookup, store by store, so a scanned product shows each price the moment it arrives. */
import type { StorePriceResult } from '../upstream/src/types';

interface Live { stores: Record<string, StorePriceResult | null>; ms: Record<string, number>; at: number }
const running = new Map<string, Live>();

export const begin = (id: string): void => void running.set(id, { stores: {}, ms: {}, at: Date.now() });
export const end = (id: string): void => void running.delete(id);
export function pending(id: string, stores: string[]): void {
  const l = running.get(id);
  if (l) for (const s of stores) l.stores[s] = null;
}
export function arrived(id: string, r: StorePriceResult | undefined): void {
  const l = running.get(id);
  if (!l || !r) return;
  l.stores[r.store] = r;
  l.ms[r.store] = Date.now() - l.at;
}
export const status = (id: string): { busy: boolean } & Partial<Live> => {
  const l = running.get(id);
  return l ? { busy: true, ...l } : { busy: false };
};
