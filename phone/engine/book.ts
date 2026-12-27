/**
 * The user's list, what each item is in every shop, and all the questions the screens ask about them. Built for
 * 80,000 items: numbers live in flat arrays, a screen gets only the page it shows.
 */
import { BY_HAND, STORE_KEYS, type ProductItem, type ProductPriceRecord, type StoreKey, type StorePriceResult } from '../types';
import { MATCH_VERSION, SURE } from '../catalog/match';
import { textAt } from '../catalog/pack';
import { SOURCES } from '../catalog/stores';
import { plain } from '../catalog/text';
import { isOld, MANUAL, manualKeys, manualPrice } from '../manual';
import { barKey } from '../bar-key';
import { catGet, catWrite, kvGet, kvSet, ownGet } from '../storage';
import { confirmedIn, isConfirmed, isRejected } from '../rejects';
import { digits, emptyShelf, itemOf, LEFT, OUT, placeOf, type Shelf } from './shelf';
import type { OwnData } from './own';

export const READ = STORE_KEYS.filter((k) => SOURCES[k]);
export const BY_CODE = READ.filter((k) => SOURCES[k]!.codes);
export const BY_NAME = READ.filter((k) => !SOURCES[k]!.codes);
const CHUNK = 4000;
/** Up to here a shop is asked about his items themselves; above it reading the whole shop is quicker. */
const SHORT = 1000;
/** A price is shown for this long. */
const GOOD_FOR = 48 * 3600_000;
/** `tried` of an item whose barcode was asked of the shop itself, and is not there. */
export const ASKED = 2;
const BARCODE = 100;
/** As sure as he is: he looked at it and said so. */
export const VOUCHED = 99;
const SURE_PCT = Math.round(SURE * 100);

interface Chunk { ids: string[]; names: string[]; brands: string[]; cats: string[]; sizes: string[]; added: number[] }
/**
 * `sure`: 100 by barcode, else how sure the names make it. `tried`: with how many names it was looked for, and
 * `upTo` how many of the shop's products there were then.
 */
export interface Link { at: Int32Array; sure: Uint8Array; tried: Uint8Array; upTo: number }
/** Price changes of one update, for items on the list only. */
export interface Log { t: string; store: Uint8Array; at: Int32Array; was: Int32Array; now: Int32Array }
export interface Query { q?: string; status?: string; /** its number in brandsNow() */ brand?: number; category?: string; winner?: string; sort?: string; /** only what he has in stock */ stock?: boolean }
export interface Kpis {
  total: number; found: number; none: number; waiting: number; many: number; gaps: number; review: number; avgSpread: number;
  wins: Record<StoreKey, number>; hits: Record<StoreKey, number>;
}

const longer = <T extends Int32Array | Uint8Array | Float64Array>(a: T, n: number, fill = 0): T => {
  const out = new (a.constructor as new (n: number) => T)(n);
  out.set(a.subarray(0, Math.min(a.length, n)));
  if (fill && n > a.length) out.fill(fill, a.length);
  return out;
};
export const isPlaceholder = (name: string, id: string): boolean => !name || name === id || /^منتج\s*باركود/.test(name);

class Book {
  ids: string[] = []; names: string[] = []; brands: string[] = []; cats: string[] = []; sizes: string[] = []; added: number[] = [];
  code = new Float64Array(0);
  /** in stock, when his file says so */ qty: Int32Array | null = null;
  private place = new Map<string, number>();
  private dirty = new Set<number>();
  private savedChunks = 0;
  shelves = {} as Record<StoreKey, Shelf>;
  links = {} as Record<StoreKey, Link>;
  logs: Log[] = [];
  /** grows with every change a screen would want to know about */ seq = 1;
  /** answers for shops this phone has not read yet, asked one barcode at a time */ loose = new Map<string, Partial<Record<StoreKey, StorePriceResult>>>();
  /** products asked for on their own since their shop's last update */ asked = new Map<string, string>();

  /** names are to be looked for anew, since more is found now */ rematch = false;
  /** shops he turned off: not read, not searched, not compared */ off = new Set<StoreKey>();
  /** After a barcode: look in the shops without barcodes by name too. Off, a scan ends sooner. */ byNameToo = true;
  async setByName(on: boolean): Promise<void> { this.byNameToo = on; await kvSet('scan-names', on); }
  /** Shops nobody has looked in for this item by its name yet. */
  unsought(i: number): StoreKey[] { return BY_NAME.filter((k) => !this.off.has(k) && this.shelves[k].n > 0 && this.links[k].at[i] < 0 && !this.links[k].tried[i] && !this.nameless(i)); }
  async setOff(list: StoreKey[]): Promise<void> {
    this.off = new Set(list);
    await kvSet('off', list);
    this.count();
  }

