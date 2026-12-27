/** One item, now: what the phone already knows at once, then today's price from each shop as it answers. */
import type { StoreKey, StorePriceResult } from '../types';
import { SHOW, type NameIndex } from '../catalog/match';
import { Shop } from '../catalog/http';
import { SOURCES } from '../catalog/stores';
import { textAt } from '../catalog/pack';
import { ASKED, book, BY_CODE, BY_NAME, isPlaceholder, nothing, READ } from './book';
import { openNames } from './names';
import { LEFT, reprice, ShelfWriter } from './shelf';
import { apply, state } from './sync';

// --- progress, store by store, for the sheet that is open ----------------------------------------------------
interface Live { stores: Partial<Record<StoreKey, StorePriceResult | null>> }
const running = new Map<string, Live>();
export const liveStatus = (id: string): { busy: boolean } & Partial<Live> => {
  const l = running.get(id);
  return l ? { busy: true, ...l } : { busy: false };
};

/** The table of names is big: kept for five minutes after the last scan. */
const tables = new Map<StoreKey, { ix: Promise<NameIndex>; timer: ReturnType<typeof setTimeout> }>();
function names(k: StoreKey): Promise<NameIndex> {
  const t = tables.get(k);
  if (t) clearTimeout(t.timer);
  const ix = t?.ix ?? openNames(k);
  ix.catch(() => tables.delete(k));
  tables.set(k, { ix, timer: setTimeout(() => tables.delete(k), 300_000) });
  return ix;
}
/** The camera is opening: be ready before the first barcode is read. */
export function warm(): void { if (!state.running && book.byNameToo) for (const k of BY_NAME) if (book.shelves[k].n && !book.off.has(k)) void names(k).catch(() => undefined); }
export const dropNames = (): void => { for (const t of tables.values()) clearTimeout(t.timer); tables.clear(); };

async function byName(i: number, k: StoreKey, again: boolean): Promise<void> {
  const l = book.links[k];
  const titles = book.titles(i);
  if ((l.tried[i] && !again) || !titles.length) return;
  const hits = (await names(k)).candidates(titles, 4, book.usualPrice(i)).filter((x) => x.p >= SHOW);
  apply(k, { i, at: hits.map((x) => x.at), sure: hits.map((x) => Math.floor(x.p * 100)) }, titles.length, 0);
}

/** The nearest products of a shop without barcodes, for him to say which it is. */
export async function near(i: number, k: StoreKey): Promise<{ at: number; p: number }[]> {
  const titles = book.titles(i);
  const s = book.shelves[k];
  if (!BY_NAME.includes(k) || !s.n || !titles.length) return [];
  return (await names(k)).candidates(titles, 12, book.usualPrice(i)).filter((x) => x.at < s.n && !(s.flags[x.at] & LEFT) && s.price[x.at] > 0 && !book.refused(i, k, x.at)).slice(0, 5).map(({ at, p }) => ({ at, p }));
}

/** Today's price of one product; what cannot be asked stays as it is. */
async function priceNow(k: StoreKey, at: number, moves: { store: StoreKey; at: number[]; was: number[] }[]): Promise<void> {
  const s = book.shelves[k];
  const src = SOURCES[k]!;
  const id = textAt(s.ids, at);
  const shop = new Shop(k, 2, undefined, 0, 3000, 2);
  const m = { store: k, at: [] as number[], was: [] as number[] };
  const take = (list: Parameters<typeof reprice>[2]): void => reprice(s, new Map([[id, at]]), list, m);
  if (src.ask) await src.ask(shop, [id], take);
  else await src.prices!(shop, [id], take, () => undefined);
  book.asked.set(`${k}:${at}`, new Date().toISOString());
  moves.push(m);
}

const saving = new Map<StoreKey, ReturnType<typeof setTimeout>>();
const saveSoon = (k: StoreKey): void => {
  clearTimeout(saving.get(k));
  saving.set(k, setTimeout(() => void book.saveShelf(k, false).catch((e) => console.error('price not saved', e)), 4000));
};

/** On sale since the shop was last read: its shelf gets the one product, and from now on it is updated like the rest. */
async function newHere(i: number, k: StoreKey): Promise<boolean> {
  const { find } = SOURCES[k]!;
  if (!find || !book.code[i] || state.running) return false;
  const x = await find(new Shop(k, 1, undefined, 0, 3000, 1), book.ids[i]);
  if (!x && !state.running) book.links[k].tried[i] = ASKED;
  if (!x || state.running) return false;
  const s = book.shelves[k];
  const w = new ShelfWriter(s);
  w.take([x]);
  book.shelves[k] = w.finish(false, s.priced || new Date().toISOString(), s.since).shelf;
  book.linkCodes([k], i, i + 1);
  await book.saveShelf(k, true);
  return book.links[k].at[i] >= 0;
}

