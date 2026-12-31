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
const EXPECTED = { daralamirat: 13.57, niceone: 15, nahdi: 18.95, careoutlet: 13.8, whites: 24.27, united: 21.16, lemon: 22, boots: null, dawaa: null, sephora: null, amazon: null, noon: null, bader: null };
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
// A list this short asks for its own items: no shop with barcodes is read whole, and what a shop lacks is said to be absent
{
  const { shelves } = (await ask('/api/status')).status;
  for (const k of ['daralamirat', 'careoutlet', 'whites', 'boots']) assert.ok(shelves[k].asks && shelves[k].n <= shops.goods[k as 'boots']!.length, k);
  assert.ok(!shelves.nahdi.asks);
  assert.equal(view.record.stores.boots.found, false);
  const goods = Object.fromEntries((['daralamirat', 'careoutlet', 'whites', 'boots'] as const).map((k) => [k, new Set(shops.goods[k]!.map((x) => x.b![0]))]));
  for (const { product, record } of rows) for (const k of ['daralamirat', 'careoutlet', 'whites', 'boots'] as const) assert.equal(record.stores[k]?.found, goods[k].has(product.id), `${product.id} in ${k}`);
}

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
if (GATE) {
  // The same in a list too long for that: the shops are read whole, and answer the same
  assert.deepEqual(a.errors, []);
  await a.close();
  const b = await openApp(town());
  // It arrives while the first update is under way and some shops are already done
  b.shops.slow = 2500;
  for (let s: any = {}; !(s.running && s.stores.whites?.state === 'done'); await b.page.waitForTimeout(50)) s = (await b.ask('/api/status')).status;
  const LONG = CSV.replace('list.csv', 'long.csv');
  fs.writeFileSync(LONG, `${fs.readFileSync(CSV, 'utf8')}\n${Array.from({ length: 1200 }, (_, i) => `${7000000000000 + i},صنف خاص رقم ${i},5,3,مورد أ,1`).join('\n')}`);
  await b.page.locator('input[type=file]').first().setInputFiles(LONG);
  await b.page.locator('.pc').first().waitFor();
  b.shops.slow = 0;
  assert.deepEqual((await b.settled(120)).done.failed, []);
  assert.deepEqual(prices((await b.ask(`/api/product?id=${LOREAL.code}`)).record), EXPECTED);
  assert.ok(!(await b.ask('/api/status')).status.shelves.whites.asks);
  assert.deepEqual(b.errors, []);
  await b.close();
  console.log('gate OK');
  process.exit(0);
}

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
await page.getByRole('button', { name: 'راجع مطابقة النهدي' }).tap();
await page.getByRole('button', { name: 'المنتج غلط، احذفه' }).tap();
await page.getByRole('button', { name: 'تراجع' }).tap();
await page.getByRole('button', { name: 'راجع مطابقة النهدي' }).waitFor();
assert.equal(prices((await ask(`/api/product?id=${LOREAL.code}`)).record).nahdi, 9.95);
await page.locator('.shops > div', { hasText: 'سيفورا' }).getByRole('button', { name: 'اكتب السعر' }).tap();
await page.getByLabel('سعر سيفورا').fill('٨٫٥');
await page.locator('.hand span button').tap();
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
shops.goods.daralamirat!.push({ i: '777', n: 'منتج جديد 50 مل', p: 5, b: ['6299999999998'] });
await page.getByRole('button', { name: 'المزيد' }).tap();
await page.locator('.menu').getByRole('button', { name: /إضافة أصناف/ }).tap();
await page.getByLabel('اكتب الباركود').fill('6299999999998');
assert.equal(await page.locator('.nav').isVisible(), false, 'the bar leaves room for the keyboard');
await page.keyboard.press('Enter');
await page.locator('.hero b').waitFor();
assert.match(await page.locator('.product h2').innerText(), /منتج جديد/);
await back(); await back();
await page.getByRole('button', { name: 'مسح باركود' }).last().tap();
await page.locator('.product .hero b').waitFor({ timeout: 20_000 });
assert.match(await page.locator('.product header small').innerText(), /3610340673801/);
await back();

