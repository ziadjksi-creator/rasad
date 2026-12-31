/**
 * Brings every price up to date. Two sizes: `prices` asks only for the products his list is linked to, a
 * thousand a request; `full` reads the shops from end to end, which also finds what is new in them.
 */
import type { StoreKey } from '../types';
import { each, Shop, Stopped } from '../catalog/http';
import { SURE } from '../catalog/match';
import { calm } from './calm';
import { isCode, SOURCES, type Item, type Price } from '../catalog/stores';
import { textAt } from '../catalog/pack';
import { catGet, catSet } from '../storage';
import { ASKED, book, BY_CODE, BY_NAME, isPlaceholder, VOUCHED } from './book';
import type { FromMatcher, Hit, Job, ToMatcher } from './match.worker';
import { LEFT, reprice, ShelfWriter } from './shelf';

/** `names`: no shop is asked, only the names left from last time are looked for. */
export type Mode = 'prices' | 'full' | 'names';
export interface StoreSync { state: 'waiting' | 'reading' | 'done' | 'failed'; share: number; error?: string }
export interface Report { t: string; mode: Mode; seconds: number; prices: number; down: number; up: number; fresh: number; failed: StoreKey[] }
export interface SyncState {
  running: boolean; mode: Mode; phase: 'prices' | 'names' | null; startedAt: string | null;
  stores: Partial<Record<StoreKey, StoreSync>>;
  /** finding names in the shops without barcodes */ names: { done: number; total: number } | null;
  /** the last update of the whole list */ last: Report | null;
  /** the last one of any size */ done: Report | null;
  /** seconds each shop needed last time */ took: Partial<Record<StoreKey, number>>;
}
export const state: SyncState = { running: false, mode: 'prices', phase: null, startedAt: null, stores: {}, names: null, last: null, done: null, took: {} };
interface Kept { last: Report | null; /** an update that was cut short */ open: { mode: Mode; at: string; left: StoreKey[] } | null; /** names still to be found when the app was closed */ names?: boolean; /** when he last said stop, until something is begun again */ halted?: string | null; /** seconds each shop needed last time */ took?: Partial<Record<StoreKey, number>>; /** when each shop was last asked for the barcodes it did not have */ sought?: Partial<Record<StoreKey, string>> }
let kept: Kept = { last: null, open: null };
let saved: Promise<unknown> = Promise.resolve();
const keep = (p: Partial<Kept>): void => {
  kept = { ...kept, ...p };
  state.last = kept.last;
  state.took = kept.took ?? {};
  saved = catSet('sync', kept).catch((e) => console.error('update state not saved', e));
};
export async function loadSync(): Promise<void> {
  kept = (await catGet<Kept>('sync')) ?? kept;
  if (book.rematch) kept = { ...kept, names: true };
  state.last = kept.last;
  state.took = kept.took ?? {};
}
/** The slowest keeps one of the two lanes to itself; in the other the quick ones come first, so prices show within seconds. */
export const ORDER: StoreKey[] = ['careoutlet', 'bader', 'boots', 'lemon', 'whites', 'daralamirat', 'niceone', 'united', 'nahdi'];
/** Those he has turned on. */
const wanted = (list: StoreKey[]): StoreKey[] => list.filter((k) => !book.off.has(k));
/** A shop is read from end to end this often, to find what is new in it; in between only prices are asked. */
const FULL_EVERY = 2;
/** Barcodes a shop did not have are asked again after this many hours. */
const AGAIN = 20;
const SURE_PCT = Math.round(SURE * 100);

let control: AbortController | null = null;
let running: Promise<void> | null = null;
export const stop = (): void => control?.abort();
export const idle = (): Promise<void> => running ?? Promise.resolve();
/** Left unfinished less than six hours ago: carried on, not begun again. */
export const unfinished = (): boolean => Boolean(kept.open && Date.now() - Date.parse(kept.open.at) < 6 * 3600_000);

export const namesLeft = (): boolean => Boolean(kept.names);
/** He said stop: nothing begins by itself until the next hour set for it, or until he asks. What was read stays read. */
export const halt = (): void => { stop(); keep({ names: false, halted: new Date().toISOString() }); };
export const halted = (): number => (kept.halted ? Date.parse(kept.halted) : 0);

