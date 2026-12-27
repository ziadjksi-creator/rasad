/** The parts that decide a price, each on its own. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { NameIndex, SHOW, SURE } from '../phone/catalog/match';
import type { Item } from '../phone/catalog/stores';
import { retryAfter } from '../phone/catalog/http';
import { parseText } from '../phone/engine/parse-list';
import { TOWN, LOREAL, town } from './shops';

const shop = (names: string[]): NameIndex => NameIndex.of([...names.map((n, i): Item => ({ i: String(i), n, p: 20 })), ...TOWN.map((t): Item => ({ i: t.code, n: t.ar, a: t.en, g: t.brand, p: t.price }))]);
const best = (names: string[], mine: string[]) => shop(names).candidates(mine, 3)[0];

test('the same product in other words is found, and trusted', () => {
  const nahdi = town().goods.nahdi!;
  const f = NameIndex.of(nahdi).candidates(['شامبو لوريال باريس جليكو جلوس 400 مل', LOREAL.en, LOREAL.ar], 3)[0];
  assert.equal(nahdi[f.at].i, '100009001');
  assert.ok(f.p >= SURE, String(f.p));
});
test('another size, kind, count or shade is never shown', () => {
  const mine = 'شامبو لوريال باريس جليكو جلوس 400 مل';
  for (const other of ['لوريال باريس جليكو جلوس شامبو 200 مل', 'لوريال باريس جليكو جلوس بلسم 400 مل', 'لوريال باريس جليكو جلوس شامبو 400 مل عبوتين']) {
    const f = best([other], [mine]);
    assert.ok(!f || f.at !== 0 || f.p < SHOW, `${other} ${f?.p}`);
  }
  const shade = best(['ميبيلين روج سوبر ستاي مات انك 5 مل رقم 20'], ['ميبيلين روج سوبر ستاي مات انك 5 مل رقم 15']);
  assert.ok(!shade || shade.at !== 0 || shade.p < SHOW, String(shade?.p));
});
test('a shade named on one side only is not trusted', () => {
  const f = best(['ميبيلين روج سوبر ستاي مات انك 5 مل رقم 20'], ['ميبيلين روج سوبر ستاي مات انك 5 مل']);
  assert.ok(!f || f.at !== 0 || f.p < SURE, String(f?.p));
});
test('a shop that asks for patience gets it', () => {
  assert.equal(retryAfter('30'), 30_000);
  assert.equal(retryAfter(null), null);
  assert.equal(retryAfter('Wed, 23 Dec 2026 10:00:10 GMT', Date.parse('2026-12-23T10:00:00Z')), 10_000);
});
test('pasted lines: barcode and name in any order, twice counts once', () => {
  const p = parseText('3610340673801  شامبو لوريال 400 مل\nبلسم فاتيكا\t6281006438828\n٣٦١٠٣٤٠٦٧٣٨٠١\n');
  assert.deepEqual(p.items.map((x) => x.id), ['3610340673801', '6281006438828']);
  assert.match(p.items[0].name, /لوريال/);
});

test('Al-Nahdi "OOS" can be bought, and Dar Al Amirat goes by its status', async () => {
  const was = globalThis.fetch;
  const answer = (d: unknown): void => { globalThis.fetch = (async () => new Response(JSON.stringify(d))) as typeof fetch; };
  try {
    const { SOURCES } = await import('../phone/catalog/stores');
    const { Shop } = await import('../phone/catalog/http');
    const got: { i: string; x?: 1 }[] = [];
    answer({ results: [{ objectID: '7', hidden_item: 'OOS', price: { SAR: { default: 23 } } }] });
    await SOURCES.nahdi!.prices!(new Shop('t', 1, undefined, 0), ['7'], (l) => got.push(...l), () => undefined);
    for (const [status, is_available] of [['sale', false], ['out', true], ['hidden', false]] as const) {
      answer({ response: { results: [{ id: `${status}_ar`, price: 5, status, is_available }] } });
      await SOURCES.daralamirat!.ask!(new Shop('t', 1, undefined, 0), [status], (l) => got.push(...l));
    }
    assert.deepEqual(got.map((x) => [x.i, x.x]), [['7', undefined], ['sale', undefined], ['out', 1], ['hidden', 1]]);
  } finally { globalThis.fetch = was; }
});