// Looking by name after a scan can be turned off; the item then has a button for it
const other = TOWN.find((t, i) => i % 5 === 2 && shops.goods.nahdi)!;
await ask('/api/remove', { ids: [other.code] });
await page.getByRole('button', { name: 'المزيد' }).tap();
await page.getByRole('switch', { name: /البحث بالاسم بعد الفحص/ }).tap();
await page.waitForFunction(() => document.querySelector('.menu .switch')?.getAttribute('aria-checked') === 'false');
await shot('more-names');
await page.locator('.menu').getByRole('button', { name: /إضافة أصناف/ }).tap();
await page.getByLabel('اكتب الباركود').fill(other.code);
await page.keyboard.press('Enter');
await page.keyboard.press('Enter'); // these made-up codes have no true last digit
const seek = page.getByRole('button', { name: /^ابحث بالاسم في/ });
await seek.waitFor();
const quick = await ask(`/api/product?id=${other.code}`);
assert.deepEqual([quick.unsought.length, quick.record.stores.nahdi?.found ?? false], [3, false]);
await shot('scan-quick');
await seek.tap();
await seek.waitFor({ state: 'detached' });
assert.deepEqual((await ask(`/api/product?id=${other.code}`)).unsought, []);
await back(); await back();
await page.reload();
await page.locator('.pc').first().waitFor();
assert.equal((await ask('/api/status')).status.byNameToo, false, 'kept after closing');
await ask('/api/scan-names', { on: true });

// "Not found by name" offers the nearest, and what he picks counts from then on, whatever happens to the list
const lone = TOWN[7];
await ask('/api/rename', { id: lone.code, name: `${lone.ar} عبوة غريبة جدا مختلفة` });
const nearest = await ask(`/api/near?id=${lone.code}&store=lemon`);
assert.ok(nearest.items.length > 1 && nearest.items[0].url && nearest.items[0].price > 0);
const chosen = nearest.items[1];
const taken = await ask('/api/pick', { id: lone.code, store: 'lemon', at: chosen.at, url: chosen.url });
assert.deepEqual([taken.record.stores.lemon.title, taken.record.stores.lemon.matchMethod], [chosen.title, 'name_exact']);
await ask('/api/update', { mode: 'full' });
await a.settled();
assert.equal((await ask(`/api/product?id=${lone.code}`)).record.stores.lemon.title, chosen.title, 'kept after everything was read anew');
await ask('/api/rename', { id: lone.code, name: lone.ar });

// A shop he turns off is not asked anything, neither by a scan nor by an update
const hits = (): number => shops.asked.nahdi ?? 0;
await ask('/api/shops', { off: ['nahdi'] });
const quiet0 = hits();
await ask('/api/update', { mode: 'full' });
await a.settled();
await ask('/api/lookup', { barcode: LOREAL.code });
assert.equal(hits(), quiet0, 'nobody asked Al-Nahdi');
assert.equal((await ask(`/api/product?id=${LOREAL.code}`)).record.stores.nahdi, undefined);
await ask('/api/shops', { off: [] });
await ask('/api/lookup', { barcode: LOREAL.code });
assert.ok(hits() > quiet0);

// "Stop" stops at once, though the shops take their time, and nothing starts it again behind his back
shops.slow = 6000;
await ask('/api/update', { mode: 'full' });
await page.locator('.up-card').waitFor();
await page.waitForTimeout(700);
const pressed = Date.now();
await page.getByRole('button', { name: 'إيقاف' }).tap();
await page.locator('.up-card').waitFor({ state: 'detached' });
assert.ok(Date.now() - pressed < 2500, `stopped in ${Date.now() - pressed} ms`);
shops.slow = 0;
await page.reload();
await page.locator('.pc').first().waitFor();
await page.waitForTimeout(8500); // the engine looks for work six seconds after the start
assert.equal((await ask('/api/status')).status.running, false, 'still stopped after opening the app again');
await ask('/api/update', {});
await a.settled();
assert.deepEqual((await ask('/api/status')).status.last.failed, []);

