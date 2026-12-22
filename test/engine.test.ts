import assert from 'node:assert/strict';
import test from 'node:test';
import { createEngine, type StoreFile } from '../server/core';
import type { ProductItem } from '../src/types';
import { analyzeProduct, scoreCandidate } from '../server/matcher';
import { mockStore } from './mock-stores';

const slow = { ms: 0 };
globalThis.fetch = (async (url: string, init?: RequestInit) => {
  if (slow.ms) await new Promise((r) => setTimeout(r, slow.ms));
  const m = mockStore(String(url), init?.body as string | undefined);
  if (!m) throw new Error(`unexpected ${url}`);
  return new Response(m.body, { status: m.status, headers: { 'content-type': m.type } });
}) as typeof fetch;

const P1: ProductItem = { id: '3610340673801', name: 'شامبو لوريال باريس جليكو جلوس 400 مل', brand: 'لوريال باريس', category: 'شامبو', size: '400مل' };

function setup(catalog: ProductItem[]) {
  const mem: Partial<Record<StoreFile, unknown>> = {};
  const eng = createEngine({
    read: <T,>(f: StoreFile) => (mem[f] as T) ?? null,
    write: (f, d) => { mem[f] = d; },
    remove: (f) => { delete mem[f]; },
    defaultCatalog: () => structuredClone(catalog),
  });
  const routes = new Map<string, (q: unknown, s: unknown) => unknown>();
  eng.registerRoutes({ get: (p, h) => routes.set('GET ' + p, h), post: (p, h) => routes.set('POST ' + p, h) });
  const call = (key: string, body: unknown = {}) =>
    new Promise<{ status: number; json: any }>((resolve) => {
      let status = 200;
      const res = { status(c: number) { status = c; return res; }, json: (json: unknown) => resolve({ status, json }) };
      void routes.get(key)!({ body, query: {} }, res);
    });
  const idle = async () => { for (let i = 0; i < 200; i++) { await new Promise((r) => setTimeout(r, 50)); if (!eng.isRunning()) return; } throw new Error('never idle'); };
  return { eng, call, idle };
}

test('one product: four stores, right prices, right cheapest', async () => {
  const { call } = setup([P1]);
  const { json } = await call('POST /api/scrape/one', { productId: P1.id });
  const s = json.record.stores;
  assert.deepEqual([s.daralamirat.price, s.niceone.price, s.nahdi.price, s.careoutlet.price], [13.57, 15, 18.95, 13.8]);
  assert.equal(s.careoutlet.stockQty, 4);
  assert.equal(s.niceone.matchMethod, 'barcode');
  assert.equal(json.record.lowestStore, 'daralamirat');
  assert.equal(json.record.spread, 5.38);
});

test('a list uploaded while a scan is running does get scanned, and nothing old leaks in', async () => {
  const many = Array.from({ length: 12 }, (_, i) => ({ ...P1, id: `90000000000${10 + i}` }));
  const { eng, call, idle } = setup(many);
  slow.ms = 120;
  await call('POST /api/scrape/all', { mode: 'all' });
  assert.equal(eng.isRunning(), true);
  await call('POST /api/catalog/import', { mode: 'replace', clearOldPrices: true, autoStart: true, items: [P1] });
  await new Promise((r) => setTimeout(r, 2500));
  await idle();
  slow.ms = 0;
  const { json } = await call('GET /api/catalog');
  assert.deepEqual(Object.keys(json.prices), [P1.id]);
  await call('POST /api/scrape/stop');
});

test('clear, reset and refresh interval', async () => {
  const { call, idle, eng } = setup([P1]);
  await call('POST /api/lookup/one', { barcode: P1.id });
  assert.equal(Object.keys((await call('GET /api/catalog')).json.prices).length, 1);
  await call('POST /api/cache/clear', { clearCatalog: true });
  const empty = (await call('GET /api/catalog')).json;
  assert.deepEqual([empty.catalog.length, Object.keys(empty.prices).length], [0, 0]);
  assert.equal((await call('POST /api/catalog/reset')).json.totalProducts, 1);
  await idle();
  await call('POST /api/scrape/config', { refreshIntervalMin: 60 });
  assert.equal(eng.getSettings().refreshIntervalMin, 60);
  await call('POST /api/scrape/stop');
});

test('strict matching: same brand/type/size but another variant is not a match', () => {
  const score = (a: string, b: string) => scoreCandidate(analyzeProduct(a), b).score;
  const reject: [string, string][] = [
    ['شامبو شعر لوريال الفيف ميكرو كراتين وزيت الحبة السوداء للشعر الطويل والمجعد 400 مل', 'لوريال باريس شامبو ايفليف جليكوليك جلوس - 400مل'],
    ['بلسم غارنييه الترا دوكس ماء الرز لترطيب الشعر 360مل', 'غارنيير الترا دو ترطيب العنب بلسم360 مل'],
    ['شامبو للشعر هيربل بثمرة القهوة العربية 400مل', 'هيربل إسنسز بيو:رينيو شامبو بالفراولة البيضاء والنعناع الحلو - 400 مل'],
    ['شامبو شعر غارنيه 400 مل العسل للشعر التالف والضعيف', 'غارنييه الترا دو شامبو و بلسم 2 في 1 للاطفال بالمشمش 400مل'],
    ['بلسم شعر دوف 350 مل لتساقط الشعر', 'دوف بلسم إصلاح الاطراف المتقصفة 350 مل'],
  ];
  reject.push(['شامبو شعر ايلفيف جليكوليك جلوس من لوريال - 400مل', 'لوريال الفيف شامبو جليكوليك جلوس 400 مل عبوة مزدوجة']);
  const accept: [string, string][] = [
    ['شامبو لوريال باريس جليكو جلوس 200مل', 'إلفيف جلايكوليك غلوس شامبو 200 مل'],
    ['بلسم شعر هربل اسنسز 400مل بزيت مورينجا الذهبي ك*24', 'هيربال ايسنز بلسم زيت مورينغا الذهبي العضوي 400 مل'],
    ['شامبو شعر صن سيلك 700 مل قوة ولمعان', 'صانسيلك شامبو قوة ولمعان 700 مل'],
    ['دوف شامبو بوند اصلاح 350مل', 'دوف شامبو بوند إصلاح 350 مل'],
  ];
  for (const [a, b] of reject) assert.ok(score(a, b) < 62, `should reject: ${a} / ${b} (${score(a, b)})`);
  for (const [a, b] of accept) assert.ok(score(a, b) >= 64, `should accept: ${a} / ${b} (${score(a, b)})`);
});

test('barcode-only lookup is named after the fullest store title', async () => {
  const { call } = setup([]);
  const { json } = await call('POST /api/lookup/one', { barcode: P1.id });
  assert.match(json.product.name, /400/);
  assert.equal(json.record.stores.nahdi.price, 18.95);
  await call('POST /api/scrape/stop');
});