  /** This shop is only asked about the items of the list, its catalogue is not read. */
  asksOnly(k: StoreKey): boolean { return this.n <= SHORT && Boolean(SOURCES[k]?.seek); }
  /** Not linked, and nobody asked the shop yet. */
  private open(i: number, k: StoreKey): boolean { return this.links[k].tried[i] !== ASKED && !this.shelves[k].at && Boolean(SOURCES[k]!.codes); }
  /** Shops whose prices are two days old: better none than those, until they are asked again. */ expired = new Set<StoreKey>();
  /** Looked at by the clock. True when something changed. */
  expire(): boolean {
    const now = new Set(READ.filter((k) => this.shelves[k].n > 0 && this.shelves[k].priced && Date.now() - Date.parse(this.shelves[k].priced) > GOOD_FOR));
    const same = now.size === this.expired.size && [...now].every((k) => this.expired.has(k));
    this.expired = now;
    return !same;
  }
  gone(k: StoreKey, at: number): boolean { return this.expired.has(k) && !this.asked.has(`${k}:${at}`); }
  /** Everything there is to know for this list is here. */
  known(k: StoreKey): boolean {
    if (this.shelves[k].at) return true;
    if (!this.asksOnly(k)) return false;
    for (let i = 0; i < this.n; i++) if (this.links[k].at[i] < 0 && this.open(i, k)) return false;
    return true;
  }

  get n(): number { return this.ids.length; }
  find(id: string): number { return this.place.get(id) ?? -1; }
  get ready(): boolean { return BY_CODE.some((k) => this.shelves[k].n > 0); }

  // --- loading and saving ----------------------------------------------------------------------------
  async load(): Promise<void> {
    const same = new Map<string, string>();
    const one = (s: string): string => same.get(s) ?? (same.set(s, s), s); // thousands of items share a brand
    const chunks = (await catGet<number>('list')) ?? 0;
    for (let c = 0; c < chunks; c++) {
      const d = await catGet<Chunk>(`list:${c}`);
      if (!d) break;
      for (let i = 0; i < d.ids.length; i++) {
        this.ids.push(d.ids[i]); this.names.push(d.names[i]); this.brands.push(one(d.brands[i])); this.cats.push(one(d.cats[i])); this.sizes.push(one(d.sizes[i])); this.added.push(d.added[i]);
      }
    }
    this.savedChunks = chunks;
    this.index();
    for (const k of READ) {
      const [text, num, link] = await Promise.all([catGet<Partial<Shelf>>(`shelf:${k}`), catGet<Partial<Shelf>>(`price:${k}`), catGet<Link>(`link:${k}`)]);
      // Prices are written far more often than names; a pair that does not fit is as good as none
      this.shelves[k] = text && num && num.price?.length === text.n ? ({ ...text, ...num } as Shelf) : emptyShelf(k);
      this.links[k] = this.fit(link);
    }
    // Until 2.0.17 half of Al-Nahdi was taken for out of stock
    this.shelves.nahdi.flags.forEach((f, a, all) => { if (f & OUT) all[a] = f & ~OUT; });
    if ((await catGet<number>('match')) !== MATCH_VERSION) {
      for (const k of BY_NAME) { const l = this.links[k]; for (let i = 0; i < this.n; i++) if (l.at[i] < 0) l.tried[i] = 0; }
      await catWrite([['match', MATCH_VERSION], ...BY_NAME.map((k): [string, unknown] => [`link:${k}`, this.links[k]])]);
      this.rematch = this.n > 0;
    }
    this.logs = (await catGet<Log[]>('logs')) ?? [];
    this.off = new Set(await kvGet<StoreKey[]>('off'));
    this.byNameToo = (await kvGet<boolean>('scan-names')) !== false;
    this.qty = (await catGet<Int32Array>('qty')) ?? null;
    this.count();
  }
  private fit(l: Link | undefined): Link {
    const n = this.n;
    if (!l) return { at: new Int32Array(n).fill(-1), sure: new Uint8Array(n), tried: new Uint8Array(n), upTo: 0 };
    return l.at.length === n ? l : { at: longer(l.at, n, -1), sure: longer(l.sure, n), tried: longer(l.tried, n), upTo: l.upTo };
  }
  private index(): void {
    this.place = new Map(this.ids.map((id, i) => [id, i]));
    this.code = Float64Array.from(this.ids, (id) => (/^\d{6,14}$/.test(id.trim()) ? digits(id) : 0));
    this.norm = [];
    this.shopText = [];
    this.byName = null;
  }
  async saveList(): Promise<void> {
    const chunks = Math.ceil(this.n / CHUNK);
    const put: [string, unknown][] = [['list', chunks]];
    for (const c of this.dirty) {
      if (c >= chunks) continue;
      const cut = <T>(a: T[]): T[] => a.slice(c * CHUNK, (c + 1) * CHUNK);
      put.push([`list:${c}`, { ids: cut(this.ids), names: cut(this.names), brands: cut(this.brands), cats: cut(this.cats), sizes: cut(this.sizes), added: cut(this.added) } satisfies Chunk]);
    }
    const drop = Array.from({ length: Math.max(0, this.savedChunks - chunks) }, (_, i) => `list:${chunks + i}`);
    this.dirty.clear();
    this.savedChunks = chunks;
    await catWrite(put, drop);
  }
  saveLinks(keys: readonly StoreKey[] = READ): Promise<void> {
    return catWrite(keys.map((k) => [`link:${k}`, this.links[k]]));
  }
  /** Names and barcodes when the shop was read, prices always; with the links that may have moved. */
  saveShelf(k: StoreKey, texts: boolean): Promise<void> {
    const { at, priced, since, price, old, flags, offers, ...text } = this.shelves[k];
    return catWrite([[`price:${k}`, { at, priced, since, price, old, flags, offers }], [`link:${k}`, this.links[k]], ...(texts ? [[`shelf:${k}`, text] as [string, unknown]] : [])]);
  }