// The menu on a small screen: nothing squeezed, and the end of it within reach
const size0 = page.viewportSize()!;
await page.setViewportSize({ width: 360, height: 620 });
await page.getByRole('button', { name: 'المزيد' }).tap();
await page.locator('.menu').getByRole('button', { name: 'حذف كل البيانات' }).tap();
const squeezed = await page.evaluate(() => [...document.querySelectorAll('.menu > *, .menu button')].filter((e) => e.scrollHeight > e.clientHeight + 1).map((e) => e.className || e.tagName));
assert.deepEqual(squeezed, []);
await page.locator('.menu > p').scrollIntoViewIfNeeded();
assert.ok((await page.locator('.menu > p').boundingBox())!.y < 620);
await shot('menu-end');
await back();
await page.setViewportSize({ width: 390, height: 770 });
await page.getByRole('button', { name: 'المزيد' }).tap();
await page.waitForTimeout(400);
await shot('menu');
await back();
await page.setViewportSize(size0);

// The Excel report
const file = page.waitForEvent('download');
await page.getByRole('button', { name: 'إكسيل', exact: true }).tap();
const wb = XLSX.read(fs.readFileSync(await (await file).path()));
assert.deepEqual(wb.SheetNames, ['الملخص', 'المقارنة', 'تغيرات الأسعار']);
const sheet = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets['المقارنة'], { range: 'B4:AB300' });
const mine = sheet.find((r) => r['الباركود / Barcode'] === LOREAL.code)!;
assert.deepEqual([mine['سعري / My price'], mine['أقل سعر / Lowest'], mine['المتجر / Store']], [19.95, 8.5, 'سيفورا']);

// One shop's whole catalogue as Excel, from the stores screen: every product it sells, not only his items
{
  await page.getByRole('button', { name: 'المزيد' }).tap();
  await page.locator('.menu').getByRole('button', { name: /المتاجر والتحديث/ }).tap();
  const got = page.waitForEvent('download');
  await page.getByRole('button', { name: 'تحميل أصناف بدر العالمية Excel' }).tap();
  const book2 = XLSX.read(fs.readFileSync(await (await got).path()));
  assert.deepEqual(book2.SheetNames, ['بدر العالمية']);
  const list = XLSX.utils.sheet_to_json<Record<string, unknown>>(book2.Sheets['بدر العالمية'], { range: 'B5:J2000' }).filter((r) => r['المنتج / Product']);
  const all = shops.goods.bader!;
  assert.equal(list.length, all.length);
  const one = all[3];
  const row = list.find((r) => r['الباركود / Barcode'] === one.b![0])!;
  assert.deepEqual([row['المنتج / Product'], row['السعر / Price'], row['متوفر / In stock'], row['رابط المنتج / Product page']], [one.n, one.p, one.x ? 'لا' : 'نعم', `https://bader-intl.com/ar/p${one.i}`]);
  assert.equal(list.filter((r) => r['متوفر / In stock'] === 'لا').length, all.filter((x) => x.x).length);
  await back();
}

// --- 2.0.14: what the trial with twenty kinds of users asked for
const home = page.getByRole('searchbox', { name: 'بحث في القائمة' });
const total = async (q: string): Promise<number> => (await ask('/api/list', { query: { q }, size: 1 })).total;
assert.ok(await total('nivea mint') >= 4, 'an English word finds Arabic names');
assert.ok(await total('شامبوو نيفيا') >= 10, 'one letter too many');
assert.equal(await total('زززز'), 0);
await home.fill('زززز');
await page.getByRole('button', { name: 'اعرض كل القائمة' }).tap();

await page.waitForFunction(() => document.querySelector('.count')?.textContent?.startsWith('242 '));

// An approximate match he confirms counts, and survives a new reading of the names
const soft = (await ask('/api/list', { query: { status: 'review' }, size: 1 })).rows[0];
const softShop = Object.values(soft.record.stores as Record<string, any>).find((x) => x.matchMethod === 'name_fuzzy')!.store;
await page.locator('.tiles button', { hasText: 'تحتاج مراجعة' }).tap();
await page.waitForFunction(() => document.querySelector('.count')?.textContent?.startsWith('12 '));
await page.locator('.pc button').first().tap();
await page.getByRole('button', { name: 'المنتج صح' }).first().waitFor();
await shot('review');
const title = await page.locator('.product h2').innerText();
await page.getByRole('button', { name: 'المنتج صح' }).first().tap();
await page.getByRole('button', { name: 'التالي' }).tap();
await page.waitForFunction((t: string) => { const h = document.querySelector('.product h2')?.textContent; return h && h !== t; }, title);
await back();
await page.locator('.tiles button', { hasText: 'تحتاج مراجعة' }).tap();
const ok = await ask(`/api/product?id=${soft.product.id}`);
assert.equal(ok.record.stores[softShop].matchMethod, 'name_exact');

