/**
 * Finds a product in Nahdi's own hair-care list by name. Nahdi publishes no barcodes, so the names
 * the other stores give for the exact barcode ("official" names) lead, and the user's name can veto.
 */
import * as upstream from 'studio:matcher';
import { strictCap } from './strict';

export interface NahdiItem { sku: string; ar: string; en: string; price: number; original: number | null; img: string | null; inStock: boolean }
export interface Candidate { item: NahdiItem; score: number; sim: number }
export type Verdict = 'sure' | 'doubt' | 'none';
export interface MatchResult { verdict: Verdict; best: Candidate | null; options: Candidate[] }

const SURE = 76;
const ACCEPT = 62;

/** Everyday words both languages use on labels, so an Arabic name can be checked against an English one. */
const SHARED: [RegExp, string][] = [
  [/[\p{L}]*(?:إصلاح|اصلاح|ترميم|معوض)[\p{L}]*/gu, ' repair '],
  [/[\p{L}]*(?:مكثف|مكثفه|المكثف)[\p{L}]*/gu, ' intensive '],
  [/[\p{L}]*يومي[\p{L}]*/gu, ' daily '],
  [/(?:^|\s)[\p{L}]{0,3}(?:نقي|منقي|بيور)(?=\s|$)/gu, ' pure '],
  [/[\p{L}]*لمعان[\p{L}]*|shiny/giu, ' shine '],
  [/[\p{L}]*(?:انتعاش|منعش|المنعش)[\p{L}]*|refresh\w*/giu, ' fresh '],
  [/[\p{L}]*(?:نظيف|تنظيف)[\p{L}]*|cleans\w*/giu, ' clean '],
  [/[\p{L}]*تقصف[\p{L}]*|split\s*ends?/giu, ' breakage '],
  [/[\p{L}]*(?:تغذي|مغذ)[\p{L}]*|nourish\w*|nutriti\w*/giu, ' nourish '],
  [/[\p{L}]*(?:تقوي|قوة|قوه)[\p{L}]*|strong\w*|strengthen\w*/giu, ' strength '],
  [/[\p{L}]*(?:اسطور|أسطور|ميثيك)[\p{L}]*/gu, ' mythic '],
];
export const plain = (t: string): string => {
  const s = words(t);
  // Nahdi leaves out the parent brand of these ranges
  if (/[إاأ]?[لي]?ي?لفيف|ايفليف|elvive|elseve/i.test(s) && !/لوريال|l['’]?or[eé]al/i.test(s)) return `لوريال ${s}`;
  if (/(?:ال|أل|اول)ترا\s*دو|ultra\s*d/i.test(s) && !/[غج]ار[ن]|garnier/i.test(s)) return `غارنييه ${s}`;
  return s;
};
const words = (t: string): string =>
  SHARED.reduce((a, [re, to]) => a.replace(re, to), t.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))).replace(/\s+/g, ' ').trim();