  // --- the list ------------------------------------------------------------------------------------
  /** Adds what is new, and gives a real name to what had none. Answers how many were added. */
  add(items: ProductItem[], single = false): number {
    const from = this.n;
    const last = single ? Math.max(0, this.added.reduce((a, b) => Math.max(a, b), 0)) + 1 : 0;
    for (const p of items) {
      const at = this.place.get(p.id);
      if (at !== undefined) {
        if (!isPlaceholder(p.name, p.id) && (isPlaceholder(this.names[at], p.id) || !single)) this.rename(at, p);
        continue;
      }
      this.place.set(p.id, this.n);
      this.ids.push(p.id); this.names.push(p.name); this.brands.push(p.brand); this.cats.push(p.category); this.sizes.push(p.size); this.added.push(last);
    }
    const added = this.n - from;
    if (added) {
      for (let c = Math.floor(from / CHUNK); c <= Math.floor((this.n - 1) / CHUNK); c++) this.dirty.add(c);
      const code = longer(this.code, this.n);
      for (let i = from; i < this.n; i++) code[i] = /^\d{6,14}$/.test(this.ids[i].trim()) ? digits(this.ids[i]) : 0;
      this.code = code;
      for (const k of READ) this.links[k] = this.fit(this.links[k]);
      if (this.own) this.own = null; // laid out along the list: read again when asked for
    }
    this.byName = null;
    if (this.qty && added) this.qty = longer(this.qty, this.n);
    this.linkCodes(BY_CODE, from);
    this.linkVouched();
    this.count();
    return added;
  }
  rename(at: number, p: Partial<ProductItem>): void {
    if (p.name && p.name !== this.names[at]) { this.names[at] = p.name; delete this.norm[at]; this.byName = null; }
    if (p.brand) this.brands[at] = p.brand;
    if (p.category) this.cats[at] = p.category;
    if (p.size) this.sizes[at] = p.size;
    this.dirty.add(Math.floor(at / CHUNK));
  }
  replace(items: ProductItem[]): void {
    this.ids = []; this.names = []; this.brands = []; this.cats = []; this.sizes = []; this.added = [];
    this.place = new Map();
    this.code = new Float64Array(0);
    this.norm = [];
    this.shopText = [];
    for (let c = 0; c < this.savedChunks; c++) this.dirty.add(c);
    for (const k of READ) this.links[k] = this.fit(undefined);
    this.own = null;
    this.qty = null;
    this.loose.clear();
    this.add(items);
  }
  /** `qty` runs along `items`, which are on the list by now. */
  async stock(items: ProductItem[], qty: number[] | null): Promise<void> {
    if (qty) {
      this.qty ??= new Int32Array(this.n);
      items.forEach((x, k) => { const i = this.find(x.id); if (i >= 0) this.qty![i] = qty[k]; });
    }
    await catWrite(this.qty ? [['qty', this.qty]] : [], this.qty ? [] : ['qty']);
    this.answers.clear();
    this.facts.clear();
  }
  /** Takes items off the list; everything laid out along it moves up. */
  async remove(gone: Set<number>): Promise<void> {
    const keep = Int32Array.from({ length: this.n }, (_, i) => i).filter((i) => !gone.has(i));
    const cut = <T>(a: T[]): T[] => Array.from(keep, (i) => a[i]);
    this.ids = cut(this.ids); this.names = cut(this.names); this.brands = cut(this.brands); this.cats = cut(this.cats); this.sizes = cut(this.sizes); this.added = cut(this.added);
    for (const k of READ) {
      const l = this.links[k];
      this.links[k] = { at: keep.map((i) => l.at[i]), sure: Uint8Array.from(keep, (i) => l.sure[i]), tried: Uint8Array.from(keep, (i) => l.tried[i]), upTo: l.upTo };
    }
    if (this.qty) this.qty = keep.map((i) => this.qty![i]);
    this.index();
    this.own = null;
    for (let c = 0; c < this.savedChunks; c++) this.dirty.add(c);
    this.count();
    await this.saveList();
    await catWrite([...READ.map((k): [string, unknown] => [`link:${k}`, this.links[k]]), ...(this.qty ? [['qty', this.qty] as [string, unknown]] : [])]);
  }
  product(i: number): ProductItem {
    return { id: this.ids[i], name: this.names[i], brand: this.brands[i], category: this.cats[i], size: this.sizes[i] };
  }

