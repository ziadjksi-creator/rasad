/**
 * Drives the real phone bundle in a phone-sized Chromium against the mock stores.
 * `gate` (used before every automatic update) checks only what must always hold, so a reworded button in
 * AI Studio never blocks an update; the full run also walks through today's screens.
 */
import { createServer } from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import * as XLSX from 'xlsx';
import { mock, mockStore } from './mock-stores';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright');

const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.woff': 'font/woff', '.wasm': 'application/wasm' };
const srv = createServer((q, r) => {
  const f = path.join('dist-mobile', q.url === '/' ? 'index.html' : decodeURIComponent(q.url!.split('?')[0]));
  if (!fs.existsSync(f)) return void r.writeHead(404).end();
  r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }).end(fs.readFileSync(f));
}).listen(4599);
const GATE = process.argv.includes('gate');
const shots = process.env.SHOTS || '/tmp/shots';
fs.mkdirSync(shots, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-video-capture=' + path.resolve('test/barcode.mjpeg')],
});
const ctx = await browser.newContext({ viewport: { width: 390, height: 800 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, acceptDownloads: true, permissions: ['camera'] });
const page = await ctx.newPage();
const errors: string[] = [];
page.on('pageerror', (e: Error) => errors.push(e.message));
page.on('console', (m: any) => m.type() === 'error' && !/Failed to load resource|ERR_/.test(m.text()) && errors.push(m.text()));
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
await ctx.route((u: URL) => u.port !== '4599', (route: any) => {
  const rq = route.request();
  if (rq.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
  const m = mockStore(rq.url(), rq.postData() || undefined);
  return m ? route.fulfill({ status: m.status, contentType: m.type, body: m.body, headers: cors }) : route.abort();
});
const shot = (n: string) => page.screenshot({ path: `${shots}/${n}.png` });
const back = () => page.evaluate(() => (window as any).__rasadBack());
const noSideScroll = async (where: string) =>
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `sideways scroll: ${where}`);
const kpi = () => page.evaluate(() => fetch('/api/catalog').then((r) => r.json()).then((d: any) => [d.catalog.length, Object.keys(d.prices).length]));

async function until(ok: (d: any) => boolean, seconds: number) {
  for (let i = 0; i < seconds * 2; i++) {
    if (ok(await page.evaluate(() => fetch('/api/catalog').then((r) => r.json())))) return;
    await page.waitForTimeout(500);
  }
  throw new Error('timed out');
}

await page.goto('http://localhost:4599/');
if (GATE) {
  await until((d) => Array.isArray(d.catalog), 40);
  await page.evaluate(() => fetch('/api/catalog/import', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode: 'replace', clearOldPrices: true, autoStart: true, items: [{ id: '3610340673801', name: 'شامبو لوريال باريس جليكو جلوس 400 مل' }] }) }));
  await until((d) => !d.job.running && d.prices['3610340673801'], 60);
  const s = await page.evaluate(() => fetch('/api/catalog').then((r) => r.json()).then((d: any) => d.prices['3610340673801'].stores));
  assert.deepEqual([s.daralamirat.price, s.niceone.price, s.nahdi.price, s.careoutlet.price, s.dawaa.price, s.whites.price, s.united.price], [13.57, 15, 18.95, 13.8, null, 24.27, 21.16]);
  assert.equal(s.dawaa.matchMethod, 'not_found');
  assert.match(s.dawaa.url, /^https:\/\/www\.al-dawaa\.com\/ar\/search\?q=/);
  await page.waitForTimeout(2500);
  await page.reload();
  await until((d) => d.catalog.length === 1 && d.prices['3610340673801'], 40);
  await page.waitForTimeout(1500);
  assert.ok((await page.evaluate(() => document.body.innerText)).length > 200, 'the screen is empty');
  const labels = await page.evaluate(() => [...document.querySelectorAll('header.sticky *')].map((e) => getComputedStyle(e, '::after').content).filter((c) => c.includes('إصدار')));
  assert.equal(labels.length, 1, 'version once under the title');
  assert.match(labels[0], /إصدار 2\.0\.\d+/);
  await shot('gate'); await noSideScroll('home');
  assert.deepEqual(errors, []);
  console.log('gate OK');
  await browser.close(); srv.close(); process.exit(0);
}
await page.getByText('اكتمال الفحص التلقائي').waitFor({ state: 'attached' });
assert.deepEqual(await kpi(), [0, 0]);
await page.getByText('ابدأ بإضافة أصنافك').waitFor(); await page.waitForTimeout(400);
await shot('8-empty'); await noSideScroll('start');
assert.equal(await page.evaluate(() => innerWidth), 390, 'the start screen fits the phone');
// typing by hand on the empty screen, with real taps and the keyboard taking half the screen
await page.getByRole('button', { name: 'الصق باركودات' }).tap();
await page.locator('.ph-start').waitFor({ state: 'detached' });
await page.setViewportSize({ width: 390, height: 450 });
for (const box of ['main textarea', 'main input[aria-label="باركود صنف واحد"]']) {
  await page.locator(box).tap({ timeout: 5000 });
  await page.keyboard.type('3610340673801');
  assert.equal(await page.locator(box).inputValue(), '3610340673801', box);
  assert.equal(await page.locator('.ph-nav').isVisible(), false, 'the bar leaves room for the keyboard');
  await shot(box.includes('textarea') ? '8b-paste' : '8c-one');
  await page.locator(box).fill('');
}
await page.setViewportSize({ width: 390, height: 800 });
await page.evaluate(() => (document.activeElement as HTMLElement).blur());
assert.equal(await back(), true);
await page.getByLabel('اكتب الباركود').tap();
await page.keyboard.type('3610340673801'); await shot('8d-type');
await page.locator('.ph-type button').tap();
await page.locator('.ph-stores b:not([data-old])').nth(5).waitFor({ timeout: 20000 });
// Al-Dawaa: never asked by the app, its price is typed by hand
await page.getByRole('button', { name: 'اكتب السعر' }).tap(); await shot('8e-hand');
await page.getByLabel('سعر الدواء', { exact: true }).fill('٢٥٫٨٩');
await page.locator('.ph-hand button').tap();
await page.locator('.ph-stores b', { hasText: '25.89' }).waitFor();
await page.waitForTimeout(500); await shot('8f-hand-saved');
const again = await page.evaluate(() => fetch('/api/scrape/one', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ productId: '3610340673801' }) }).then((r) => r.json()).then((d: any) => d.record.stores));
assert.deepEqual([again.dawaa.price, again.dawaa.engine, again.whites.price], [25.89, 'manual', 24.27]);
await page.getByLabel('تعديل سعر الدواء').tap(); await page.getByLabel('سعر الدواء', { exact: true }).fill(''); await page.locator('.ph-hand button').tap();
await page.getByRole('button', { name: 'اكتب السعر' }).waitFor();
assert.equal(mock.dawaaAsked, 0, 'Al-Dawaa is left alone');
await page.waitForTimeout(1200); await back();
await page.evaluate(() => fetch('/api/catalog/import', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: 'replace', clearOldPrices: true, autoStart: false, items: [] }) }).then(() => 1));
console.log('typing OK');
// a 120-item list: the real product first, the rest invented
const rows = [['My ID', 'My product name'], ['3610340673801', 'شامبو لوريال باريس جليكو جلوس 400 مل'],
  ...Array.from({ length: 119 }, (_, i) => [String(9000000000100 + i), `بلسم تجريبي رقم ${i} 200 مل`])];
