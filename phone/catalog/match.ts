/**
 * Finds a product by its names in a shop that shows no barcodes. An inverted index narrows 80,000 products
 * to a dozen (blocking); rare words weigh more than common ones (term frequency, as Splink does); sizes,
 * counts and shades must agree; and a small model, trained on products whose barcode is known, turns all
 * that into a probability. The whole index is flat arrays: 80,000 products in some 20 MB, saved as they are.
 */
import type { Item } from './stores';
import { Ints, packOf, packSize, textAt, type Pack } from './pack';
import { bones, COLORS, KINDS, read, WITHOUT, type Facts, type Title } from './text';
import model from './model.json';

export interface Found { at: number; p: number; f: number[] }

const near = (a: number, b: number, tol: number): boolean => Math.abs(a - b) <= tol * Math.max(a, b);
const key = (w: string): string => {
  const b = bones(w);
  return b.length >= 3 ? `~${b}` : w;
};
const uniq = <T>(a: T[]): T[] => [...new Set(a)];
/** What at least half of the names that say anything say: one odd title does not turn a balm into a shampoo. */
function usual(lists: string[][]): string[] {
  if (lists.length === 1) return lists[0];
  const said = lists.filter((l) => l.length);
  const n = new Map<string, number>();
  for (const l of said) for (const k of l) n.set(k, (n.get(k) ?? 0) + 1);
  return [...n].filter(([, c]) => c * 2 >= said.length).map(([k]) => k);
}

/** Things sold by shade number, as bits of k1 and k2. */
const SHADED = ['foundation', 'concealer', 'dye', 'lipstick', 'gloss', 'lipliner', 'eyeliner', 'mascara', 'brow', 'shadow', 'powder', 'blush', 'highlighter', 'nail', 'lens']
  .reduce(([a, b], k) => { const i = KINDS.findIndex((x) => x[0] === k); return i < 31 ? [a | (1 << i), b] : [a, b | (1 << (i - 31))]; }, [0, 0]);

/** The facts of all names of one product, in numbers: five lists, the codes, and sets as bits. */
interface Sum { size: number[]; n: number[]; mg: number[]; spf: number[]; pct: number[]; codes: string[]; k1: number; k2: number; bits: number; parts: number }
const KIND = new Map(KINDS.map(([k], i) => [k, i]));
const COLOR = new Map(COLORS.map(([k], i) => [k, i]));
const LACK = new Map(WITHOUT.map(([k], i) => [k, i]));
// bits: 0-15 colors, 16-18 who (m, w, k), 19-21 eau (p, t, c), 22-24 has, 25-27 lacks, 28 set, 29-31 pack
const WHO = 16, EAU = 19, YES = 22, NO = 25, SET = 28, PACK = 29;
function sum(list: Facts[], parts: number): Sum {
  let k1 = 0;
  let k2 = 0;
  for (const k of usual(list.map((f) => f.kinds))) {
    const i = KIND.get(k)!;
    if (i < 31) k1 |= 1 << i;
    else k2 |= 1 << (i - 31);
  }
  let bits = 0;
  for (const c of usual(list.map((f) => f.colors))) bits |= 1 << COLOR.get(c)!;
  for (const f of list) {
    for (const w of f.who) bits |= 1 << (WHO + 'mwk'.indexOf(w));
    for (const w of f.yes) bits |= 1 << (YES + LACK.get(w)!);
    for (const w of f.no) bits |= 1 << (NO + LACK.get(w)!);
    if (f.set) bits |= 1 << SET;
  }
  for (const e of usual(list.map((f) => [...f.eau]))) bits |= 1 << (EAU + 'ptc'.indexOf(e));
  bits |= Math.min(7, Math.max(...list.map((f) => f.pack))) << PACK;
  const all = (k: 'ml' | 'g' | 'mg' | 'n' | 'spf' | 'pct'): number[] => uniq(list.flatMap((f) => f[k]));
  return { size: [...all('ml'), ...all('g')], n: all('n'), mg: all('mg'), spf: all('spf'), pct: all('pct'), codes: uniq(list.flatMap((f) => f.codes)), k1, k2, bits, parts };
}
/** How many differently sized things the titles speak of: 30 g + 12 g is a set of two. */
const partsOf = (t: Title[]): number => Math.max(0, ...t.map((x) => x.facts.ml.length + x.facts.g.length));