  // --- links -----------------------------------------------------------------------------------------
  /** Items to the products that carry their very barcode. Cheap enough to do again after every read. */
  linkCodes(keys: readonly StoreKey[], from = 0, to = this.n): void {
    for (const k of keys) {
      const s = this.shelves[k];
      const l = this.links[k];
      if (!s.n || !SOURCES[k]!.codes) continue;
      for (let i = from; i < to; i++) {
        const at = placeOf(s, this.code[i]);
        const ok = at >= 0 && !this.refused(i, k, at);
        l.at[i] = ok ? at : -1;
        l.sure[i] = ok ? BARCODE : 0;
        if (ok || l.tried[i] !== ASKED) l.tried[i] = 1;
      }
    }
  }
  /** What he picked himself stands, wherever the list or the shelf comes from. */
  linkVouched(keys: readonly StoreKey[] = BY_NAME): void {
    for (const k of keys) {
      const s = this.shelves[k];
      const want = new Map<string, number[]>();
      for (const [id, url] of confirmedIn(k)) {
        const i = this.find(id);
        if (i >= 0 && this.links[k].sure[i] !== VOUCHED) want.set(url, [...(want.get(url) ?? []), i]);
      }
      if (!want.size || !s?.n) continue;
      const base = SOURCES[k]!.page;
      for (let a = 0; a < s.n && want.size; a++) {
        const u = textAt(s.pages, a);
        const mine = want.get(u.startsWith('https://') ? u : base + u);
        if (!mine || s.flags[a] & LEFT) continue;
        for (const i of mine) { this.links[k].at[i] = a; this.links[k].sure[i] = VOUCHED; this.links[k].tried[i] = 10; }
      }
    }
  }
  refused(i: number, k: StoreKey, at: number): boolean {
    if (!isRejected.any(this.ids[i])) return false;
    const x = itemOf(this.shelves[k], at);
    return isRejected(this.ids[i], { store: k, url: x.url, title: x.n } as StorePriceResult);
  }
  vouched(i: number, k: StoreKey, at: number): boolean {
    return isConfirmed.any(this.ids[i]) && isConfirmed(this.ids[i], k, itemOf(this.shelves[k], at).url);
  }
  /** What the shops with barcodes call this very product, after the user's own name for it. */
  titles(i: number): string[] {
    const out = isPlaceholder(this.names[i], this.ids[i]) ? [] : [this.names[i]];
    for (const k of BY_CODE) {
      const at = this.links[k].at[i];
      if (at < 0) continue;
      const x = itemOf(this.shelves[k], at);
      out.push(x.n);
      if (x.a) out.push(...x.a.split(' | '));
    }
    return [...new Set(out)].slice(0, 9);
  }
  nameless(i: number): boolean { return isPlaceholder(this.names[i], this.ids[i]) && !BY_CODE.some((k) => this.links[k].at[i] >= 0); }
  /** What it costs in the shops that are sure of it, for telling a bottle from a carton. */
  usualPrice(i: number): number {
    const all: number[] = [];
    for (const k of BY_CODE) {
      const at = this.links[k].at[i];
      if (at >= 0 && this.shelves[k].price[at]) all.push(this.shelves[k].price[at] / 100);
    }
    if (!all.length) return this.own?.sale[i] ? this.own.sale[i] / 100 : 0;
    return all.sort((a, b) => a - b)[all.length >> 1];
  }