const book = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), 'list');
fs.writeFileSync(`${shots}/list.xlsx`, XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }));
await page.locator('input[type=file]').setInputFiles(`${shots}/list.xlsx`);
await page.locator('main tbody tr td:nth-child(3)').first().waitFor();
await shot('1-home'); await noSideScroll('home');
await page.locator('main tbody tr td:nth-child(3)').first().scrollIntoViewIfNeeded(); await page.waitForTimeout(400); await shot('2-cards');
await until((d) => !d.job.running && Object.keys(d.prices).length === 120, 150);
console.log('auto scan finished all 120');

await page.evaluate(() => scrollTo(0, 0));
await page.getByLabel('باركود صنف واحد').fill('٣٦١٠٣٤٠٦٧٣٨٠١');
await page.getByRole('button', { name: 'بحث', exact: true }).click();
await page.getByText('تم العثور على الباركود في 6 من 7 متاجر').waitFor();
await page.waitForTimeout(600); await shot('3-detail');
// follow bar -> sheet: watch it with a target price
await page.getByRole('button', { name: 'المتابعة وسجل السعر' }).click();
await page.getByRole('button', { name: 'تابِع', exact: true }).click();
await page.getByRole('button', { name: 'متابَع', exact: true }).waitFor();
await page.locator('.ph-field input').fill('١٣٫٦');
await page.locator('.ph-field button').click();
await page.getByText('وصل للمستهدف: 13.57').waitFor();
await shot('9-sheet');
assert.equal(await back(), true);
await page.locator('.ph-sheet').waitFor({ state: 'detached' });
// Android back closes the drawer
assert.equal(await back(), true);
await page.getByLabel('إغلاق النافذة').waitFor({ state: 'detached' });

