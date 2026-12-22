/**
 * Finds a product by its names in a shop that shows no barcodes. An inverted index narrows 80,000 products
 * to a dozen (blocking); rare words weigh more than common ones (term frequency, as Splink does); sizes,
 * counts and shades must agree; and a small model, trained on products whose barcode is known, turns all
 * that into a probability.
 */
import type { Item } from './stores';
import { bones, read, type Facts, type Title } from './text';
import model from './model.json';

interface Doc { price: number; words: Int32Array; own: Int32Array; other: Int32Array; brand: Int32Array; facts: Facts; sizes: number }
export interface Found { at: number; p: number; f: number[] }

const near = (a: number, b: number, tol: number): boolean => Math.abs(a - b) <= tol * Math.max(a, b);
/** 1 agree, -1 disagree, 0 not said by both; 0.5 almost (340 / 350 ml) */
function same(a: number[], b: number[]): number {
  if (!a.length || !b.length) return 0;
  if (a.some((x) => b.some((y) => near(x, y, 0.03)))) return 1;
  return a.some((x) => b.some((y) => near(x, y, 0.13))) ? 0.5 : -1;
}
const key = (w: string): string => {
  const b = bones(w);
  return b.length >= 3 ? `~${b}` : w;
};
const merge = (list: Facts[]): Facts => {
  const all = <K extends 'ml' | 'g' | 'mg' | 'n' | 'spf' | 'pct'>(k: K): number[] => [...new Set(list.flatMap((f) => f[k]))];
  const some = list.filter((f) => f.codes.length);
  return { ml: all('ml'), g: all('g'), mg: all('mg'), n: all('n'), spf: all('spf'), pct: all('pct'), codes: [...new Set(some.flatMap((f) => f.codes))], pack: Math.max(...list.map((f) => f.pack)), set: list.some((f) => f.set),
    who: [...new Set(list.map((f) => f.who).join(''))].sort().join(''), kinds: usual(list.map((f) => f.kinds)), eau: usual(list.map((f) => [...f.eau])).join(''), colors: usual(list.map((f) => f.colors)), yes: [...new Set(list.map((f) => f.yes).join(''))].join(''), no: [...new Set(list.map((f) => f.no).join(''))].join('') };
};
/** What at least half of the names that say anything say: one odd title does not turn a balm into a shampoo. */
function usual(lists: string[][]): string[] {
  const said = lists.filter((l) => l.length);
  const n = new Map<string, number>();
  for (const l of said) for (const k of l) n.set(k, (n.get(k) ?? 0) + 1);
  return [...n].filter(([, c]) => c * 2 >= said.length).map(([k]) => k);
}
const pair = (q: string[], c: string[], a: string, b: string): boolean => q.includes(a) && !q.includes(b) && c.includes(b) && !c.includes(a);

/** How many differently sized things the titles speak of: 30 g + 12 g is a set of two. */
const parts = (t: Title[]): number => Math.max(0, ...t.map((x) => x.facts.ml.length + x.facts.g.length));

export const FEATURES = ['cover', 'coverMean', 'back', 'sizeSame', 'sizeNear', 'sizeDiff', 'sizeOne', 'countSame', 'countDiff', 'doseSame', 'doseDiff', 'codeSame', 'codeDiff', 'codeOne', 'packDiff', 'setDiff', 'whoDiff', 'kindSame', 'kindDiff', 'brand', 'brandMiss', 'lost', 'extra', 'titles', 'voted', 'swap', 'partsDiff', 'lead', 'priceClose', 'priceOff', 'priceFar', 'colorDiff', 'colorSame', 'withDiff'] as const;

export class NameIndex {
  private ids = new Map<string, number>();
  private docs: Doc[] = [];
  private posts: Int32Array[] = [];
  private idf: Float32Array = new Float32Array(0);
  private score: Float32Array;
  /** how many products carry each number: the 22 of "Make Over 22" says nothing about the shade */
  private numbers = new Map<string, number>();

