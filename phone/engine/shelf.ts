/**
 * One shop's whole catalogue as the phone keeps it: numbers in flat arrays, texts packed. A product keeps its
 * place for good, so what is linked to it stays linked; one that left the shop is only marked.
 */
import type { StoreKey } from '../types';
import { emptyPack, PackWriter, textAt, type Pack } from '../catalog/pack';
import { SOURCES, type Item, type Price } from '../catalog/stores';

export const OUT = 1; // cannot be bought now
export const LEFT = 2; // no longer in the shop

export interface Shelf {
  store: StoreKey; n: number;
  /** last time the whole shop was read, and last time prices were */ at: string; priced: string;
  /** where an incremental read may start */ since: string | null;
  ids: Pack; names: Pack; alts: Pack; pages: Pack; pics: Pack;
  brands: string[]; brandOf: Int32Array;
  /** halalas */ price: Int32Array; old: Int32Array; flags: Uint8Array;
  /** barcodes in rising order, and whose they are */ codes: Float64Array; codeOf: Int32Array;
  /** offers such as "buy 2 for 1", by place */ offers: Record<number, string>;
}
export const halalas = (sar: number): number => Math.round(sar * 100);
export const digits = (code: string): number => Number(code.replace(/\D/g, '')) || 0;

export const emptyShelf = (store: StoreKey): Shelf => ({
  store, n: 0, at: '', priced: '', since: null, ids: emptyPack(), names: emptyPack(), alts: emptyPack(), pages: emptyPack(), pics: emptyPack(),
  brands: [''], brandOf: new Int32Array(0), price: new Int32Array(0), old: new Int32Array(0), flags: new Uint8Array(0), codes: new Float64Array(0), codeOf: new Int32Array(0), offers: {},
});

/** Which place holds this barcode; -1 when none does. One that can be bought comes before one that cannot. */
export function placeOf(s: Shelf, code: number): number {
  if (!code) return -1;
  let lo = 0;
  let hi = s.codes.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (s.codes[mid] < code) lo = mid + 1;
    else hi = mid;
  }
  let best = -1;
  for (let i = lo; i < s.codes.length && s.codes[i] === code; i++) {
    const at = s.codeOf[i];
    if (s.flags[at] & LEFT) continue;
    if (best < 0 || (s.flags[best] & OUT && !(s.flags[at] & OUT))) best = at;
  }
  return best;
}
export function itemOf(s: Shelf, at: number): Item & { url: string | null; pic: string | null } {
  const src = SOURCES[s.store];
  const u = textAt(s.pages, at);
  const m = textAt(s.pics, at);
  const full = (base: string | undefined, v: string): string | null => (!v ? null : v.startsWith('https://') ? v : base ? base + v : null);
  return {
    i: textAt(s.ids, at), n: textAt(s.names, at), a: textAt(s.alts, at), g: s.brands[s.brandOf[at]], p: s.price[at] / 100,
    ...(s.old[at] ? { o: s.old[at] / 100 } : {}), ...(s.flags[at] & OUT ? { x: 1 as const } : {}), ...(s.offers[at] ? { f: s.offers[at] } : {}),
    url: full(src?.page, u), pic: full(src?.image, m),
  };
}

/** Which prices moved: places, and what they were before (0: it was not there). */
export interface Moves { at: Int32Array; was: Int32Array; fresh: number; left: number }

const wider = <T extends Int32Array | Uint8Array | Float64Array>(a: T, n: number): T => {
  const out = new (a.constructor as new (n: number) => T)(n);
  out.set(a);
  return out;
};

/** Takes a shop's products as they arrive, in any order, and makes the new shelf at the end. */
export class ShelfWriter {
  private pos = new Map<string, number>();
  private n: number;
  private rows = { names: new PackWriter(), pages: new PackWriter(), pics: new PackWriter(), alts: new PackWriter() };
  private ids = new PackWriter();
  private row: Int32Array;
  private altRow: Int32Array;
  private brandOf: Int32Array;
  private price: Int32Array;
  private old: Int32Array;
  private flags: Uint8Array;
  private seen: Uint8Array;
  private brands: string[];
  private brandAt: Map<string, number>;
  private codes: number[] = [];
  private codeOf: number[] = [];
  private offers: Record<number, string> = {};
  taken = 0;