export const FEATURES = ['cover', 'coverMean', 'back', 'sizeSame', 'sizeNear', 'sizeDiff', 'sizeOne', 'countSame', 'countDiff', 'doseSame', 'doseDiff', 'codeSame', 'codeDiff', 'codeOne', 'packDiff', 'setDiff', 'whoDiff', 'kindSame', 'kindDiff', 'brand', 'brandMiss', 'lost', 'extra', 'titles', 'voted', 'swap', 'partsDiff', 'lead', 'priceClose', 'priceOff', 'priceFar', 'colorDiff', 'colorSame', 'withDiff'] as const;

export interface NameTable {
  n: number;
  /** the words, in the order of their numbers */ dict: Pack;
  /** all words of each product, sorted; then those of its name, its other name, its brand */
  wAt: Uint32Array; w: Int32Array; oAt: Uint32Array; o: Int32Array; aAt: Uint32Array; a: Int32Array; bAt: Uint32Array; b: Int32Array;
  /** products of each word */ pAt: Uint32Array; p: Int32Array;
  k1: Int32Array; k2: Int32Array; bits: Int32Array; parts: Uint8Array;
  /** six lists a product: sizes, counts, mg, spf, %, codes */ lAt: Uint32Array; l: Float32Array;
  codes: Pack; codeN: Int32Array;
  price: Float32Array;
}