  // --- one item -------------------------------------------------------------------------------------
  result(i: number, k: StoreKey): StorePriceResult | null {
    const id = this.ids[i];
    if (BY_HAND.includes(k)) return byHand(k, id, isPlaceholder(this.names[i], id) ? this.titles(i)[0] ?? '' : this.names[i]);
    const s = this.shelves[k];
    const l = this.links[k];
    if (!s?.n) return this.loose.get(id)?.[k] ?? (l.tried[i] === ASKED && SOURCES[k]!.codes ? nothing(k, s.priced) : null);
    const at = l.at[i];
    // Not looked for yet, a shop read only in part, or no name to look with: none of these is "not there"
    if (at < 0 && (!l.tried[i] || (SOURCES[k]!.codes ? this.open(i, k) : !s.at) || (!SOURCES[k]!.codes && this.nameless(i)))) return null;
    if (at >= 0 && this.gone(k, at)) return null;
    if (at < 0 || s.flags[at] & LEFT || !s.price[at]) return nothing(k, s.priced);
    const r = resultOf(s, at, l.sure[i]);
    r.scrapedAt = this.asked.get(`${k}:${at}`) ?? r.scrapedAt;
    return r;
  }
  record(i: number): ProductPriceRecord | null {
    if (!this.ready && !this.loose.has(this.ids[i])) return null;
    const stores: ProductPriceRecord['stores'] = {};
    let updated = '';
    for (const k of STORE_KEYS) {
      const r = this.off.has(k) ? null : this.result(i, k);
      if (!r) continue;
      stores[k] = r;
      if (r.found && r.scrapedAt > updated) updated = r.scrapedAt;
    }
    const updatedAt = updated || this.shelves.daralamirat.priced;
    const all = STORE_KEYS.filter((k) => stores[k]?.found && stores[k]!.price);
    // An approximate match, or one that cannot be bought now, decides only when there is nothing better
    const sure = all.filter((k) => stores[k]!.matchMethod !== 'name_fuzzy' && stores[k]!.inStock !== false && !stores[k]!.old);
    const from = sure.length ? sure : all;
    const low = from.reduce<StoreKey | null>((a, k) => (a === null || stores[k]!.price! < stores[a]!.price! ? k : a), null);
    const high = from.length ? Math.max(...from.map((k) => stores[k]!.price!)) : null;
    const lowest = low ? stores[low]!.price : null;
    return { productId: this.ids[i], stores, lowestStore: low, lowestPrice: lowest, highestPrice: high, spread: low ? Math.round((high! - lowest!) * 100) / 100 : null, availableCount: all.length, updatedAt };
  }