  constructor(private readonly prev: Shelf) {
    this.n = prev.n;
    for (let i = 0; i < prev.n; i++) this.pos.set(textAt(prev.ids, i), i);
    const room = Math.max(1024, Math.ceil(prev.n * 1.1));
    this.row = new Int32Array(room).fill(-1);
    this.altRow = new Int32Array(room).fill(-1);
    this.brandOf = wider(prev.brandOf, room);
    this.price = wider(prev.price, room);
    this.old = wider(prev.old, room);
    this.flags = wider(prev.flags, room);
    this.seen = new Uint8Array(room);
    this.brands = [...prev.brands];
    this.brandAt = new Map(this.brands.map((b, i) => [b, i]));
  }
  known = (id: string): boolean => {
    const at = this.pos.get(id);
    return at !== undefined && at < this.prev.n && this.prev.alts.at[at + 1] > this.prev.alts.at[at];
  };
  alias = (id: string, name: string): void => {
    const at = this.pos.get(id);
    if (at === undefined || !name) return;
    this.altRow[at] = this.rows.alts.n;
    this.rows.alts.add(name);
  };
  take = (items: Item[]): void => {
    for (const x of items) {
      let at = this.pos.get(x.i);
      if (at === undefined) {
        at = this.n++;
        this.pos.set(x.i, at);
        this.ids.add(x.i);
        if (at >= this.row.length) this.widen();
      }
      if (!this.seen[at]) this.taken++;
      this.seen[at] = 1;
      this.row[at] = this.rows.names.n;
      this.rows.names.add(x.n);
      this.rows.pages.add(x.u);
      this.rows.pics.add(x.m);
      if (x.a) this.alias(x.i, x.a);
      const g = x.g || '';
      let b = this.brandAt.get(g);
      if (b === undefined) {
        b = this.brands.length;
        this.brands.push(g);
        this.brandAt.set(g, b);
      }
      this.brandOf[at] = b;
      this.price[at] = halalas(x.p);
      this.old[at] = x.o ? halalas(x.o) : 0;
      this.flags[at] = x.x ? OUT : 0;
      if (x.f) this.offers[at] = x.f;
      for (const c of x.b || []) {
        const d = digits(c);
        if (d) { this.codes.push(d); this.codeOf.push(at); }
      }
    }
  };
  private widen(): void {
    const room = Math.ceil(this.row.length * 1.6);
    const from = this.row.length;
    this.row = wider(this.row, room).fill(-1, from);
    this.altRow = wider(this.altRow, room).fill(-1, from);
    this.brandOf = wider(this.brandOf, room);
    this.price = wider(this.price, room);
    this.old = wider(this.old, room);
    this.flags = wider(this.flags, room);
    this.seen = wider(this.seen, room);
  }

  /** `whole`: everything the shop sells went through `take`, so what did not is gone. */
  finish(whole: boolean, now: string, since: string | null): { shelf: Shelf; moves: Moves } {
    const { prev, n } = this;
    const live = prev.n ? prev.flags.reduce((c, f) => c + (f & LEFT ? 0 : 1), 0) : 0;
    // Half a shop missing is a bad answer, not a clearance
    if (whole && live > 200 && this.taken < live * 0.6) throw new Error(`${prev.store}: ${this.taken} of ${live} products came back`);
    const moved: number[] = [];
    const was: number[] = [];
    let left = 0;
    for (let i = 0; i < n; i++) {
      if (!this.seen[i]) {
        if (whole && !(this.flags[i] & LEFT)) { this.flags[i] |= LEFT; left++; }
        continue;
      }
      const before = i < prev.n && !(prev.flags[i] & LEFT) ? prev.price[i] : 0;
      if (before !== this.price[i]) { moved.push(i); was.push(before); }
    }
    const texts = (mine: Pack, row: Int32Array, old: Pack): Pack => {
      const w = new PackWriter();
      for (let i = 0; i < n; i++) {
        if (row[i] >= 0) w.copy(mine, row[i]);
        else if (i < prev.n) w.copy(old, i);
        else w.add('');
      }
      return w.done();
    };
    const ids = new PackWriter();
    for (let i = 0; i < prev.n; i++) ids.copy(prev.ids, i);
    const added = this.ids.done();
    for (let i = 0; i < n - prev.n; i++) ids.copy(added, i);
    // Barcodes of what was read now, and the old ones of the rest
    for (let i = 0; i < prev.codes.length; i++) {
      if (!this.seen[prev.codeOf[i]]) { this.codes.push(prev.codes[i]); this.codeOf.push(prev.codeOf[i]); }
    }
    const order = Uint32Array.from(this.codes, (_, i) => i).sort((a, b) => this.codes[a] - this.codes[b] || this.codeOf[a] - this.codeOf[b]);
    const offers: Record<number, string> = { ...this.offers };
    for (const [k, v] of Object.entries(prev.offers)) if (!this.seen[Number(k)]) offers[Number(k)] = v;
    return {
      shelf: {
        store: prev.store, n, at: whole ? now : prev.at, priced: now, since,
        ids: ids.done(), names: texts(this.rows.names.done(), this.row, prev.names), pages: texts(this.rows.pages.done(), this.row, prev.pages), pics: texts(this.rows.pics.done(), this.row, prev.pics), alts: texts(this.rows.alts.done(), this.altRow, prev.alts),
        brands: this.brands, brandOf: this.brandOf.slice(0, n), price: this.price.slice(0, n), old: this.old.slice(0, n), flags: this.flags.slice(0, n),
        codes: Float64Array.from(order, (i) => this.codes[i]), codeOf: Int32Array.from(order, (i) => this.codeOf[i]), offers,
      },
      moves: { at: Int32Array.from(moved), was: Int32Array.from(was), fresh: n - prev.n, left },
    };
  }
}

/** New prices for products already on the shelf. The shelf is changed in place. */
export function reprice(s: Shelf, places: Map<string, number>, list: Price[], moves: { at: number[]; was: number[] }): void {
  for (const x of list) {
    const at = places.get(x.i);
    if (at === undefined) continue;
    if (!(x.p > 0)) { s.flags[at] |= LEFT; continue; }
    const now = halalas(x.p);
    const before = s.flags[at] & LEFT ? 0 : s.price[at];
    if (before !== now) { moves.at.push(at); moves.was.push(before); }
    s.price[at] = now;
    s.old[at] = x.o ? halalas(x.o) : 0;
    s.flags[at] = x.x ? OUT : 0;
    if (x.f) s.offers[at] = x.f;
    else delete s.offers[at];
  }
}
