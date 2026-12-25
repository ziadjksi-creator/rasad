/** What he follows, the price changes since the last updates, and the price history of one item. */
import { STORE_KEYS, type HistoryPoint, type PriceEvent, type StoreKey, type WatchEntry } from '../types';
import { kvGet, kvSet } from '../storage';
import { book, READ } from './book';

interface Saved { history?: Record<string, HistoryPoint[]>; events?: PriceEvent[]; watch?: WatchEntry[] }
/** `history` and `events`: from before 2.0.9, when prices were looked up one by one */
let saved: Saved = {};
let watch: WatchEntry[] = [];
export async function loadWatch(): Promise<void> {
  saved = (await kvGet<Saved>('phone')) ?? {};
  watch = saved.watch ?? [];
}
const save = (): void => void kvSet('phone', { ...saved, watch }).catch((e) => console.error('watch list not saved', e));

export const watched = (id: string): WatchEntry | null => watch.find((w) => w.id === id) ?? null;
export const watchList = (): WatchEntry[] => watch;
export function setWatch(id: string, on: boolean, target?: number | null): void {
  const found = watched(id);
  if (!on) watch = watch.filter((w) => w.id !== id);
  else if (found) { if (target !== undefined) found.target = target; } else {
    const i = book.find(id);
    if (i < 0) throw new Error('المنتج غير موجود في القائمة');
    watch.unshift({ id, name: book.names[i], target: target ?? null, since: new Date().toISOString(), startPrice: book.low[i] ? book.low[i] / 100 : null });
  }
  save();
}
/** Items whose lowest price is at or under what he waits for. */
export const reached = (): WatchEntry[] => watch.filter((w) => { const i = book.find(w.id); return w.target !== null && i >= 0 && book.low[i] > 0 && book.low[i] <= Math.round(w.target * 100); });

let owners: { seq: number; by: Partial<Record<StoreKey, Int32Array>> } = { seq: -1, by: {} };
const ownerOf = (k: StoreKey): Int32Array => {
  if (owners.seq !== book.seq) owners = { seq: book.seq, by: {} };
  return (owners.by[k] ??= book.owners(k));
};
export type Direction = 'all' | 'down' | 'up';
let flat: { key: string; list: Int32Array[] } | null = null;
/** Price changes, newest update first; inside one update the biggest first. */
export function changes(dir: Direction, store: StoreKey | '', from: number, size: number): { total: number; down: number; up: number; rows: PriceEvent[] } {
  const key = `${dir}|${store}|${book.logs.length}|${book.logs[book.logs.length - 1]?.at.length ?? 0}`;
  if (flat?.key !== key) {
    const list: Int32Array[] = [];
    let kept = 0;
    for (let l = book.logs.length - 1; l >= 0 && kept < 20_000; l--) {
      const g = book.logs[l];
      const pick = Int32Array.from({ length: g.at.length }, (_, j) => j).filter((j) => (dir === 'all' || (dir === 'down') === g.now[j] < g.was[j]) && (!store || STORE_KEYS[g.store[j]] === store));
      const by = Float32Array.from(g.at, (_, j) => Math.abs(1 - g.now[j] / g.was[j]));
      pick.sort((a, b) => by[b] - by[a]);
      list[l] = pick;
      kept += pick.length;
    }
    flat = { key, list };
  }
  let down = 0;
  let up = 0;
  const last = book.logs[book.logs.length - 1];
  if (last) for (let j = 0; j < last.at.length; j++) if (last.now[j] < last.was[j]) down++; else up++;
  const rows: PriceEvent[] = [];
  let skip = from;
  let total = 0;
  for (let l = book.logs.length - 1; l >= 0; l--) {
    const pick = flat.list[l];
    if (!pick) continue;
    total += pick.length;
    if (skip >= pick.length) { skip -= pick.length; continue; }
    for (let j = skip; j < pick.length && rows.length < size; j++) {
      const g = book.logs[l];
      const k = STORE_KEYS[g.store[pick[j]]];
      const i = ownerOf(k)[g.at[pick[j]]];
      if (i >= 0) rows.push({ id: book.ids[i], name: book.names[i], store: k, from: g.was[pick[j]] / 100, to: g.now[pick[j]] / 100, t: g.t });
    }
    skip = 0;
  }
  return { total, down, up, rows };
}
export const latestChange = (): string | null => book.logs[book.logs.length - 1]?.t ?? null;

/** What each shop asked for this item, step by step. */
export function historyOf(i: number): HistoryPoint[] {
  const points: HistoryPoint[] = [...(saved.history?.[book.ids[i]] ?? [])];
  const place = STORE_KEYS.map((k) => (READ.includes(k) ? book.links[k].at[i] : -1));
  const steps: { t: string; s: number; was: number; now: number }[] = [];
  for (const g of book.logs) for (let j = 0; j < g.at.length; j++) if (place[g.store[j]] === g.at[j]) steps.push({ t: g.t, s: g.store[j], was: g.was[j], now: g.now[j] });
  const now: HistoryPoint['p'] = {};
  place.forEach((at, s) => {
    const k = STORE_KEYS[s];
    if (at < 0) return;
    const first = steps.find((x) => x.s === s);
    const price = first ? first.was : book.shelves[k].price[at];
    if (price) now[k] = price / 100;
  });
  if (!Object.keys(now).length) return points;
  const since = steps[0] ? new Date(Date.parse(steps[0].t) - 86400_000).toISOString() : book.shelves[STORE_KEYS[place.findIndex((x) => x >= 0)]].priced;
  if (!points.length || steps.length) points.push({ t: points.length && points[points.length - 1].t > since ? points[points.length - 1].t : since, p: { ...now } });
  for (const x of steps) {
    now[STORE_KEYS[x.s]] = x.now / 100;
    const last = points[points.length - 1];
    if (last.t === x.t) last.p = { ...now };
    else points.push({ t: x.t, p: { ...now } });
  }
  return points;
}
export async function forgetWatch(): Promise<void> {
  saved = {};
  watch = [];
  flat = null;
  await kvSet('phone', { watch });
}
export function forgetHistory(): void {
  saved = { watch };
  for (const w of watch) w.startPrice = null;
  save();
}