/** `base`: a table of the first products, so only the new ones are read. */
export function buildNames(count: number, itemAt: (i: number) => Pick<Item, 'n' | 'a' | 'g' | 'p'>, base?: NameTable, progress?: (done: number) => void): NameTable {
  const ids = new Map<string, number>();
  const codeIds = new Map<string, number>();
  const codeN: number[] = base ? Array.from(base.codeN) : [];
  const many: number[] = [];
  const first = base?.n ?? 0;
  if (base) {
    for (let i = 0; i < packSize(base.dict); i++) { ids.set(textAt(base.dict, i), i); many.push(base.pAt[i + 1] - base.pAt[i]); }
    for (let i = 0; i < packSize(base.codes); i++) codeIds.set(textAt(base.codes, i), i);
  }
  const word = (w: string): number => {
    const k = key(w);
    let n = ids.get(k);
    if (n === undefined) { n = ids.size; ids.set(k, n); many.push(0); }
    return n;
  };
  const code = (c: string): number => {
    let n = codeIds.get(c);
    if (n === undefined) { n = codeIds.size; codeIds.set(c, n); codeN.push(0); }
    codeN[n]++;
    return n;
  };
  const lists = { w: new Ints(), o: new Ints(), a: new Ints(), b: new Ints() };
  const starts = { w: new Uint32Array(count + 1), o: new Uint32Array(count + 1), a: new Uint32Array(count + 1), b: new Uint32Array(count + 1) };
  const put = (k: keyof typeof lists, i: number, list: Iterable<number>): void => {
    for (const x of Int32Array.from(new Set(list)).sort()) lists[k].push(x);
    starts[k][i + 1] = lists[k].n;
  };
  const values: number[] = [];
  const lAt = new Uint32Array(count * 6 + 1);
  const t: NameTable = { n: count, k1: new Int32Array(count), k2: new Int32Array(count), bits: new Int32Array(count), parts: new Uint8Array(count), price: new Float32Array(count) } as NameTable;
  const brands = new Map<string, number[]>();
  if (base) {
    for (const k of ['w', 'o', 'a', 'b'] as const) {
      for (const x of base[k]) lists[k].push(x);
      starts[k].set(base[`${k}At`]);
    }
    for (const v of base.l) values.push(v);
    lAt.set(base.lAt);
    for (const k of ['k1', 'k2', 'bits', 'parts', 'price'] as const) (t[k] as Int32Array).set(base[k]);
  }
  for (let i = first; i < count; i++) {
    if (progress && i % 2000 === 0) progress(i);
    const x = itemAt(i);
    const own = read(x.n);
    const other = (x.a || '').split(' | ').filter(Boolean).map(read);
    const o = own.words.map(word);
    const a = other.flatMap((y) => y.words).map(word);
    let b = brands.get(x.g || '');
    if (!b) brands.set(x.g || '', (b = x.g ? read(x.g).words.map(word) : []));
    put('o', i, o);
    put('a', i, a);
    put('b', i, b);
    const all = new Set([...o, ...a, ...b]);
    for (const w of all) many[w]++;
    put('w', i, all);
    const s = sum([own, ...other].map((y) => y.facts), partsOf([own, ...other]));
    t.k1[i] = s.k1; t.k2[i] = s.k2; t.bits[i] = s.bits; t.parts[i] = Math.min(255, s.parts); t.price[i] = x.p;
    [s.size, s.n, s.mg, s.spf, s.pct, s.codes.map(code)].forEach((list, k) => {
      for (const v of list) values.push(v);
      lAt[i * 6 + k + 1] = values.length;
    });
  }
  const words = lists.w.done();
  const pAt = new Uint32Array(ids.size + 1);
  for (let i = 0; i < ids.size; i++) pAt[i + 1] = pAt[i] + many[i];
  const fillAt = pAt.slice();
  const p = new Int32Array(words.length);
  for (let i = 0; i < count; i++) for (let j = starts.w[i]; j < starts.w[i + 1]; j++) p[fillAt[words[j]]++] = i;
  return Object.assign(t, { dict: packOf(ids.keys()), wAt: starts.w, w: words, oAt: starts.o, o: lists.o.done(), aAt: starts.a, a: lists.a.done(), bAt: starts.b, b: lists.b.done(), pAt, p, lAt, l: Float32Array.from(values), codes: packOf(codeIds.keys()), codeN: Int32Array.from(codeN) });
}

interface Span { list: Int32Array; from: number; to: number }
const whole = (list: Int32Array): Span => ({ list, from: 0, to: list.length });

export class NameIndex {
  private ids = new Map<string, number>();
  private codeIds = new Map<string, number>();
  private idf: Float32Array;
  private score: Float32Array;

  constructor(readonly t: NameTable) {
    const words = packSize(t.dict);
    this.idf = new Float32Array(words);
    for (let i = 0; i < words; i++) {
      this.ids.set(textAt(t.dict, i), i);
      this.idf[i] = Math.log(1 + t.n / (1 + t.pAt[i + 1] - t.pAt[i]));
    }
    for (let i = packSize(t.codes) - 1; i >= 0; i--) this.codeIds.set(textAt(t.codes, i), i);
    this.score = new Float32Array(t.n);
  }
  static of(items: Item[]): NameIndex { return new NameIndex(buildNames(items.length, (i) => items[i])); }

  private look(t: Title): Int32Array {
    const out = new Set<number>();
    for (const w of t.words) out.add(this.ids.get(key(w)) ?? -1 - out.size);
    return Int32Array.from(out).sort();
  }
  /** Weight of `a`'s words that `b` has, and of all of them. A word no product here has still counts as said. */
  private share(a: Span, b: Span): { hit: number; all: number; miss: number } {
    let hit = 0;
    let all = 0;
    let miss = 0;
    let j = b.from;
    for (let i = a.from; i < a.to; i++) {
      const w = a.list[i];
      const v = w < 0 ? 6 : this.idf[w];
      all += v;
      while (j < b.to && b.list[j] < w) j++;
      if (w >= 0 && j < b.to && b.list[j] === w) hit += v;
      else if (v > miss) miss = v;
    }
    return { hit, all, miss };
  }