export interface Wish {
  /** `full` reads every shop from end to end; `prices` only those not read for three days */ mode?: Mode;
  /** these items alone */ only?: number[];
  /** on mobile data: nothing that can wait */ light?: boolean;
}
/** Set while lists change places: nothing begins until it is over. */
export const hold = { on: false };
export function start(wish: Wish = {}): Promise<void> {
  if (hold.on) return Promise.resolve();
  if (running) return running;
  control = new AbortController();
  if (kept.halted && !wish.only) keep({ halted: null });
  const mode = wish.mode ?? 'prices';
  // Carried on where it was; but the list may have changed meanwhile, and then a shop that was done is not
  const again = !wish.only && unfinished() && kept.open!.mode === mode ? kept.open! : null;
  running = run({ ...wish, mode }, mode === 'names' ? [] : wanted(again ? ORDER.filter((k) => again.left.includes(k) || !book.known(k)) : ORDER), again?.at ?? new Date().toISOString(), control.signal).finally(() => {
    running = null;
    control = null;
  });
  return running;
}

async function run(wish: Wish & { mode: Mode }, stores: StoreKey[], startedAt: string, signal: AbortSignal): Promise<void> {
  const { mode, only } = wish;
  const t0 = Date.now();
  const now = new Date().toISOString();
  const moves: { store: StoreKey; at: ArrayLike<number>; was: ArrayLike<number> }[] = [];
  const left = new Set(stores);
  let prices = 0;
  let fresh = 0;
  Object.assign(state, { running: true, mode, phase: 'prices', startedAt, names: null, stores: Object.fromEntries(wanted(ORDER).map((k) => [k, { state: left.has(k) ? 'waiting' : 'done', share: left.has(k) ? 0 : 1 }])) });
  const mark = (): void => void (only || !left.size || keep({ open: { mode, at: startedAt, left: [...left] } }));
  mark();
  book.seq++;
  const names = matching(signal);
  try {
    await each(stores, 2, async (k) => {
      if (signal.aborted) return;
      const began = Date.now();
      const s = (state.stores[k] = { state: 'reading', share: 0 } as StoreSync);
      const progress = (share: number): void => void (s.share = Math.max(s.share, Math.min(1, share)));
      try {
        const got = await read(k, wish, now, signal, progress);
        moves.push({ store: k, at: got.at, was: got.was });
        prices += got.prices;
        fresh += got.fresh;
        Object.assign(s, { state: 'done', share: 1 });
        if (!only) keep({ took: { ...kept.took, [k]: Math.round((Date.now() - began) / 1000) } });
        left.delete(k);
        mark();
        book.count();
        // Names can start as soon as the shops that name the barcodes are in
        if (BY_CODE.every((c) => !state.stores[c] || state.stores[c]?.state === 'done' || state.stores[c]?.state === 'failed')) names.begin();
      } catch (e) {
        if (e instanceof Stopped || signal.aborted) return;
        console.warn(`${k} not read`, e);
        Object.assign(s, { state: 'failed', error: e instanceof Error ? e.message : String(e) });
        book.seq++;
      }
    });
    if (mode === 'names') {
      state.phase = 'names';
      names.begin();
      await names.end();
      if (!signal.aborted) keep({ names: false });
      await saved;
      return;
    }
    const { down, up } = book.log(now, moves);
    const failed = ORDER.filter((k) => state.stores[k]?.state === 'failed');
    if (!signal.aborted) {
      // Shops that failed are asked again next time; the others are not
      const last: Report = { t: now, mode, seconds: Math.round((Date.now() - t0) / 1000), prices, down, up, fresh, failed };
      state.done = last;
      // Not one shop answered (no network): the last real update stays the last one, and this is tried again
      if (!only) keep(failed.length === stores.length && kept.last ? { last: { ...kept.last, failed }, open: null, names: true } : { last, open: null, names: true });
      state.phase = 'names';
      book.seq++;
      names.begin();
    }
    await names.end();
    if (!signal.aborted && !only) keep({ names: false });
    await saved; // the page without a screen is closed the moment this ends
  } finally {
    Object.assign(state, { running: false, phase: null, names: null });
    book.count();
  }
}