// A shop left out takes no part, and comes back
await ask('/api/shops', { off: ['sephora', 'nahdi'] });
const without = (await ask(`/api/product?id=${LOREAL.code}`)).record;
assert.deepEqual([without.stores.nahdi, without.lowestStore], [undefined, 'daralamirat']);
await ask('/api/shops', { off: [] });

// The price of the page he has open: Noon's and Amazon's own markup, a page of results, another currency
const shopPage = async (html: string, href: string): Promise<any> => page.evaluate(([html, href]: string[]) => new Function(`return (${(window as any).__rasadRead})`)()(new DOMParser().parseFromString(html, 'text/html'), href), [html, href]);
const ld = (o: unknown): string => `<script type="application/ld+json">${JSON.stringify(o)}</script>`;
const noonUrl = 'https://www.noon.com/saudi-ar/x/N704V/p/';
assert.deepEqual(await shopPage(ld([{ '@type': 'Product', name: 'شامبو', offers: { '@type': 'Offer', price: 599, priceCurrency: 'SAR', priceSpecification: { price: 749 } } }]), `${noonUrl}?o=1`), { price: 599, title: 'شامبو', url: noonUrl });
assert.match((await shopPage('<h1>x</h1>', 'https://www.noon.com/saudi-ar/search/?q=1')).why, /صفحة المنتج/);
assert.match((await shopPage(ld({ '@type': 'Product', name: 'x', offers: { price: 9, priceCurrency: 'AED' } }), noonUrl)).why, /AED/);
const amazonHtml = '<span id="productTitle"> لوريال شامبو </span><div id="corePriceDisplay_mobile_feature_div"><span class="a-price a-text-price"><span class="a-offscreen">ريال 30.00</span></span><span class="a-price"><span class="a-offscreen">١٬٠٢٢٫٥٠ ريال</span></span></div>';
assert.deepEqual(await shopPage(amazonHtml, 'https://www.amazon.sa/-/en/L/dp/B0ABCDEF12/ref=x?y=1'), { price: 1022.5, title: 'لوريال شامبو', url: 'https://www.amazon.sa/dp/B0ABCDEF12' });
assert.match((await shopPage(amazonHtml, 'https://www.amazon.sa/s?k=1')).why, /صفحة المنتج/);
// Kept with its page; a page of another site is not
const kept = await ask('/api/manual', { id: LOREAL.code, store: 'noon', price: 12, url: noonUrl, title: 'شامبو' });
assert.deepEqual([kept.record.stores.noon.url, kept.record.stores.noon.price], [noonUrl, 12]);
assert.match((await ask('/api/manual', { id: LOREAL.code, store: 'noon', price: 12, url: 'https://noon.com.evil.example/p/' })).record.stores.noon.url, /^https:\/\/www\.noon\.com\/saudi-ar\/search/);
await ask('/api/manual', { id: LOREAL.code, store: 'noon', price: null });

// Names and items he puts right himself
assert.equal((await ask('/api/rename', { id: TOWN[3].code, name: 'اسم جديد للصنف' })).product.name, 'اسم جديد للصنف');
const beforeRemoval = (await ask(`/api/product?id=${TOWN[100].code}`)).record;
assert.equal((await ask('/api/remove', { ids: [TOWN[5].code, TOWN[6].code] })).removed, 2);
assert.deepEqual(prices((await ask(`/api/product?id=${TOWN[100].code}`)).record), prices(beforeRemoval), 'the others keep their own prices');

// A mistyped barcode is questioned once
await page.getByRole('button', { name: 'المزيد' }).tap();
await page.locator('.menu').getByRole('button', { name: /إضافة أصناف/ }).tap();
await page.getByLabel('اكتب الباركود').fill('3610340673802');
await page.keyboard.press('Enter');
await page.getByRole('alert').waitFor();
await back();
const cut = await ask('/api/import', { text: 'الباركود\tالاسم\n6.28E+12\tتالف\n3610340673801\tشامبو لوريال', mode: 'merge' });
assert.deepEqual([cut.broken, cut.added], [1, 0]);
await a.settled();