  /**
   * The best candidates, best first, with what the model needs to judge them. `price`: what it costs elsewhere;
   * `since`: look only at the products from this one on.
   */
  candidates(titles: string[], keep = 8, price = 0, since = 0): Found[] {
    const t = this.t;
    const names = uniq(titles).map(read);
    if (!names.length) return [];
    const views = names.map((x) => this.look(x));
    const facts = sum(names.map((x) => x.facts), partsOf(names));
    const union = Int32Array.from(new Set(views.flatMap((v) => [...v]))).sort();
    // How many of the names say each word: what most of them say is what the product is
    const votes = new Map<number, number>();
    for (const v of views) for (const w of v) votes.set(w, (votes.get(w) ?? 0) + 1 / views.length);
    const known = [...union].filter((w) => w >= 0).sort((a, b) => this.idf[b] - this.idf[a]);
    const touched: number[] = [];
    let used = 0;
    for (const w of known) {
      const to = t.pAt[w + 1];
      let from = t.pAt[w];
      if (since) while (from < to && t.p[from] < since) from = from + 64 < to && t.p[from + 64] < since ? from + 64 : from + 1;
      if (used >= 3 && to - from > 2500) continue;
      if (used >= 14) break;
      used++;
      const v = this.idf[w];
      for (let i = from; i < to; i++) {
        const d = t.p[i];
        if (this.score[d] === 0) touched.push(d);
        this.score[d] += v;
      }
    }
    // The best 30 without sorting thousands
    const top: { d: number; s: number }[] = [];
    let floor = 0;
    for (const d of touched) {
      const s = this.score[d] / (4 + Math.sqrt(t.wAt[d + 1] - t.wAt[d]));
      this.score[d] = 0;
      if (top.length >= 30 && s <= floor) continue;
      top.push({ d, s });
      if (top.length >= 90) {
        top.sort((a, b) => b.s - a.s);
        top.length = 30;
        floor = top[29].s;
      }
    }
    top.sort((a, b) => b.s - a.s);
    top.length = Math.min(top.length, 30);
    const codes = facts.codes.map((c) => this.codeIds.get(c) ?? -1);
    const out = top.map(({ d }) => ({ at: d, p: 0, f: this.features(views, facts, codes, union, votes, price, d) }));
    // A first judgement without the lead, then the lead over the next best
    for (const x of out) x.p = judge(x.f);
    out.sort((a, b) => b.p - a.p);
    const rank = out.map((x) => x.p);
    out.forEach((x, i) => { x.f[at.lead] = Math.max(-4, Math.min(4, logit(x.p) - logit(rank[i === 0 ? 1 : 0] ?? 0))); x.p = judge(x.f);
      // Every word of both and the size agree: read by hand, 84 of 85 of these are the same product
      if (x.p > 0.7 && x.f[at.cover] > 0.999 && x.f[at.coverMean] > 0.999 && x.f[at.back] > 0.999 && x.f[at.sizeSame] && !x.f[at.codeOne] && !x.f[at.priceFar]) x.p = Math.max(x.p, SURE + 0.02);
      // A lipstick whose shade only one side names may be any shade of it
      if (x.f[at.codeOne] && ((facts.k1 | t.k1[x.at]) & SHADED[0] || (facts.k2 | t.k2[x.at]) & SHADED[1])) x.p = Math.min(x.p, SURE - 0.01); });
    return out.sort((a, b) => b.p - a.p).slice(0, keep);
  }