/** One shop. Answers which prices moved. */
async function read(k: StoreKey, { mode, only, light }: Wish, now: string, signal: AbortSignal, progress: (share: number) => void): Promise<{ at: ArrayLike<number>; was: ArrayLike<number>; prices: number; fresh: number }> {
  const src = SOURCES[k]!;
  if (book.asksOnly(k)) return askOnly(k, { mode, only }, now, signal, progress);
  const shelf = book.shelves[k];
  const shop = new Shop(k, src.parallel, signal, 60, 30_000, 5, calm);
  const old = !shelf.at || Date.parse(now) - Date.parse(shelf.at) > FULL_EVERY * 86400_000;
  const whole = !shelf.at || (!only && (mode === 'full' || (old && !light)));
  const { at } = book.links[k];
  const linked = [...new Set(only ? only.map((i) => at[i]) : at)].filter((a) => a >= 0 && !(shelf.flags[a] & LEFT));
  // A few: asked one by one where a shop has no way to ask for a thousand
  const ask = src.prices ?? (only && src.ask && linked.length <= 2000 ? src.ask : null);
  if (!whole && ask) {
    const places = new Map(linked.map((a) => [textAt(shelf.ids, a), a]));
    const moves = { at: [] as number[], was: [] as number[] };
    await ask(shop, [...places.keys()], (list: Price[]) => reprice(shelf, places, list, moves), progress);
    if (only) for (const a of linked) book.asked.set(`${k}:${a}`, now);
    else shelf.priced = now;
    await book.saveShelf(k, false);
    return { ...moves, prices: linked.length, fresh: 0 };
  }
  if (!shelf.at) return firstRead(k, shop, now, signal, progress);
  const w = new ShelfWriter(shelf);
  const since = whole ? null : shelf.since;
  const out = await src.read({ shop, since, take: w.take, known: w.known, alias: w.alias, progress });
  if (signal.aborted) throw new Stopped('stopped');
  // A few products missing from the answers must not look like products that left the shop
  const { shelf: next, moves } = w.finish(out.whole && w.taken >= out.expected * 0.97, now, out.since ?? shelf.since);
  book.shelves[k] = next;
  book.linkCodes([k]);
  book.linkVouched([k]);
  await book.saveShelf(k, true);
  return { at: moves.at, was: moves.was, prices: w.taken, fresh: moves.fresh };
}
/** A short list: today's price of what is linked, and the other barcodes asked of the shop itself. Its catalogue is never read. */
async function askOnly(k: StoreKey, { mode, only }: Pick<Wish, 'mode' | 'only'>, now: string, signal: AbortSignal, progress: (share: number) => void): Promise<{ at: ArrayLike<number>; was: ArrayLike<number>; prices: number; fresh: number }> {
  const src = SOURCES[k]!;
  const shop = new Shop(k, src.quick ?? src.parallel, signal, 0, 30_000, 4);
  const shelf = book.shelves[k];
  const l = book.links[k];
  const mine = only ?? Array.from({ length: book.n }, (_, i) => i);
  const here = (i: number): boolean => l.at[i] >= 0 && !(shelf.flags[l.at[i]] & LEFT);
  const linked = [...new Set(mine.filter(here).map((i) => l.at[i]))];
  const places = new Map(linked.map((a) => [textAt(shelf.ids, a), a]));
  const moves = { at: [] as number[], was: [] as number[] };
  const again = Boolean(only) || mode === 'full' || !(Date.now() - Date.parse(kept.sought?.[k] ?? '') < AGAIN * 3600_000);
  const lost = mine.filter((i) => !here(i) && (again || l.tried[i] !== ASKED));
  const byCode = new Map<string, number[]>();
  for (const i of lost) { const c = book.ids[i].trim(); if (isCode(c)) byCode.set(c, [...(byCode.get(c) ?? []), i]); else l.tried[i] = ASKED; }
  const all = linked.length + byCode.size || 1;
  const found: Item[] = [];
  const gone: number[] = [];
  try {
    let done = 0;
    const take = (list: Price[]): void => { reprice(shelf, places, list, moves); progress((done += list.length) / all); };
    if (places.size) await (src.prices ? src.prices(shop, [...places.keys()], take, () => undefined) : src.ask!(shop, [...places.keys()], take));
    // One that left the shop may be there under a new number
    for (const a of linked) if (shelf.flags[a] & LEFT) for (const i of mine) if (l.at[i] === a && isCode(book.ids[i])) byCode.set(book.ids[i], [...(byCode.get(book.ids[i]) ?? []), i]);
    if (byCode.size) await src.seek!(shop, [...byCode.keys()], (codes, items) => {
      found.push(...items);
      for (const c of codes) gone.push(...byCode.get(c)!);
    }, (s) => progress((linked.length + s * byCode.size) / all));
    if (!only) keep({ sought: again ? { ...kept.sought, [k]: now } : kept.sought });
  } finally {
    // Stopped or cut off half way: what came is kept, and the rest is asked next time
    if (state.running && l === book.links[k]) {
      const wanted = new Set([...byCode.keys()].map((c) => Number(c)));
      const items = [...new Map(found.filter((x) => x.b?.some((c) => wanted.has(Number(c)))).map((x) => [x.i, x])).values()];
      if (items.length) {
        const w = new ShelfWriter(shelf);
        w.take(items);
        book.shelves[k] = w.finish(false, now, shelf.since).shelf;
      } else if (!only) shelf.priced = now;
      if (only) for (const a of linked) book.asked.set(`${k}:${a}`, now);
      for (const i of gone) l.tried[i] = ASKED;
      book.linkCodes([k]);
      await book.saveShelf(k, items.length > 0 || !shelf.at);
    }
  }
  if (signal.aborted) throw new Stopped('stopped');
  return { ...moves, prices: linked.length + found.length, fresh: 0 };
}
/** The first time takes minutes in a big shop: what has come is kept every half minute, so closing the app loses little. */
async function firstRead(k: StoreKey, shop: Shop, now: string, signal: AbortSignal, progress: (share: number) => void): Promise<{ at: number[]; was: number[]; prices: number; fresh: number }> {
  const src = SOURCES[k]!;
  let w = new ShelfWriter(book.shelves[k]);
  const seen = new Set<string>();
  let writing = Promise.resolve();
  let kept = Date.now();
  const store = (at: string, since: string | null): void => {
    const next = w.finish(false, now, since).shelf;
    next.at = at; // empty: not everything is here yet
    book.shelves[k] = next;
    book.linkCodes([k]);
    w = new ShelfWriter(next);
    writing = writing.then(() => book.saveShelf(k, true));
  };
  const out = await src.read({
    shop, since: null, progress, known: (id) => w.known(id), alias: (id, name) => w.alias(id, name),
    take: (items) => {
      for (const x of items) seen.add(x.i);
      w.take(items);
      if (Date.now() - kept > 30_000) { kept = Date.now(); store('', null); }
    },
  }).catch(async (e: unknown) => { if (seen.size) store('', null); await writing; throw e; });
  if (signal.aborted) { store('', null); await writing; throw new Stopped('stopped'); }
  store(seen.size >= out.expected * 0.97 ? now : '', out.since ?? null);
  book.linkVouched([k]);
  await writing;
  return { at: [], was: [], prices: seen.size, fresh: 0 };
}

