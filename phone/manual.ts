/** Prices the user reads on a shop's own page and types himself (Al-Dawaa). */
import { kvGet, kvSet } from './storage';

export const MANUAL = 'manual';
interface Typed { price: number; at: string }
let typed: Record<string, Typed> = {};
export async function loadManual(): Promise<void> {
  typed = (await kvGet<typeof typed>('manual')) || {};
}
export const manualPrice = (id: string): Typed | null => typed[id] ?? null;
export async function setManual(id: string, price: number | null): Promise<void> {
  if (price === null) delete typed[id];
  else typed[id] = { price, at: new Date().toISOString() };
  await kvSet('manual', typed);
}