  /** 1 agree, -1 disagree, 0 not said by both; 0.5 almost (340 / 350 ml) */
  private same(a: number[], d: number, k: number): number {
    const from = this.t.lAt[d * 6 + k];
    const to = this.t.lAt[d * 6 + k + 1];
    if (!a.length || from === to) return 0;
    let close = false;
    for (const x of a) {
      for (let i = from; i < to; i++) {
        const y = this.t.l[i];
        if (near(x, y, 0.03)) return 1;
        if (near(x, y, 0.13)) close = true;
      }
    }
    return close ? 0.5 : -1;
  }

  private features(views: Int32Array[], q: Sum, codes: number[], union: Int32Array, votes: Map<number, number>, price: number, d: number): number[] {
    const t = this.t;
    const words: Span = { list: t.w, from: t.wAt[d], to: t.wAt[d + 1] };
    let cover = 0;
    let total = 0;
    let lost = 99;
    for (const v of views) {
      const s = this.share(whole(v), words);
      const c = s.all ? s.hit / s.all : 0;
      total += c;
      if (c > cover) cover = c;
      if (s.miss < lost) lost = s.miss;
    }
    let hit = 0;
    let all = 0;
    let missed = 0;
    let j = words.from;
    for (const w of union) {
      const v = (w < 0 ? 6 : this.idf[w]) * votes.get(w)!;
      all += v;
      while (j < words.to && t.w[j] < w) j++;
      if (w >= 0 && j < words.to && t.w[j] === w) hit += v;
      else if (v > missed) missed = v;
    }
    const u = whole(union);
    const n = this.share({ list: t.o, from: t.oAt[d], to: t.oAt[d + 1] }, u);
    const o = t.aAt[d + 1] > t.aAt[d] ? this.share({ list: t.a, from: t.aAt[d], to: t.aAt[d + 1] }, u) : n;
    const nn = n.all ? n.hit / n.all : 0;
    const oo = o.all ? o.hit / o.all : 0;
    const extra = Math.min(nn >= oo ? n.miss : o.miss, 9) / 9;
    const size = this.same(q.size, d, 0);
    const count = this.same(q.n, d, 1);
    const dose = [this.same(q.mg, d, 2), this.same(q.spf, d, 3), this.same(q.pct, d, 4)];
    const cFrom = t.lAt[d * 6 + 5];
    const cTo = t.lAt[d * 6 + 6];
    let shared = 0;
    let common = 0;
    const rare = Math.max(12, t.n * 0.004);
    for (const c of codes) {
      for (let i = cFrom; i < cTo; i++) {
        if (t.l[i] !== c) continue;
        common++;
        // The 22 of "Make Over 22" is on hundreds of products: it says nothing about the shade
        if (t.codeN[c] < rare) shared++;
      }
    }
    const onlyQ = codes.length - common;
    const onlyC = cTo - cFrom - common;
    const bits = t.bits[d];
    const pick = (b: number, at: number, mask: number): number => (b >>> at) & mask;
    const who = (b: number): { m: boolean; w: boolean; k: boolean; only: number } => ({ m: Boolean(b & (1 << WHO)), w: Boolean(b & (1 << (WHO + 1))), k: Boolean(b & (1 << (WHO + 2))), only: pick(b, WHO, 7) });
    const a = who(q.bits);
    const c = who(bits);
    const whoDiff = (a.only === 1 && c.only === 2) || (a.only === 2 && c.only === 1) || a.k !== c.k;
    const kinds = Boolean(q.k1 & t.k1[d]) || Boolean(q.k2 & t.k2[d]);
    const anyKind = (q.k1 || q.k2) && (t.k1[d] || t.k2[d]);
    const pair = (x: string, y: string): boolean => has(q.k1, x) && !has(q.k1, y) && has(t.k1[d], y) && !has(t.k1[d], x);
    const kindDiff = (!kinds && anyKind) || pair('shampoo', 'conditioner') || pair('conditioner', 'shampoo') || pair('mask', 'shampoo') || pair('shampoo', 'mask');
    const eauQ = pick(q.bits, EAU, 7);
    const eauC = pick(bits, EAU, 7);
    const colQ = q.bits & 0xffff;
    const colC = bits & 0xffff;
    const brand = t.bAt[d + 1] > t.bAt[d] ? this.share({ list: t.b, from: t.bAt[d], to: t.bAt[d + 1] }, u) : null;
    // The same bottle hardly costs twice as much next door
    const gap = price > 0 && t.price[d] > 0 ? Math.abs(Math.log(t.price[d] / price)) : -1;
    return [cover, total / views.length, Math.max(nn, oo), +(size === 1), +(size === 0.5), +(size === -1), +(size === 0 && q.size.length > 0 !== t.lAt[d * 6 + 1] > t.lAt[d * 6]),
      +(count === 1), +(count !== 1 && count !== 0), +dose.includes(1), +(dose.includes(-1) || dose.includes(0.5) || (eauQ > 0 && eauC > 0 && !(eauQ & eauC))),
      +(shared > 0), +(!shared && onlyQ > 0 && onlyC > 0), +(!shared && onlyQ > 0 !== onlyC > 0), +(pick(q.bits, PACK, 7) !== pick(bits, PACK, 7)), +(pick(q.bits, SET, 1) !== pick(bits, SET, 1)), +whoDiff,
      +kinds, +kindDiff, brand ? +(brand.hit > 0) : 0, brand ? +(brand.hit === 0) : 0, Math.min(lost, 9) / 9, extra, Math.min(views.length, 5) / 5,
      all ? hit / all : 0, Math.min(Math.min(missed, 9) / 9, extra), +(q.parts !== t.parts[d] && Math.max(q.parts, t.parts[d]) > 1), 0,
      +(gap >= 0 && gap < 0.16), +(gap >= 0.4 && gap < 0.8), +(gap >= 0.8),
      +(colQ > 0 && colC > 0 && !(colQ & colC)), +Boolean(colQ & colC), +Boolean((pick(q.bits, NO, 7) & pick(bits, YES, 7)) || (pick(bits, NO, 7) & pick(q.bits, YES, 7)))];
  }
}
const has = (bits: number, kind: string): boolean => Boolean(bits & (1 << KIND.get(kind)!));

