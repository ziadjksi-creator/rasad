/**
 * Learns which English word an Arabic one stands for, from shops that name each product in both languages
 * (IBM Model 1, both directions). Run by hand on catalogues read by phone/catalog; writes only words.
 *   npx tsx tools/lexicon.mts <folder with *.dump>
 */
import fs from 'node:fs';
const file = new URL('../phone/catalog/lexicon.json', import.meta.url);
fs.writeFileSync(file, '{}'); // learn from the words as written, not as an older lexicon read them
const { plain, read } = await import('../phone/catalog/text');
const dir = process.argv[2];
const load = (k: string): any[] => JSON.parse(fs.readFileSync(`${dir}/${k}.dump`, 'utf8'));
const en = JSON.parse(fs.readFileSync(`${dir}/nahdi-en.dump`, 'utf8')) as Record<string, string>;
const pairs: [string[], string[]][] = [];
const ar = (w: string): boolean => /[\u0600-\u06FF]/.test(w);
const add = (a?: string, b?: string): void => {
  if (!a || !b || !/[\u0600-\u06FF]/.test(a)) return;
  const A = read(a).words.filter(ar);
  const E = read(b).words.filter((w) => !ar(w) && /^[a-z][a-z0-9]+$/.test(w));
  if (A.length && E.length && A.length < 16 && E.length < 16) pairs.push([A, ['∅', ...E]]);
};
for (const k of ['whites', 'niceone', 'lemon', 'boots']) for (const x of load(k)) add(x.n, x.a);
for (const x of load('united')) add(x.n, x.a?.split(' | ')[0]);
for (const x of load('nahdi')) add(x.n, en[x.i]);
console.log('pairs', pairs.length);
type T = Map<string, Map<string, number>>;
function model(P: [string[], string[]][], rounds: number): T { // t(target | source): target words explained by source words
  let t: T | null = null;
  for (let k = 0; k < rounds; k++) {
    const c: T = new Map();
    const total = new Map<string, number>();
    for (const [tar, src] of P) for (const w of tar) {
      let z = 0;
      const ps = src.map((s) => { const p = t ? t.get(s)?.get(w) ?? 1e-9 : 1; z += p; return p; });
      src.forEach((s, i) => {
        const g = ps[i] / z;
        if (g < 1e-4) return;
        let m = c.get(s); if (!m) c.set(s, (m = new Map()));
        m.set(w, (m.get(w) ?? 0) + g);
        total.set(s, (total.get(s) ?? 0) + g);
      });
    }
    for (const [s, m] of c) { const z = total.get(s)!; for (const [w, v] of m) { if (v / z < 1e-4) m.delete(w); else m.set(w, v / z); } }
    t = c;
  }
  return t!;
}
// How likely an Arabic word becomes each English word, and the other way round
const e2a = model(pairs, 8); // t(a | e)
const a2e = model(pairs.map(([A, E]) => [E.slice(1), ['∅', ...A]]), 8); // t(e | a)
const seen = new Map<string, number>();
for (const [A] of pairs) for (const w of A) seen.set(w, (seen.get(w) ?? 0) + 1);
const out: Record<string, string> = {};
for (const [a, m] of a2e) {
  if (a === '∅' || (seen.get(a) ?? 0) < 4) continue;
  const best = [...m].map(([e, p]) => ({ e, p, q: e2a.get(e)?.get(a) ?? 0 })).sort((x, y) => y.p * Math.sqrt(y.q + 1e-6) - x.p * Math.sqrt(x.q + 1e-6))[0];
  if (best && best.p >= 0.3 && best.q >= 0.015 && best.p * best.q >= 0.02) out[a] = best.e;
}
const sorted = Object.fromEntries(Object.entries(out).sort(([x], [y]) => (x < y ? -1 : 1)));
fs.writeFileSync(file, JSON.stringify(sorted));
console.log('words', Object.keys(sorted).length, 'bytes', JSON.stringify(sorted).length);
const show = 'شامبو بلسم شعر مرطب كريم احمر شفاه زيت عطر لوريال فازلين نيفيا وردي ازرق حساسه جافه دهنيه اطفال رجال ارغان جليكوليك صبار عسل لوز ليمون فراوله قهوه كثيف مجعد مصبوغ تساقط قشره بخاخ مسحوق ظلال عيون حواجب رموش اسنان فرشاه سيراميد ساليسيليك مات لامع غامق فاتح بيج'.split(' ');
console.log(show.map((w) => `${w}=${sorted[plain(w)] ?? '-'}`).join(' '));