  // --- numbers for the whole list -------------------------------------------------------------------
  low = new Int32Array(0); high = new Int32Array(0); lowAt = new Uint8Array(0); found = new Uint8Array(0);
  /** 1: decided by sure, buyable prices; 2: has an approximate match; 4: not looked for everywhere yet */ marks = new Uint8Array(0);
  count(): void {
    this.expire();
    const n = this.n;
    const low = new Int32Array(n);
    const high = new Int32Array(n);
    const any = new Int32Array(n);
    const anyHigh = new Int32Array(n);
    const lowAt = new Uint8Array(n).fill(255);
    const anyAt = new Uint8Array(n).fill(255);
    const found = new Uint8Array(n);
    const marks = new Uint8Array(n);
    const put = (i: number, p: number, s: number, good: boolean): void => {
      found[i]++;
      if (!any[i] || p < any[i]) { any[i] = p; anyAt[i] = s; }
      if (p > anyHigh[i]) anyHigh[i] = p;
      if (!good) return;
      if (!low[i] || p < low[i]) { low[i] = p; lowAt[i] = s; }
      if (p > high[i]) high[i] = p;
    };
    STORE_KEYS.forEach((k, s) => {
      if (this.off.has(k)) return;
      if (BY_HAND.includes(k)) {
        for (const id of manualKeys(k)) {
          const i = this.find(id);
          if (i >= 0) put(i, Math.round(manualPrice(k, id)!.price * 100), s, !isOld(manualPrice(k, id)!));
        }
        return;
      }
      const shelf = this.shelves[k];
      const { at, sure, tried } = this.links[k];
      if (!shelf.n) {
        for (let i = 0; i < n; i++) if (!SOURCES[k]!.codes || this.open(i, k)) marks[i] |= 4;
        for (const [id, got] of this.loose) {
          const i = got[k]?.found ? this.find(id) : -1;
          if (i >= 0) put(i, Math.round(got[k]!.price! * 100), s, true);
        }
        return;
      }
      for (let i = 0; i < n; i++) {
        const a = at[i];
        if (a < 0) { if (!tried[i] || (SOURCES[k]!.codes && this.open(i, k))) marks[i] |= 4; continue; }
        if (this.gone(k, a)) { marks[i] |= 4; continue; }
        const p = shelf.price[a];
        if (!p || shelf.flags[a] & LEFT) continue;
        const certain = sure[i] >= SURE_PCT;
        if (!certain) marks[i] |= 2;
        put(i, p, s, certain && !(shelf.flags[a] & OUT));
      }
    });
    for (let i = 0; i < n; i++) {
      if (low[i]) marks[i] |= 1;
      else if (any[i]) { low[i] = any[i]; high[i] = anyHigh[i]; lowAt[i] = anyAt[i]; }
    }
    Object.assign(this, { low, high, lowAt, found, marks });
    this.seq++;
    this.facts.clear();
    this.answers.clear();
  }
  private facts = new Map<boolean, Kpis>();
  kpis(stock = false): Kpis {
    const only = stock && this.qty;
    const known = this.facts.get(Boolean(only));
    if (known) return known;
    const zero = (): Record<StoreKey, number> => Object.fromEntries(STORE_KEYS.map((k) => [k, 0])) as Record<StoreKey, number>;
    const k: Kpis = { total: 0, found: 0, none: 0, waiting: 0, many: 0, gaps: 0, review: 0, avgSpread: 0, wins: zero(), hits: zero() };
    let spreads = 0;
    let sum = 0;
    for (let i = 0; i < this.n; i++) {
      if (only && !(only[i] > 0)) continue;
      k.total++;
      if (!this.found[i]) { if (this.marks[i] & 4) k.waiting++; else k.none++; continue; }
      k.found++;
      if (this.found[i] >= 5) k.many++;
      if (this.marks[i] & 2) k.review++;
      k.wins[STORE_KEYS[this.lowAt[i]]]++;
      if (this.found[i] > 1) {
        const d = this.high[i] - this.low[i];
        sum += d;
        spreads++;
        if (d >= 300) k.gaps++;
      }
    }
    for (const s of READ) {
      const l = this.links[s];
      const f = this.shelves[s].flags;
      let c = 0;
      for (let i = 0; i < this.n; i++) if (l.at[i] >= 0 && !(f[l.at[i]] & LEFT)) c++;
      k.hits[s] = c;
    }
    for (const s of BY_HAND) k.hits[s] = manualKeys(s).filter((id) => this.find(id) >= 0).length;
    k.avgSpread = spreads ? sum / spreads / 100 : 0;
    this.facts.set(Boolean(only), k);
    return k;
  }