const logit = (p: number): number => Math.log(Math.max(p, 1e-6) / Math.max(1 - p, 1e-6));
const M = model as { bias: number; w: number[]; pairs: [number, number, number][] };
const at = Object.fromEntries(FEATURES.map((k, i) => [k, i])) as Record<(typeof FEATURES)[number], number>;
/**
 * What a right match almost never shows (each in under 3 of 100 pairs with the same barcode): another size,
 * count, strength, shade number or pack, another kind of thing, another person, another colour.
 */
const NEVER = [at.sizeDiff, at.countDiff, at.doseDiff, at.codeDiff, at.packDiff, at.setDiff, at.whoDiff, at.kindDiff, at.partsDiff, at.colorDiff, at.withDiff];
/**
 * Read by hand on his own list: from SURE up, 97 of 100 are the same product; from SHOW up, about 90 of 100
 * (89, 94 and 96 on three shops whose barcodes tell), so those are marked as approximate and never decide anything.
 */
export const SURE = 0.88;
export const SHOW = 0.61;
/** Raised whenever more is found than before: what was not found is then looked for once more. */
export const MATCH_VERSION = 2;
/** Logistic model over the features and a few of their products. */
export function judge(f: number[]): number {
  for (const i of NEVER) if (f[i]) return 0.02;
  let z = M.bias;
  for (let i = 0; i < f.length; i++) z += (M.w[i] ?? 0) * f[i];
  for (const [i, j, w] of M.pairs) z += w * f[i] * f[j];
  const p = 1 / (1 + Math.exp(-z));
  // Almost the same size, or a price far from everyone else's: worth showing, not worth trusting
  return f[at.sizeNear] ? Math.min(p, 0.6) : f[at.priceFar] ? Math.min(p, SURE - 0.01) : p;
}
