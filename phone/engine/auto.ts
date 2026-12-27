/** When prices are brought up to date by themselves. */
import { catGet, catSet } from '../storage';
import { halted, state } from './sync';

export interface Auto { every: 'off' | 'daily' | '12h' | '6h'; /** the hour of the daily update, "06:00" */ at: string; wifi: boolean }
let auto: Auto = { every: 'daily', at: '06:00', wifi: true };
let triedAt = 0;
export async function loadAuto(): Promise<void> { auto = { ...auto, ...(await catGet<Partial<Auto>>('auto')) }; }
export const autoNow = (): Auto => auto;
export async function setAuto(p: Partial<Auto>): Promise<Auto> {
  auto = {
    every: p.every && ['off', 'daily', '12h', '6h'].includes(p.every) ? p.every : auto.every,
    at: p.at && /^([01]\d|2[0-3]):[0-5]\d$/.test(p.at) ? p.at : auto.at,
    wifi: typeof p.wifi === 'boolean' ? p.wifi : auto.wifi,
  };
  await catSet('auto', auto);
  return auto;
}
/** The last moment an update should have begun by now. */
function slot(now: Date): number {
  if (auto.every === 'daily') {
    const [h, m] = auto.at.split(':').map(Number);
    const t = new Date(now);
    t.setHours(h, m, 0, 0);
    if (t > now) t.setDate(t.getDate() - 1);
    return t.getTime();
  }
  return now.getTime() - (auto.every === '12h' ? 12 : 6) * 3600_000;
}
export function due(now = new Date()): boolean {
  if (auto.every === 'off') return false;
  const last = state.last ? Date.parse(state.last.t) : 0;
  // Offline or a shop down: another try in a quarter of an hour, not every minute
  // Stopped by him after that moment: this one is over
  return last < slot(now) && halted() < slot(now) && now.getTime() - triedAt > 15 * 60_000;
}
export const tried = (): void => { triedAt = Date.now(); };
export function nextAt(now = new Date()): string | null {
  if (auto.every === 'off') return null;
  if (auto.every === 'daily') return new Date(slot(now) + 86400_000).toISOString();
  const last = state.last ? Date.parse(state.last.t) : now.getTime();
  return new Date(Math.max(now.getTime(), last + (auto.every === '12h' ? 12 : 6) * 3600_000)).toISOString();
}