  // --- the list as asked for -------------------------------------------------------------------------
  private norm: string[] = [];
  private shopText: string[] = [];
  private byName: Int32Array | null = null;
  private answers = new Map<string, Int32Array>();
  private text(i: number): string {
    return (this.norm[i] ??= `${plain(this.names[i])} ${plain(this.brands[i])}`);
  }
  /** What a shop calls it, in Arabic and English: for a word his own name for it does not have. */
  private shopsSay(i: number): string {
    if (this.shopText[i] !== undefined) return this.shopText[i];
    let said = '';
    for (const k of ['niceone', 'whites', 'united', 'lemon', 'daralamirat'] as StoreKey[]) {
      const at = this.links[k].at[i];
      if (at < 0) continue;
      const x = itemOf(this.shelves[k], at);
      said = plain(`${x.n} ${x.a ?? ''} ${this.shelves[k].brands[this.shelves[k].brandOf[at]] ?? ''}`);
      if (x.a) break; // both languages
    }
    return (this.shopText[i] = said);
  }
  /** `brandOf`: the brand of each item, when one is asked for. */
  select(query: Query, brandOf?: Int32Array): Int32Array {
    const key = JSON.stringify([query.q?.trim() || '', query.status || 'all', query.brand ?? '', query.category || '', query.winner || '', query.sort || 'default', Boolean(query.stock)]);
    const known = this.answers.get(key);
    if (known) return known;
    const q = plain((query.q || '').trim()).replace(/\s+/g, ' ');
    const words = q ? q.split(' ') : [];
    const number = /^[\d-]{3,}$/.test(q) ? q.replace(/-/g, '').replace(/^0+/, '') : '';
    const winner = query.winner && query.winner !== 'all' ? STORE_KEYS.indexOf(query.winner as StoreKey) : -1;
    const { status = 'all', brand, category } = query;
    const only = query.stock ? this.qty : null;
    let out = new Int32Array(this.n);
    let c = 0;
    const seek = (hit: (i: number) => boolean): void => { for (let i = 0; i < this.n; i++) {
      if (only && !(only[i] > 0)) continue;
      if (brand !== undefined && brandOf && brandOf[i] !== brand) continue;
      if (category && this.cats[i] !== category) continue;
      if (winner >= 0 && this.lowAt[i] !== winner) continue;
      if (status !== 'all' && !this.is(i, status)) continue;
      if (hit(i)) out[c++] = i;
    } };
    seek((i) => (number ? this.ids[i].includes(number) || this.text(i).includes(number) : !words.length || words.every((w) => this.text(i).includes(w)) || this.ids[i].toLowerCase().includes(q)));
    if (!c && words.length && !number) {
      // Nothing by his own names: with what the shops call it, then with one letter too many in each word
      const bare = words.map((w) => (/^ال.{3,}/.test(w) ? w.slice(2) : w));
      const all = (i: number): string => `${this.text(i)} ${this.shopsSay(i)}`;
      seek((i) => { const t = all(i); return bare.every((w) => t.includes(w)); });
      if (!c && bare.some((w) => w.length > 4)) {
        const near = bare.map((w) => (w.length > 4 ? Array.from(w, (_, j) => w.slice(0, j) + w.slice(j + 1)) : [w]));
        seek((i) => { const t = all(i); return near.every((ways) => ways.some((w) => t.includes(w))); });
      }
    }
    out = out.slice(0, c);
    this.sort(out, query.sort || 'default');
    if (this.answers.size > 8) this.answers.delete(this.answers.keys().next().value!);
    this.answers.set(key, out);
    return out;
  }
  private is(i: number, status: string): boolean {
    switch (status) {
      case 'found': return this.found[i] > 0;
      case 'none': return this.found[i] === 0;
      case 'many': return this.found[i] >= 5;
      case 'gaps': return this.found[i] > 1 && this.high[i] - this.low[i] >= 300;
      case 'review': return Boolean(this.marks[i] & 2);
      default: return true;
    }
  }
  private sort(a: Int32Array, how: string): void {
    if (how === 'spread_desc') a.sort((x, y) => (this.high[y] - this.low[y]) - (this.high[x] - this.low[x]) || x - y);
    else if (how === 'lowest_asc') a.sort((x, y) => (this.low[x] || 2e9) - (this.low[y] || 2e9) || x - y);
    else if (how === 'avail_desc') a.sort((x, y) => this.found[y] - this.found[x] || x - y);
    else if (how === 'name_asc') {
      if (!this.byName) {
        const by = new Intl.Collator('ar').compare;
        const order = Int32Array.from(this.ids, (_, i) => i).sort((x, y) => by(this.names[x], this.names[y]));
        this.byName = new Int32Array(this.n);
        order.forEach((i, rank) => { this.byName![i] = rank; });
      }
      const rank = this.byName;
      a.sort((x, y) => rank[x] - rank[y]);
    } else if (this.added.some((x) => x > 0)) a.sort((x, y) => this.added[y] - this.added[x] || x - y);
  }

  // --- the user's own prices --------------------------------------------------------------------------
  /** Laid out along the list. */
  own: { file: string; at: string; total: number; sale: Int32Array; cost: Int32Array; supplier: Int32Array; suppliers: string[] } | null = null;
  private ownNone = false;
  async loadOwn(again = false): Promise<NonNullable<Book['own']> | null> {
    if (again) { this.own = null; this.ownNone = false; }
    if (this.own || this.ownNone) return this.own;
    const text = await ownGet<string>('prices');
    if (!text) { this.ownNone = true; return null; }
    const d = JSON.parse(text) as OwnData;
    const o = { file: d.file, at: d.at, total: Object.keys(d.rows).length, sale: new Int32Array(this.n), cost: new Int32Array(this.n), supplier: new Int32Array(this.n).fill(-1), suppliers: d.suppliers };
    for (let i = 0; i < this.n; i++) {
      const r = d.rows[barKey(this.ids[i])];
      if (!r) continue;
      o.sale[i] = Math.round(r[0] * 100);
      o.cost[i] = Math.round((r[1] || 0) * 100);
      o.supplier[i] = r[2];
    }
    return (this.own = o);
  }