  constructor(items: Item[]) {
    const lists: number[][] = [];
    const id = (w: string): number => {
      const k = key(w);
      let n = this.ids.get(k);
      if (n === undefined) { n = this.ids.size; this.ids.set(k, n); lists.push([]); }
      return n;
    };
    const pack = (t: string[]): Int32Array => Int32Array.from(new Set(t.map(id))).sort();
    items.forEach((x, at) => {
      const n = read(x.n);
      const other = (x.a || '').split(' | ').filter(Boolean).map(read);
      const own = pack(n.words);
      const alt = pack(other.flatMap((t) => t.words));
      const brand = pack(x.g ? read(x.g).words : []);
      const words = Int32Array.from(new Set([...own, ...alt, ...brand])).sort();
      for (const w of words) lists[w].push(at);
      this.docs.push({ price: x.p, words, own, other: alt, brand, facts: merge([n, ...other].map((t) => t.facts)), sizes: parts([n, ...other]) });
    });
    for (const d of this.docs) for (const c of d.facts.codes) this.numbers.set(c, (this.numbers.get(c) ?? 0) + 1);
    this.posts = lists.map((l) => Int32Array.from(l));
    this.idf = Float32Array.from(lists, (l) => Math.log(1 + items.length / (1 + l.length)));
    this.score = new Float32Array(items.length);
  }

  private look(t: Title): Int32Array {
    const out = new Set<number>();
    for (const w of t.words) out.add(this.ids.get(key(w)) ?? -1 - out.size);
    return Int32Array.from(out).sort();
  }
  /** Weight of `a`'s words that `b` has, and of all of them. A word no product here has still counts as said. */
  private share(a: Int32Array, b: Int32Array): { hit: number; all: number; miss: number } {
    let hit = 0;
    let all = 0;
    let miss = 0;
    let j = 0;
    for (const w of a) {
      const v = w < 0 ? 6 : this.idf[w];
      all += v;
      while (j < b.length && b[j] < w) j++;
      if (w >= 0 && b[j] === w) hit += v;
      else if (v > miss) miss = v;
    }
    return { hit, all, miss };
  }

  /** The best candidates, best first, with what the model needs to judge them. */
  candidates(titles: string[], keep = 8, price = 0): Found[] {
    const read1 = titles.map(read);
    const views = read1.map((t) => this.look(t));
    const facts = merge(read1.map((t) => t.facts));
    const union = Int32Array.from(new Set(views.flatMap((v) => [...v]))).sort();
    // How many of the names say each word: what most of them say is what the product is
    const votes = new Map<number, number>();
    for (const v of views) for (const w of v) votes.set(w, (votes.get(w) ?? 0) + 1 / views.length);
    const sizes = parts(read1);
    const known = [...union].filter((w) => w >= 0).sort((a, b) => this.idf[b] - this.idf[a]);
    const touched: number[] = [];
    let used = 0;
    for (const w of known) {
      const list = this.posts[w];
      if (used >= 3 && list.length > 2500) continue;
      if (used >= 14) break;
      used++;
      const v = this.idf[w];
      for (const d of list) {
        if (this.score[d] === 0) touched.push(d);
        this.score[d] += v;
      }
    }
    const top = touched.map((d) => ({ d, s: this.score[d] / (4 + Math.sqrt(this.docs[d].words.length)) })).sort((a, b) => b.s - a.s).slice(0, 30);
    for (const d of touched) this.score[d] = 0;
    const out = top.map(({ d }) => ({ at: d, p: 0, f: this.features(views, facts, union, votes, sizes, price, this.docs[d]) }));
    // A first judgement without the lead, then the lead over the next best
    const lead = FEATURES.indexOf('lead');
    for (const x of out) x.p = judge(x.f);
    out.sort((a, b) => b.p - a.p);
    const rank = out.map((x) => x.p);
    out.forEach((x, i) => { x.f[lead] = Math.max(-4, Math.min(4, logit(x.p) - logit(rank[i === 0 ? 1 : 0] ?? 0))); x.p = judge(x.f); });
    return out.sort((a, b) => b.p - a.p).slice(0, keep);
  }