/** Lines sold side by side under nearly the same name: [belongs to it, only matters when]. */
const LINES: [RegExp, RegExp][] = [
  [/(?:^|\s)pure(?:\s|$)|سال[يـ]?سيل|salicylic/i, /هي?الور|هايلور|hyalu/i],
  [/3\s*(?:في|فى|in|[*x×])\s*1/i, /./],
  [/بروفي?[سش]|professionn?el|professional|سيري|serie/i, /لوريال|l['’]?or[eé]al/i],
];
const otherLine = (a: string, b: string): boolean => LINES.some(([is, when]) => when.test(a) && when.test(b) && is.test(a) !== is.test(b));

/** Letter triples of the canonical words: tolerant to the many Arabic spellings of a brand. */
function grams(text: string): Set<string> {
  const out = new Set<string>();
  for (const w of text.split(' ')) {
    if (w.length < 2 || /^\d+$/.test(w)) continue;
    const p = ` ${w} `;
    for (let i = 0; i + 3 <= p.length; i++) out.add(p.slice(i, i + 3));
  }
  return out;
}
const canon = (t: string): string => upstream.analyzeProduct(plain(t)).normalized;

export class NahdiIndex {
  private size: (number | null)[] = [];
  private weight: number[] = [];
  private posts = new Map<string, number[]>();
  private idf = new Map<string, number>();
  constructor(readonly items: NahdiItem[]) {}

  /** Built in slices so a phone keeps answering while it works. */
  static async build(items: NahdiItem[], pause: () => Promise<void> = async () => undefined): Promise<NahdiIndex> {
    const ix = new NahdiIndex(items);
    const sets: Set<string>[] = [];
    for (let i = 0; i < items.length; i++) {
      const g = grams(`${canon(items[i].ar)} ${canon(items[i].en)}`);
      sets.push(g);
      ix.size.push(upstream.extractSizeMl(items[i].ar) ?? upstream.extractSizeMl(items[i].en));
      for (const t of g) {
        const list = ix.posts.get(t);
        if (list) list.push(i);
        else ix.posts.set(t, [i]);
      }
      if (i % 40 === 39) await pause();
    }
    for (const [t, l] of ix.posts) ix.idf.set(t, Math.log(1 + items.length / l.length));
    for (const g of sets) ix.weight.push(Math.sqrt([...g].reduce((a, t) => a + ix.idf.get(t)! ** 2, 0)) || 1);
    return ix;
  }

  bySku(sku: string): NahdiItem | undefined { return this.items.find((i) => i.sku === sku); }

  /** Similar names, best first. A stated size must agree. */
  similar(name: string, limit: number, anySize = false): { i: number; sim: number }[] {
    const g = grams(canon(name));
    const size = upstream.extractSizeMl(name);
    const sum = new Map<number, number>();
    let norm = 0;
    for (const t of g) {
      const w = this.idf.get(t);
      if (!w) continue;
      norm += w * w;
      for (const i of this.posts.get(t)!) sum.set(i, (sum.get(i) || 0) + w * w);
    }
    norm = Math.sqrt(norm) || 1;
    return [...sum]
      .filter(([i]) => anySize || !size || !this.size[i] || Math.abs(this.size[i]! - size) <= Math.max(10, size * 0.05))
      .map(([i, s]) => ({ i, sim: s / (norm * this.weight[i]) }))
      .sort((a, b) => b.sim - a.sim)
      .slice(0, limit);
  }

  match(own: string | null, official: string[]): MatchResult {
    const names = [...new Set([...official, ...(own ? [own] : [])].map((n) => n.trim()).filter(Boolean))];
    const pool = new Map<number, number>();
    for (const n of names) for (const { i, sim } of this.similar(n, 25)) pool.set(i, Math.max(pool.get(i) || 0, sim));
    const scored = [...pool].map(([i, sim]): Candidate => ({ item: this.items[i], sim, score: judge(own, official, this.items[i]) }));
    scored.sort((a, b) => b.score + b.sim * 15 - (a.score + a.sim * 15));
    const best = scored[0] ?? null;
    const options = scored.filter((c) => c.score > 0 || c.sim > 0.3).slice(0, 4);
    if (!best || best.score < ACCEPT) return { verdict: 'none', best: null, options };
    const rival = scored[1];
    const tie = rival && rival.score >= ACCEPT && rival.item.price !== best.item.price && best.score + best.sim * 15 - (rival.score + rival.sim * 15) < 2;
    return { verdict: best.score >= SURE && !tie ? 'sure' : 'doubt', best, options };
  }
}

function one(name: string, title: string): number {
  if (!title) return 0;
  const a = plain(name);
  const b = plain(title);
  return Math.min(upstream.scoreCandidate(upstream.analyzeProduct(a), b).score, strictCap(a, b), otherLine(a, b) ? 45 : 99);
}
/** Arabic and English titles describe the same bottle: the clearer one counts. */
const score = (name: string, it: NahdiItem): number => Math.max(one(name, it.ar), one(name, it.en));

function judge(own: string | null, official: string[], it: NahdiItem): number {
  const theirs = upstream.extractSizeMl(plain(it.ar)) ?? upstream.extractSizeMl(it.en);
  const sizes = [own, ...official].map((n) => (n ? upstream.extractSizeMl(plain(n)) : null)).filter((n): n is number => n !== null);
  // Nearly the same size (190 / 200) may be a re-labelled bottle or another one: he decides
  const cap = theirs && sizes.some((n) => n !== theirs) ? 74 : 99;
  const w = own ? Math.min(score(own, it), cap) : null;
  if (official.length === 0) return w ?? 0;
  const best = Math.min(Math.max(...official.map((n) => score(n, it))), cap);
  if (best < ACCEPT) return Math.max(best, Math.min(w ?? 0, 74));
  const mine = own ? upstream.extractSizeMl(plain(own)) : null;
  if (mine && theirs && Math.abs(mine - theirs) > Math.max(10, mine * 0.05)) return 40;
  // The user's own name disagrees: never silent, he gets asked
  if (own && otherLine(plain(own), plain(`${it.ar} ${it.en}`))) return Math.min(best, 74);
  return w !== null && w < 40 ? Math.min(best, 74) : best;
}