  // --- changes --------------------------------------------------------------------------------------
  /** Keeps the moves that concern the list. Answers how many went down and up. */
  log(t: string, moves: { store: StoreKey; at: ArrayLike<number>; was: ArrayLike<number> }[]): { down: number; up: number } {
    const store: number[] = [];
    const at: number[] = [];
    const was: number[] = [];
    const now: number[] = [];
    let down = 0;
    let up = 0;
    for (const m of moves) {
      const s = this.shelves[m.store];
      const mine = new Uint8Array(s.n);
      for (const a of this.links[m.store].at) if (a >= 0) mine[a] = 1;
      for (let i = 0; i < m.at.length; i++) {
        const a = m.at[i];
        if (!mine[a] || !m.was[i] || !s.price[a] || s.price[a] === m.was[i]) continue;
        store.push(STORE_KEYS.indexOf(m.store)); at.push(a); was.push(m.was[i]); now.push(s.price[a]);
        if (s.price[a] < m.was[i]) down++;
        else up++;
      }
    }
    if (at.length) {
      const last = this.logs[this.logs.length - 1];
      if (last && Date.parse(t) - Date.parse(last.t) < 600_000) { // looked at one by one: a single entry
        const join = <T extends Uint8Array | Int32Array>(a: T, b: number[]): T => { const out = longer(a, a.length + b.length); out.set(b, a.length); return out; };
        this.logs = [...this.logs.slice(0, -1), { t: last.t, store: join(last.store, store), at: join(last.at, at), was: join(last.was, was), now: join(last.now, now) }];
        void catWrite([['logs', this.logs]]).catch((e) => console.error('changes not saved', e));
        return { down, up };
      }
      const oldest = new Date(Date.parse(t) - 120 * 86400_000).toISOString();
      this.logs = [...this.logs.filter((l) => l.t > oldest), { t, store: Uint8Array.from(store), at: Int32Array.from(at), was: Int32Array.from(was), now: Int32Array.from(now) }];
      void catWrite([['logs', this.logs]]).catch((e) => console.error('changes not saved', e));
    }
    return { down, up };
  }
  /** Which list item each product of a shop is; the first one when several share it. */
  owners(k: StoreKey): Int32Array {
    const out = new Int32Array(this.shelves[k].n).fill(-1);
    const { at } = this.links[k];
    for (let i = at.length - 1; i >= 0; i--) if (at[i] >= 0) out[at[i]] = i;
    return out;
  }
}

const pct = (price: number, old: number): number | null => (old > price ? Math.round(((old - price) / old) * 100) : null);
export function resultOf(s: Shelf, at: number, sure: number): StorePriceResult {
  const x = itemOf(s, at);
  return {
    store: s.store, found: true, price: x.p, originalPrice: x.o ?? null, discountPct: pct(x.p, x.o ?? 0), title: x.n, url: x.url, imageUrl: x.pic,
    inStock: x.x ? false : null, matchMethod: sure === BARCODE ? 'barcode' : sure >= SURE_PCT ? 'name_exact' : 'name_fuzzy', confidence: sure, engine: 'catalog', scrapedAt: s.priced, ...(x.f ? { offer: x.f } : {}),
  };
}
export const nothing = (store: StoreKey, at: string): StorePriceResult => ({
  store, found: false, price: null, originalPrice: null, discountPct: null, title: null, url: null, imageUrl: null, inStock: null, matchMethod: 'not_found', confidence: 0, engine: 'catalog', scrapedAt: at,
});
/** A shop that lets no program in: its search page, and the price the user typed. */
export function byHand(k: StoreKey, id: string, name: string): StorePriceResult {
  const search = (q: string): string => HAND_PAGE[k]!.replace('{q}', encodeURIComponent(q));
  const byName = search(tidy(name) || id);
  // Amazon knows most barcodes; the others are better asked by name
  const byCode = k === 'amazon' && /^\d{8,14}$/.test(id);
  const typed = manualPrice(k, id);
  const none = { ...nothing(k, typed?.at ?? ''), engine: MANUAL, url: typed?.url ?? (byCode ? search(id) : byName), other: typed?.url || byCode ? byName : search(id) };
  return typed ? { ...none, found: true, price: typed.price, title: typed.title || name || id, matchMethod: 'name_exact', confidence: 100, ...(isOld(typed) ? { old: true } : {}) } : none;
}
const HAND_PAGE: Partial<Record<StoreKey, string>> = { dawaa: 'https://www.al-dawaa.com/ar/search?q={q}', sephora: 'https://www.sephora.me/sa-ar/search?q={q}', amazon: 'https://www.amazon.sa/s?k={q}', noon: 'https://www.noon.com/saudi-ar/search/?q={q}' };
/** Carton notes such as 24*350مل confuse a shop's search. */
const tidy = (n: string): string => n.replace(/\d+\s*[*×x]\s*(?=\d{2,})/gi, '').replace(/\s+[كخ]\s*\*\s*\d+/g, '').replace(/\.{2,}|…/g, ' ').replace(/[|&]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90);

export const book = new Book();