  private features(views: Int32Array[], q: Facts, union: Int32Array, votes: Map<number, number>, sizes: number, price: number, d: Doc): number[] {
    let cover = 0;
    let sum = 0;
    let lost = 99;
    for (const v of views) {
      const s = this.share(v, d.words);
      const c = s.all ? s.hit / s.all : 0;
      sum += c;
      if (c > cover) cover = c;
      if (s.miss < lost) lost = s.miss;
    }
    let hit = 0;
    let all = 0;
    let missed = 0;
    let j = 0;
    for (const w of union) {
      const v = (w < 0 ? 6 : this.idf[w]) * votes.get(w)!;
      all += v;
      while (j < d.words.length && d.words[j] < w) j++;
      if (w >= 0 && d.words[j] === w) hit += v;
      else if (v > missed) missed = v;
    }
    const n = this.share(d.own, union);
    const o = d.other.length ? this.share(d.other, union) : n;
    const nn = n.all ? n.hit / n.all : 0;
    const oo = o.all ? o.hit / o.all : 0;
    const c = d.facts;
    const size = same([...q.ml, ...q.g], [...c.ml, ...c.g]);
    const count = same(q.n, c.n);
    const dose = [same(q.mg, c.mg), same(q.spf, c.spf), same(q.pct, c.pct)];
    const telling = (x: string): boolean => (this.numbers.get(x) ?? 0) < Math.max(12, this.docs.length * 0.004);
    const onlyQ = q.codes.filter((x) => !c.codes.includes(x));
    const onlyC = c.codes.filter((x) => !q.codes.includes(x));
    const shared = q.codes.filter((x) => c.codes.includes(x) && telling(x)).length;
    const clash = (a: string, b: string): boolean => (a === 'm' && b === 'w') || (a === 'w' && b === 'm') || (a.includes('k') !== b.includes('k'));
    const kinds = q.kinds.filter((k) => c.kinds.includes(k)).length;
    const b = d.brand.length ? this.share(d.brand, union) : null;
    // The same bottle hardly costs twice as much next door
    const gap = price > 0 && d.price > 0 ? Math.abs(Math.log(d.price / price)) : -1;
    return [cover, sum / views.length, Math.max(nn, oo), +(size === 1), +(size === 0.5), +(size === -1), +(size === 0 && (q.ml.length + q.g.length > 0) !== (c.ml.length + c.g.length > 0)),
      +(count === 1), +(count !== 1 && count !== 0), +dose.includes(1), +(dose.includes(-1) || dose.includes(0.5) || (q.eau.length > 0 && c.eau.length > 0 && ![...q.eau].some((x) => c.eau.includes(x)))),
      +(shared > 0), +(!shared && onlyQ.length > 0 && onlyC.length > 0), +(!shared && onlyQ.length > 0 !== onlyC.length > 0), +(q.pack !== c.pack), +(q.set !== c.set), +clash(q.who, c.who),
      +(kinds > 0), +((kinds === 0 && q.kinds.length > 0 && c.kinds.length > 0) || pair(q.kinds, c.kinds, 'shampoo', 'conditioner') || pair(q.kinds, c.kinds, 'conditioner', 'shampoo') || pair(q.kinds, c.kinds, 'mask', 'shampoo') || pair(q.kinds, c.kinds, 'shampoo', 'mask')), b ? +(b.hit > 0) : 0, b ? +(b.hit === 0) : 0, Math.min(lost, 9) / 9, Math.min(nn >= oo ? n.miss : o.miss, 9) / 9, Math.min(views.length, 5) / 5,
      all ? hit / all : 0, Math.min(missed, nn >= oo ? n.miss : o.miss, 9) / 9, +(sizes !== d.sizes && Math.max(sizes, d.sizes) > 1), 0, +(gap >= 0 && gap < 0.16), +(gap >= 0.4 && gap < 0.8), +(gap >= 0.8),
      +(q.colors.length > 0 && c.colors.length > 0 && !q.colors.some((x) => c.colors.includes(x))), +q.colors.some((x) => c.colors.includes(x)), +([...q.no].some((x) => c.yes.includes(x)) || [...c.no].some((x) => q.yes.includes(x)))];
  }
}

const logit = (p: number): number => Math.log(Math.max(p, 1e-6) / Math.max(1 - p, 1e-6));
const M = model as { bias: number; w: number[]; pairs: [number, number, number][] };
const at = Object.fromEntries(FEATURES.map((k, i) => [k, i])) as Record<(typeof FEATURES)[number], number>;
/**
 * What a right match almost never shows (each in under 3 of 100 pairs with the same barcode): another size,
 * count, strength, shade number or pack, another kind of thing, another person.
 */
const NEVER = [at.sizeDiff, at.countDiff, at.doseDiff, at.codeDiff, at.packDiff, at.setDiff, at.whoDiff, at.kindDiff, at.partsDiff];
/** Said by one side only, or almost equal: can be shown, not sworn to. */
export const APPROX = 0.6;
/** Logistic model over the features and a few of their products. */
export function judge(f: number[]): number {
  for (const i of NEVER) if (f[i]) return 0.02;
  let z = M.bias;
  for (let i = 0; i < f.length; i++) z += (M.w[i] ?? 0) * f[i];
  for (const [i, j, w] of M.pairs) z += w * f[i] * f[j];
  const p = 1 / (1 + Math.exp(-z));
  return f[at.sizeNear] ? Math.min(p, APPROX) : p;
}