// the price drops in one store: event, history, badge
mock.daralamirat = 9.9;
await page.evaluate(() => fetch('/api/scrape/one', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ productId: '3610340673801', stores: ['daralamirat'] }) }));
await page.waitForTimeout(400);
await page.locator('.ph-nav button[data-dot]').waitFor({ timeout: 8000 });
await page.locator('.ph-nav').getByText('المتابعة').click();
await page.getByText('3.67 منذ المتابعة').waitFor(); await page.waitForTimeout(300); await shot('10-watch'); await noSideScroll('watch');
await page.getByRole('button', { name: /تغيّرات الأسعار \(1\)/ }).click();
await page.getByText('27%').waitFor(); await shot('11-changes');
await page.locator('.ph-list button').first().click(); await page.locator('.ph-chart path').first().waitFor(); await page.waitForTimeout(400); await shot('12-history');
await back(); await back();
await page.locator('.ph-screen').waitFor({ state: 'detached' });

// camera: one code, then the multi mode
await page.getByLabel('مسح باركود', { exact: true }).click();
await page.locator('.ph-sheet').getByRole('heading', { name: /جليكو جلوس 400/ }).waitFor({ timeout: 20000 });
await page.locator('.ph-stores b:not([data-old])').nth(5).waitFor();
await page.waitForTimeout(1200); await shot('15-scan-result');
assert.equal(await page.getByLabel('إغلاق النافذة').count(), 0, 'the page details window stays out of the way');
await back();
await page.locator('.ph-sheet').waitFor({ state: 'detached' });
await page.getByLabel('مسح باركود', { exact: true }).click();
await page.getByRole('button', { name: 'عدة أصناف' }).click();
await page.waitForTimeout(200);
if (await page.getByText('افحص 1 باركود').waitFor({ timeout: 15000 }).then(() => true)) await shot('13-scan');
assert.equal(await page.locator('.ph-scan li span').textContent(), '3610340673801');
await back();
console.log('phone features OK');

// own prices against the market, a wrong match, and the report
const one = (sheet: unknown[][], file: string) => { const b = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(b, XLSX.utils.aoa_to_sheet(sheet), 's'); fs.writeFileSync(`${shots}/${file}`, XLSX.write(b, { type: 'buffer', bookType: 'xlsx' })); return `${shots}/${file}`; };
await page.getByRole('button', { name: 'المزيد' }).click(); await page.waitForTimeout(350);
await shot('0-menu'); await page.getByRole('button', { name: 'أسعاري والسوق' }).click();
await page.getByText('ارفع ملف أسعارك').waitFor(); await page.waitForTimeout(400); await shot('16-own-empty');
await page.locator('.ph-screen input[type=file]').setInputFiles(one([['الرمز الخطي', 'سعر البيع الحالي', 'اخر تكلفة', 'اخر مورد'], ['3610340673801', 14.99, 12.26, 'شركة أ'], ['9000000000100', 20, 10, 'شركة ب']], 'own.xlsx'));
await page.locator('.ph-tiles').waitFor(); await page.waitForTimeout(500); await shot('17-own'); await noSideScroll('own');
await page.getByRole('switch').click(); await page.locator('[role=switch][aria-checked=true]').waitFor(); await page.getByRole('switch').click(); await page.locator('[role=switch][aria-checked=false]').waitFor();
const [rep] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'تقرير إكسيل' }).click()]);
await rep.saveAs(`${shots}/report.xlsx`);
assert.deepEqual(XLSX.read(fs.readFileSync(`${shots}/report.xlsx`)).SheetNames, ['الملخص', 'المقارنة', 'تغيرات الأسعار']);
await page.locator('.ph-list button').first().click();
await page.locator('.ph-own').getByText('سعري').waitFor(); await page.waitForTimeout(400); await shot('18-own-sheet');
const stores = () => page.evaluate(() => fetch('/api/catalog').then((r) => r.json()).then((d: any) => d.prices['3610340673801'].stores));
const scan1 = () => page.evaluate(() => fetch('/api/scrape/one', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ productId: '3610340673801' }) }).then(() => 1));
await page.getByLabel('المطابقة غلط: أوت لت العناية').click(); await page.waitForTimeout(200); await shot('19-wrong');
await page.getByRole('button', { name: 'المنتج غلط، احذفه' }).click();
await page.getByRole('button', { name: 'تراجع' }).waitFor();
assert.equal((await stores()).careoutlet.found, false);
await scan1();
assert.equal((await stores()).careoutlet.found, false, 'stays away after a new scan');
assert.equal((await stores()).nahdi.found, true);
await page.reload(); await until((d) => d.catalog.length > 0, 40); await scan1();
assert.equal((await stores()).careoutlet.found, false, 'and after a restart');
await page.waitForTimeout(1500); await shot('20-home-own');
await page.locator('main tbody tr', { has: page.locator('td[data-own="سعري 14.99"]') }).getByText('13.80').waitFor({ state: 'detached', timeout: 6000 });
await page.locator('main tbody td[data-own="سعري 14.99"]').scrollIntoViewIfNeeded(); await page.waitForTimeout(300); await shot('21-own-in-list'); await noSideScroll('own in list');
await page.locator('main tbody td[data-own="سعري 14.99"]').click(); await page.locator('aside h2[data-own="سعري 14.99"]').waitFor(); await page.waitForTimeout(500); await shot('22-own-detail'); await back();
await page.getByLabel('مسح باركود', { exact: true }).click(); await page.locator('.ph-own b').getByText('14.99').waitFor({ timeout: 20000 }); await page.locator('.ph-own strong').first().waitFor(); await page.waitForTimeout(1200); await shot('23-own-scan'); await back(); await page.locator('.ph-sheet').waitFor({ state: 'detached' });
await page.getByRole('button', { name: 'قارن أسعاري بالسوق' }).click();
await page.locator('.ph-list button').first().click();
await page.getByRole('button', { name: 'تراجع' }).click();
await page.getByLabel('المطابقة غلط: أوت لت العناية').waitFor();
assert.equal((await stores()).careoutlet.price, 13.8);
await back(); await back(); await page.locator('.ph-screen').waitFor({ state: 'detached' });
console.log('own prices OK');

