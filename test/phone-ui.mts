/**
 * The built app in a phone-sized Chromium against the stand-in shops. `gate` runs before every automatic
 * update and checks what must always hold; the full run also walks through the screens.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as XLSX from 'xlsx';
import { openApp } from './browser.mts';
import { LOREAL, town, TOWN } from './shops';

const GATE = process.argv.includes('gate');
const a = await openApp(town());
const { page, ask, shot, back, shops } = a;
const prices = (r: any): Record<string, number | null> => Object.fromEntries(Object.values(r.stores as Record<string, any>).map((s) => [s.store, s.found ? s.price : null]));
const EXPECTED = { daralamirat: 13.57, niceone: 15, nahdi: 18.95, careoutlet: 13.8, whites: 24.27, united: 21.16, lemon: 22, boots: null, dawaa: null, sephora: null };
const noSideScroll = async (where: string): Promise<void> => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `sideways scroll: ${where}`);
const done = async (): Promise<never> => {
  assert.deepEqual(a.errors, []);
  await a.close();
  console.log(GATE ? 'gate OK' : 'phone UI OK');
  process.exit(0);
};

// A list of 241 items from a file, all eight shops, names and barcodes
await page.locator('.start').waitFor();
assert.match(await page.locator('.hd small').innerText(), /إصدار 2\.0\.\d+/);
await noSideScroll('start');
const CSV = `${process.env.SHOTS || '/tmp/shots'}/list.csv`;
fs.writeFileSync(CSV, `\ufeff${['الباركود,اسم الصنف,سعر البيع,التكلفة,المورد,الرصيد', `${LOREAL.code},شامبو لوريال باريس جليكو جلوس 400 مل,19.95,12,مورد أ,5`, ...TOWN.map((t, i) => `${t.code},${t.ar},${t.price + (i % 7) - 2},${(t.price * 0.7).toFixed(2)},مورد ${i % 4},${i % 3}`)].join('\n')}`);
await page.locator('input[type=file]').first().setInputFiles(CSV);
await page.locator('.pc').first().waitFor();
const first = await a.settled();
assert.equal(first.total, TOWN.length + 1);
assert.deepEqual(first.done.failed, []);
const view = await ask(`/api/product?id=${LOREAL.code}`);
assert.deepEqual(prices(view.record), EXPECTED);
assert.equal(view.record.stores.nahdi.title, 'لوريال باريس الفيف جليكو جلوس شامبو 400 مل');
const kpis = (await ask('/api/home')).kpis;
assert.equal(kpis.found, TOWN.length + 1);
// Every price shown is the shop's own for that very product
const rows = (await ask('/api/list', { query: {}, size: 200 })).rows;
let sure = 0;
for (const { product, record } of rows.slice(1)) {
  const t = TOWN.find((x) => x.code === product.id)!;
  for (const [k, d] of [['nahdi', 3.25], ['united', 1.75], ['lemon', 4], ['daralamirat', 0.5], ['careoutlet', -0.75]] as const) {
    const s = record.stores[k];
    if (s.found && s.matchMethod !== 'name_fuzzy') { sure++; assert.equal(s.price, Math.round((t.price + d) * 100) / 100, `${product.name} in ${k}: ${s.title}`); }
  }
}
assert.ok(sure > 500, `only ${sure} sure prices`);

// The next update asks for the prices alone, and sees what moved
for (const x of shops.goods.nahdi!) if (x.i === '100009001') x.p = 9.95;
const before = { ...shops.asked };
await ask('/api/update', {});
const second = await a.settled();
assert.deepEqual([second.done.down, second.done.up], [1, 0]);
assert.ok(shops.asked.nahdi - before.nahdi <= 1, 'one request is enough');
assert.equal(prices((await ask(`/api/product?id=${LOREAL.code}`)).record).nahdi, 9.95);
assert.equal((await ask('/api/changes')).rows[0].to, 9.95);

// Closed and opened: all still there, without a new reading of the shops
await page.waitForTimeout(500);
const asked = JSON.stringify(shops.asked);
await page.reload();
await page.locator('.pc').first().waitFor();
await page.waitForTimeout(1800);
assert.equal(JSON.stringify(shops.asked), asked);
assert.match(await page.locator('.pc').first().innerText(), /9\.95[\s\S]*النهدي/);
await noSideScroll('home');
await shot('home');
if (GATE) await done();

// A shop that refuses keeps its old prices, says so, and is asked again
shops.down.add('whites');
await ask('/api/update', {});
const third = await a.settled();
assert.deepEqual(third.done.failed, ['whites']);
assert.equal(prices((await ask(`/api/product?id=${LOREAL.code}`)).record).whites, 24.27);
await page.locator('.warn').waitFor();
assert.match(await page.locator('.warn').innerText(), /وايتس/);
shops.down.clear();
await page.locator('.warn button').tap();
await a.settled();
await page.locator('.warn').waitFor({ state: 'detached' });

// Search, sort and filters
await page.getByRole('searchbox', { name: 'بحث في القائمة' }).fill('دوف شامبو');
await page.waitForFunction(() => document.querySelector('.count')?.textContent?.startsWith('12 '));
await page.getByRole('searchbox', { name: 'بحث في القائمة' }).fill('');
await page.getByRole('button', { name: 'فلاتر' }).tap();
await page.getByRole('button', { name: /^نيفيا/ }).tap();
await page.getByRole('button', { name: 'عرض النتائج' }).tap();
await page.waitForFunction(() => document.querySelector('.count')?.textContent?.startsWith('60 '));
await page.getByRole('button', { name: 'فلاتر' }).tap();
await shot('filters');
await page.getByRole('button', { name: 'مسح الكل' }).tap();
await back();
await page.waitForFunction(() => document.querySelector('.count')?.textContent?.startsWith('241 '));
// The list grows as it is scrolled
await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
await page.waitForFunction(() => document.querySelectorAll('.pc').length > 60);
await page.evaluate(() => scrollTo(0, 0));

// One item: wrong match, a price by hand, a target
await page.locator('.pc button').first().tap();
await page.locator('.shops b').first().waitFor();
await shot('item');
await page.getByRole('button', { name: 'المطابقة غلط: النهدي' }).tap();
await page.getByRole('button', { name: 'المنتج غلط، احذفه' }).tap();
await page.getByRole('button', { name: 'تراجع' }).tap();
await page.getByRole('button', { name: 'المطابقة غلط: النهدي' }).waitFor();
assert.equal(prices((await ask(`/api/product?id=${LOREAL.code}`)).record).nahdi, 9.95);
await page.getByRole('button', { name: 'اكتب السعر' }).last().tap();
await page.getByLabel('سعر سيفورا').fill('٨٫٥');
await page.locator('.hand button').tap();
await page.waitForFunction(() => document.querySelector('.hero small')?.textContent?.includes('سيفورا'));
await page.getByRole('button', { name: 'تابِع' }).tap();
await page.locator('.goal input').fill('8');
await page.locator('.goal button').tap();
await page.locator('.goal small').waitFor();
await noSideScroll('item');
await back();

// Every screen opens and closes with the back button
for (const [name, open] of [
  ['own', () => page.getByRole('button', { name: 'أسعاري', exact: true }).tap()], ['watch', () => page.getByRole('button', { name: 'المتابعة' }).tap()],
  ...['المتاجر والتحديث', 'تحليل السوق', 'إضافة أصناف'].map((t, i): [string, () => Promise<void>] => [['stores', 'market', 'add'][i], async () => { await page.getByRole('button', { name: 'المزيد' }).tap(); await page.locator('.menu').getByRole('button', { name: new RegExp(t) }).tap(); }]),
] as [string, () => Promise<void>][]) {
  await open();
  await page.locator('.screen').waitFor();
  await page.waitForTimeout(600);
  assert.ok((await page.locator('.screen').innerText()).length > 40, name);
  assert.ok(await page.locator('.screen').evaluate((e: HTMLElement) => e.scrollWidth <= e.clientWidth), `${name} fits`);
  await shot(name);
  assert.equal(await back(), true);
  await page.locator('.screen').waitFor({ state: 'detached' });
}
await ask('/api/auto', { every: 'daily', at: '04:30', wifi: false });
assert.match((await ask('/api/status')).status.nextAt, /T01:30/); // 04:30 in Riyadh

// Typed and scanned barcodes; one that no list has
shops.goods.daralamirat!.push({ i: '777', n: 'منتج جديد 50 مل', p: 5, b: ['6299999999990'] });
await page.getByRole('button', { name: 'المزيد' }).tap();
await page.locator('.menu').getByRole('button', { name: /إضافة أصناف/ }).tap();
await page.getByLabel('اكتب الباركود').fill('6299999999990');
assert.equal(await page.locator('.nav').isVisible(), false, 'the bar leaves room for the keyboard');
await page.keyboard.press('Enter');
await page.locator('.hero b').waitFor();
assert.match(await page.locator('.product h2').innerText(), /منتج جديد/);
await back(); await back();
await page.getByRole('button', { name: 'مسح باركود' }).last().tap();
await page.locator('.product .hero b').waitFor({ timeout: 20_000 });
assert.match(await page.locator('.product header small').innerText(), /3610340673801/);
await back();

// The Excel report
const file = page.waitForEvent('download');
await page.getByRole('button', { name: 'إكسيل', exact: true }).tap();
const wb = XLSX.read(fs.readFileSync(await (await file).path()));
assert.deepEqual(wb.SheetNames, ['الملخص', 'المقارنة', 'تغيرات الأسعار']);
const sheet = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets['المقارنة'], { range: 'B4:AB300' });
const mine = sheet.find((r) => r['الباركود / Barcode'] === LOREAL.code)!;
assert.deepEqual([mine['سعري / My price'], mine['أقل سعر / Lowest'], mine['المتجر / Store']], [19.95, 8.5, 'سيفورا']);

// Everything of his is deleted after one question, and stays deleted
await page.getByRole('button', { name: 'المزيد' }).tap();
await shot('more');
await page.getByRole('button', { name: 'حذف كل البيانات' }).tap();
await shot('wipe');
await page.getByRole('button', { name: 'رجوع' }).tap();
assert.ok((await ask('/api/status')).status.total > 200, 'nothing goes before the second tap');
await page.getByRole('button', { name: 'حذف كل البيانات' }).tap();
await page.getByRole('button', { name: 'احذف الكل' }).tap();
await page.locator('.start').waitFor();
await page.waitForTimeout(500);
await page.reload();
await page.locator('.start').waitFor();
const bare = await ask('/api/status');
assert.deepEqual([bare.status.total, bare.status.hasStock, (await ask('/api/own')).count, (await ask('/api/watch')).items.length, (await ask('/api/changes')).total], [0, false, 0, 0, 0]);
assert.ok(bare.status.shelves.nahdi.n > 200, 'what the shops sell is kept');
await ask('/api/restore', {}).then(() => assert.fail('the last list is gone too'), () => undefined);
await ask('/api/lookup', { barcode: LOREAL.code });
assert.deepEqual(prices((await ask(`/api/product?id=${LOREAL.code}`)).record), { ...EXPECTED, nahdi: 9.95 });

// On mobile data the first reading asks first
await a.close();
const mobile = await openApp(town(), async (ctx) => { await ctx.addInitScript(`Object.defineProperty(navigator, 'connection', { value: Object.assign(new EventTarget(), { type: 'cellular' }) });`); });
await mobile.page.locator('.first').waitFor();
await mobile.page.waitForTimeout(2500);
assert.deepEqual(mobile.shops.asked, {});
await mobile.shot('mobile-data');
await mobile.page.locator('.first .main').tap();
await mobile.settled();
await mobile.page.locator('.first').waitFor({ state: 'detached' });
assert.equal(Object.keys(mobile.shops.asked).length, 8);
await mobile.close();

// The phone's clock with the app closed: the same pages without a screen, asked by PriceJobService
const night = await openApp(town(), async (ctx) => {
  await ctx.addInitScript(`window.__report = new Promise((ok) => { window.RasadJob = { done: ok, http(id, r) {
    const q = JSON.parse(r);
    fetch(q.url, { method: q.method, headers: q.headers, body: q.body }).then(async (x) => window.__rasadHttp(id, { status: x.status, headers: {}, text: await x.text() }));
  } }; });`);
});
const report = JSON.parse(await night.page.evaluate(() => (window as any).__report));
assert.ok(report && !report.error, JSON.stringify(report));
assert.ok(Object.keys(night.shops.asked).length === 8);
const nightly = await night.page.evaluate(() => new Promise<any>((ok) => { const q = indexedDB.open('rasad-cat'); q.onsuccess = () => { const g = q.result.transaction('kv').objectStore('kv').get('sync'); g.onsuccess = () => ok(g.result); }; }));
assert.ok(nightly.last.prices > 1000 && nightly.open === null, JSON.stringify(nightly));
assert.equal(await night.page.evaluate(() => document.querySelectorAll('.nav').length), 0, 'no screen is drawn');
assert.deepEqual(night.errors, []);
await night.close();
assert.deepEqual(a.errors, []);
console.log('phone UI OK');
process.exit(0);