// A report for a client: his name on it, a suggested price inside, and nothing of the cost when it is to be sent
const report1 = async (hide: boolean): Promise<XLSX.WorkBook> => {
  await page.getByRole('button', { name: 'أسعاري', exact: true }).tap();
  await page.getByRole('button', { name: 'تقرير إكسيل كامل' }).tap();
  await page.getByLabel('اسم العميل').fill('صيدلية النور');
  await page.getByLabel('اسمك أو اسم شركتك').fill('زياد');
  if ((await page.getByRole('switch', { name: /أخفِ التكلفة/ }).getAttribute('aria-checked')) !== String(hide)) await page.getByRole('switch', { name: /أخفِ التكلفة/ }).tap();
  await shot(hide ? 'report-hide' : 'report');
  const f = page.waitForEvent('download');
  await page.getByRole('button', { name: 'اعمل التقرير' }).tap();
  const p = await (await f).path();
  fs.copyFileSync(p, `${process.env.SHOTS || '/tmp/shots'}/${hide ? 'report-hide' : 'report'}.xlsx`);
  await page.locator('.form').waitFor({ state: 'detached' });
  await back();
  return XLSX.read(fs.readFileSync(p));
};
const open = await report1(false);
const cells = (w: XLSX.WorkBook): string => w.SheetNames.map((n) => XLSX.utils.sheet_to_csv(w.Sheets[n])).join('\n');
assert.match(cells(open), /العميل: صيدلية النور.*إعداد: زياد/);
const line = XLSX.utils.sheet_to_json<Record<string, unknown>>(open.Sheets['المقارنة'], { range: 'B4:AD300' }).find((r) => r['الباركود / Barcode'] === LOREAL.code)!;
assert.equal(line['السعر المقترح / Suggested'], '', 'too far from the market to suggest anything');
const near = XLSX.utils.sheet_to_json<Record<string, any>>(open.Sheets['المقارنة'], { range: 'B4:AD300' }).find((r) => Number(r['السعر المقترح / Suggested']) > 0)!;
assert.ok(Math.abs(near['السعر المقترح / Suggested'] - Math.max(near['أقل سعر / Lowest'] * 0.99, near['التكلفة / Cost'] * 1.1)) < 0.0051);
const hidden = cells(await report1(true));
assert.equal(/التكلفة|تكلفت|المورد|مورد أ|السعر المقترح/.exec(hidden)?.[0], undefined, hidden.slice(0, 1500));

// A list for another client, and back: nothing of one is seen in the other
const mineNow = await ask('/api/home');
await page.getByRole('button', { name: 'المزيد' }).tap();
await page.locator('.menu').getByRole('button', { name: /القوائم والعملاء/ }).tap();
await page.getByLabel('اسم العميل').fill('عميل تاني');
await page.getByRole('button', { name: 'أضف', exact: true }).tap();
await page.locator('.lists li').nth(1).waitFor();
await page.waitForFunction(() => document.querySelector('.lists li:nth-child(2)[data-on]'));
await shot('lists');
assert.deepEqual([(await ask('/api/status')).status.total, (await ask('/api/own')).count, (await ask('/api/watch')).items.length], [0, 0, 0]);
await ask('/api/lookup', { barcode: TOWN[10].code });
await page.reload();
await page.locator('.pc').first().waitFor();
assert.equal((await ask('/api/status')).status.total, 1);
const copy = await page.evaluate(async () => { const r = await (window as any).__rasadAsk('GET', '/api/backup'); (window as any).__copy = r.blob; return r.blob.size; });
assert.ok(copy > 1000);
await ask('/api/projects', { id: '1' });
await a.settled();
const again1 = await ask('/api/home');
assert.deepEqual([again1.status.total, again1.kpis.found, again1.kpis.review], [mineNow.status.total, mineNow.kpis.found, mineNow.kpis.review]);
assert.equal((await ask(`/api/product?id=${soft.product.id}`)).record.stores[softShop].matchMethod, 'name_exact');
assert.equal((await ask('/api/watch')).items.length, 1);
const back2 = await page.evaluate(async () => (await (window as any).__rasadAsk('POST', '/api/backup', (window as any).__copy)).body);
assert.equal(back2.lists, 2);
assert.equal((await ask('/api/projects')).list.length, 4);
await page.evaluate(async () => (await (window as any).__rasadAsk('POST', '/api/backup', new Blob(['nonsense']))).status).then((s: number) => assert.equal(s, 400));
const restored = (await ask('/api/projects')).list[2];
await ask('/api/projects', { id: restored.id });
await a.settled();
assert.deepEqual([(await ask('/api/home')).kpis.found, (await ask('/api/own')).count > 200], [mineNow.kpis.found, true]);
await ask('/api/projects', { id: '1' });
await a.settled();