await page.getByRole('button', { name: 'الفلاتر والترتيب' }).click(); await page.waitForTimeout(200);
await page.locator('main select[aria-label="ترتيب النتائج"]').selectOption({ index: 1 });
await page.getByText('الفلاتر والترتيب (1)').waitFor(); await shot('14-filters');

for (const [name, file] of [['تحليلات السوق', '4-analytics'], ['استيراد وتصدير', '5-import'], ['محركات السحب', '6-engines']]) {
  await page.getByRole('button', { name: 'المزيد' }).click();
  await page.waitForTimeout(350);
  await page.locator('aside nav').getByText(name).click();
  await page.waitForTimeout(700); await shot(file); await noSideScroll(name);
}
await page.getByRole('button', { name: 'اختبار الاتصال المباشر' }).click();
await page.getByText('متصل (HTTP 200)').nth(5).waitFor({ timeout: 15000 });

assert.equal(await back(), true);
const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /تحميل Excel/ }).click()]);
await dl.saveAs(`${shots}/${dl.suggestedFilename()}`);
assert.equal(await back(), false, 'nothing left to go back from');
await page.getByRole('button', { name: 'المزيد' }).click(); await page.waitForTimeout(300);
await page.getByRole('button', { name: /عرض المنتجات/ }).click(); await back(); await page.waitForTimeout(400); await shot('7-table');

// upload an Excel (the exported template) and check it replaces the list and scans it
const [tpl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'تحميل النموذج' }).click()]);
await tpl.saveAs(`${shots}/tpl.xlsx`);
await page.locator('input[type=file]').setInputFiles(`${shots}/tpl.xlsx`);
await until((d) => d.catalog.length === 3 && Object.keys(d.prices).length === 3 && !d.job.running, 40);
await page.waitForTimeout(2500);
await page.reload();
await page.getByText('اكتمال الفحص التلقائي').waitFor();
assert.deepEqual(await kpi(), [3, 3], 'data survives restart');
await page.getByRole('button', { name: 'المزيد' }).click(); await page.locator('aside nav').getByText('استيراد وتصدير').click();
await page.getByRole('button', { name: 'استعادة القائمة الأصلية' }).click();
await page.getByText('تمت استعادة قائمة المنتجات الأساسية (3 منتج)').waitFor();
assert.equal(await back(), true);
await page.getByRole('button', { name: 'حذف البيانات الأخيرة' }).click();
await page.getByRole('button', { name: 'حذف الكل' }).click();
await page.getByText('جاهز لرفع ملف جديد').waitFor(); 
await page.waitForTimeout(2500); await page.reload(); await page.getByText('اكتمال الفحص التلقائي').waitFor({ state: 'attached' });
assert.deepEqual(await kpi(), [0, 0], 'cleared data stays cleared');
assert.deepEqual(errors, []);
console.log('phone UI OK');
await browser.close(); srv.close(); process.exit(0);