// --- names ------------------------------------------------------------------------------------------------
/** How many names an item can be looked for with: more of them than last time, and it is worth another look. */
const voices = (i: number): number => {
  let n = isPlaceholder(book.names[i], book.ids[i]) ? 0 : 1;
  for (const k of BY_CODE) if (book.links[k].at[i] >= 0) n++;
  return n;
};
/** What is left to look for in one shop: items never tried or better named now, and the others in its new products. */
function todo(k: StoreKey): { i: Int32Array; since: Int32Array } {
  const l = book.links[k];
  const n = book.shelves[k].n;
  const { upTo } = l;
  const i: number[] = [];
  const since: number[] = [];
  for (let x = 0; x < book.n; x++) {
    if (l.sure[x] >= SURE_PCT) continue;
    const v = voices(x);
    if (!v) { l.tried[x] = 1; continue; }
    if (v + 1 > l.tried[x]) { i.push(x); since.push(0); } else if (upTo < n) { i.push(x); since.push(upTo); }
  }
  return { i: Int32Array.from(i), since: Int32Array.from(since) };
}
export function apply(k: StoreKey, h: Hit, v: number, since: number): void {
  const l = book.links[k];
  const s = book.shelves[k];
  const ok = (a: number): boolean => a < s.n && !(s.flags[a] & LEFT) && !book.refused(h.i, k, a);
  const his = h.at.findIndex((a) => ok(a) && book.vouched(h.i, k, a)); // the one he said is right comes first
  const pick = his >= 0 ? his : h.at.findIndex(ok);
  if (pick >= 0 && (!since || h.sure[pick] > l.sure[h.i])) {
    l.at[h.i] = h.at[pick];
    l.sure[h.i] = book.vouched(h.i, k, h.at[pick]) ? VOUCHED : h.sure[pick];
  } else if (!since) { l.at[h.i] = -1; l.sure[h.i] = 0; }
  l.tried[h.i] = v + 1;
}
/** Small bites, one shop after the other, and a rest after each: three threads at full speed left the phone nothing for him. */
const BATCH = 60;
const AT_ONCE = 1;
let turns = 0;
const inLine: (() => void)[] = [];
async function turn(job: () => Promise<void>): Promise<void> {
  if (turns >= AT_ONCE) await new Promise<void>((r) => inLine.push(r));
  else turns++;
  try { await job(); } finally { const next = inLine.shift(); if (next) next(); else turns--; }
}
/** Runs while the slower shops are still being read. */
function matching(signal: AbortSignal): { begin(): void; end(): Promise<void> } {
  let begun = false;
  const jobs: Promise<void>[] = [];
  const begin = (): void => {
    if (signal.aborted) return;
    begun = true;
    for (const k of BY_NAME) {
      if (jobsOf.has(k) || !(state.stores[k]?.state === 'done' || state.stores[k]?.state === 'failed') || !book.shelves[k].n) continue;
      jobsOf.add(k);
      jobs.push(turn(() => one(k, signal)).catch((e) => console.error(`${k}: names not matched`, e)));
    }
  };
  const jobsOf = new Set<StoreKey>();
  return { begin, end: async () => { if (begun) begin(); await Promise.all(jobs); } };
}
async function one(k: StoreKey, signal: AbortSignal): Promise<void> {
  const { i: list, since } = todo(k);
  const shelfN = book.shelves[k].n;
  if (!list.length) {
    if (book.links[k].upTo === shelfN) return;
    // Nothing to look for yet, but the first barcode scanned should not wait for the table to be made
    const w = new Worker(new URL('./match.worker.ts', import.meta.url), { type: 'module', name: `table-${k}` });
    try {
      await new Promise<void>((ok, no) => {
        signal.addEventListener('abort', () => ok(), { once: true });
        w.onerror = (e) => no(new Error(e.message));
        w.onmessage = (ev: MessageEvent<FromMatcher>) => { if (ev.data.t === 'ready') ok(); else if (ev.data.t === 'failed') no(new Error(ev.data.error)); };
        w.postMessage({ t: 'open', store: k } satisfies ToMatcher);
      });
    } finally { w.terminate(); }
    if (!signal.aborted) { book.links[k].upTo = shelfN; await book.saveLinks([k]); }
    return;
  }
  state.names ??= { done: 0, total: 0 };
  state.names.total += list.length;
  const length = book.n;
  const w = new Worker(new URL('./match.worker.ts', import.meta.url), { type: 'module', name: `names-${k}` });
  let saved = Date.now();
  try {
    await new Promise<void>((resolve, reject) => {
      const send = (m: ToMatcher): void => w.postMessage(m);
      let next = 0;
      let out = 0;
      const said = new Map<number, [number, number]>(); // item -> names it had when asked, and from where
      let sent = 0;
      const more = async (): Promise<void> => {
        if (sent) await new Promise((r) => setTimeout(r, Math.min(400, (Date.now() - sent) * 0.3)));
        await calm();
        if (signal.aborted || book.n < length) return void (out === 0 && resolve());
        while (out < 1 && next < list.length) {
          const jobs: Job[] = [];
          for (; next < list.length && jobs.length < BATCH; next++) {
            const i = list[next];
            said.set(i, [voices(i), since[next]]);
            jobs.push({ i, titles: book.titles(i), price: book.usualPrice(i), since: since[next] });
          }
          out++;
          sent = Date.now();
          send({ t: 'ask', jobs });
        }
        if (!out) resolve();
      };
      w.onerror = (e) => reject(new Error(e.message));
      signal.addEventListener('abort', () => resolve(), { once: true });
      w.onmessage = (ev: MessageEvent<FromMatcher>) => {
        if (signal.aborted) return;
        const m = ev.data;
        if (m.t === 'failed') reject(new Error(m.error));
        else if (m.t === 'ready') void more();
        else if (m.t === 'got') {
          out--;
          for (const h of m.hits) {
            const [v, from] = said.get(h.i)!;
            said.delete(h.i);
            if (h.i < book.n) apply(k, h, v, from);
          }
          state.names!.done += m.hits.length;
          show();
          if (Date.now() - saved > 15_000) {
            saved = Date.now();
            void book.saveLinks([k]);
          }
          void more();
        }
      };
      send({ t: 'open', store: k });
    });
    if (!signal.aborted) book.links[k].upTo = shelfN;
  } finally {
    w.terminate();
    await book.saveLinks([k]);
    book.count();
  }
}
let shown = 0;
/** Counting the whole list is quick, but not free: every ten seconds while matches come in. */
function show(): void {
  if (Date.now() - shown < 10_000) return;
  shown = Date.now();
  book.count();
}