/** Asks the shops about item `i`. `again`: look for its name anew (after a wrong match was removed). */
export async function look(i: number, stores: readonly StoreKey[] = READ, again = false, /** false: only where it is known already, or by barcode */ seek = true): Promise<void> {
  stores = stores.filter((k) => !book.off.has(k));
  const id = book.ids[i];
  const live: Live = { stores: Object.fromEntries(stores.map((k) => [k, null])) };
  running.set(id, live);
  const moves: { store: StoreKey; at: number[]; was: number[] }[] = [];
  const show = (k: StoreKey): void => { live.stores[k] = book.result(i, k); };
  const one = async (k: StoreKey, first: Promise<unknown>): Promise<void> => {
    try {
      const s = book.shelves[k];
      if (!s.n && (state.running || !book.asksOnly(k))) { // this shop was never read on this phone
        const src = SOURCES[k]!;
        if (!src.find || !book.code[i]) return; // nobody was asked, so nothing is said
        const x = await src.find(new Shop(k, 1, undefined, 0, 3000, 2), id);
        const known = book.loose.get(id) ?? {};
        book.loose.set(id, { ...known, [k]: x ? { ...nothing(k, new Date().toISOString()), found: true, price: x.p, originalPrice: x.o ?? null, discountPct: x.o ? Math.round((1 - x.p / x.o) * 100) : null, title: x.n, url: x.u ? src.page + x.u : null, imageUrl: x.m ? src.image + x.m : null, inStock: x.x ? false : null, matchMethod: 'barcode', confidence: 100, engine: 'live' } : nothing(k, new Date().toISOString()) });
        return show(k);
      }
      if (BY_NAME.includes(k) && seek) {
        await first; // what the other shops call it helps to find it
        await byName(i, k, again);
      }
      if (book.links[k].at[i] < 0 && BY_CODE.includes(k) && await newHere(i, k)) return show(k);
      const at = book.links[k].at[i];
      if (at < 0) return show(k);
      live.stores[k] = book.result(i, k); // the last known price at once
      await priceNow(k, at, moves);
      show(k);
      saveSoon(k);
    } catch (e) {
      const r = book.result(i, k);
      live.stores[k] = r?.found ? r : { ...nothing(k, new Date().toISOString()), matchMethod: 'error', error: e instanceof Error ? e.message : String(e) };
    }
  };
  try {
    if (again) book.linkCodes(stores.filter((k) => BY_CODE.includes(k)), i, i + 1);
    const asking = new Set(stores.filter((k) => BY_CODE.includes(k) && (!book.shelves[k].n || book.links[k].at[i] < 0)));
    const codes = Promise.all([...asking].map((k) => one(k, Promise.resolve())));
    await Promise.all([codes, ...stores.filter((k) => !asking.has(k)).map((k) => one(k, codes))]);
    christen(i);
    if (moves.some((m) => m.at.length)) book.log(new Date().toISOString(), moves);
  } finally {
    running.delete(id);
    book.count();
    void book.saveLinks(stores.filter((k) => BY_NAME.includes(k))).catch(() => undefined);
  }
}
/** A barcode typed or scanned gets the name the shops know it by. */
export function christen(i: number): void {
  if (!isPlaceholder(book.names[i], book.ids[i])) return;
  const name = book.titles(i)[0] ?? Object.values(book.loose.get(book.ids[i]) ?? {}).find((r) => r?.found && r.title)?.title;
  if (!name) return;
  const brand = BY_CODE.map((k) => ({ k, at: book.links[k].at[i] })).filter((x) => x.at >= 0).map(({ k, at }) => book.shelves[k].brands[book.shelves[k].brandOf[at]]).find(Boolean);
  book.rename(i, { name: name.slice(0, 300), ...(brand ? { brand } : {}) });
}

export async function lookup(id: string, name = ''): Promise<number> {
  let i = book.find(id);
  if (i < 0) {
    book.add([{ id, name: name || `منتج باركود ${id}`, brand: '', category: '', size: '' }], true);
    i = book.find(id);
  }
  await look(i, READ, false, book.byNameToo);
  await book.saveList();
  return i;
}