// No network at all: said plainly, and the last real update stays the last one
const lastReal = (await ask('/api/status')).status.last.t;
for (const k of Object.keys(shops.goods)) shops.down.add(k as any);
await ask('/api/update', {});
await a.settled(120);
await page.waitForFunction(() => /تعذر الوصول للمتاجر/.test(document.querySelector('.phone-toast')?.textContent ?? ''));
assert.equal((await ask('/api/status')).status.last.t, lastReal);
shops.down.clear();
await page.reload();
await page.locator('.pc').first().waitFor();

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
// Without a list only the shops that cannot be asked for a barcode are read
assert.deepEqual(Object.keys(mobile.shops.asked).sort(), ['lemon', 'nahdi', 'niceone', 'united']);
// His case: three shops, a short list, 5G. A handful of requests, and the second time fewer
await mobile.ask('/api/shops', { off: ['nahdi', 'united', 'lemon', 'niceone', 'boots'] });
await mobile.ask('/api/import', { text: fs.readFileSync(CSV, 'utf8').split('\n').slice(1).map((l) => l.split(',').slice(0, 2).join(' ')).join('\n'), mode: 'merge' });
await mobile.ask('/api/update', {});
await mobile.settled();
const once = { ...mobile.shops.asked };
assert.ok(once.daralamirat <= 10 && once.whites <= 18 && once.careoutlet <= 241, JSON.stringify(once));
await mobile.ask('/api/update', {});
await mobile.settled();
const twice = { ...mobile.shops.asked };
assert.ok(twice.daralamirat - once.daralamirat <= 4 && twice.whites - once.whites <= 2 && twice.careoutlet - once.careoutlet <= 13, JSON.stringify([once, twice]));
assert.equal((await mobile.ask('/api/home')).kpis.waiting, 0);
// Prices two days old are not shown, until they are asked for again
await mobile.page.evaluate(() => new Promise<void>((ok) => { const q = indexedDB.open('rasad-cat'); q.onsuccess = () => { const s = q.result.transaction('kv', 'readwrite').objectStore('kv'); const g = s.get('price:whites'); g.onsuccess = () => { s.put({ ...g.result, priced: new Date(Date.now() - 49 * 3600_000).toISOString() }, 'price:whites').onsuccess = () => ok(); }; }; }));
await mobile.page.reload();
await mobile.page.locator('.warn').waitFor();
assert.match(await mobile.page.locator('.warn').innerText(), /وايتس/);
await mobile.shot('expired');
const old = (await mobile.ask(`/api/product?id=${LOREAL.code}`)).record.stores;
assert.ok(!old.whites && old.daralamirat.price === 13.57);
await mobile.page.locator('.warn button').tap();
await mobile.settled();
await mobile.page.locator('.warn').waitFor({ state: 'detached' });
assert.equal((await mobile.ask(`/api/product?id=${LOREAL.code}`)).record.stores.whites.price, 24.27);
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
assert.equal(Object.keys(night.shops.asked).length, 4);
const nightly = await night.page.evaluate(() => new Promise<any>((ok) => { const q = indexedDB.open('rasad-cat'); q.onsuccess = () => { const g = q.result.transaction('kv').objectStore('kv').get('sync'); g.onsuccess = () => ok(g.result); }; }));
assert.ok(nightly.last.prices > 500 && nightly.open === null, JSON.stringify(nightly));
assert.equal(await night.page.evaluate(() => document.querySelectorAll('.nav').length), 0, 'no screen is drawn');
assert.deepEqual(night.errors, []);
await night.close();
assert.deepEqual(a.errors, []);
console.log('phone UI OK');
process.exit(0);
