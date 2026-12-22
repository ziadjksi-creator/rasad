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
import { mockStore } from './mock-stores';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright');

const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.woff': 'font/woff' };
const srv = createServer((q, r) => {
  const f = path.join('dist-mobile', q.url === '/' ? 'index.html' : decodeURIComponent(q.url!.split('?')[0]));
  if (!fs.existsSync(f)) return void r.writeHead(404).end();
  r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }).end(fs.readFileSync(f));
}).listen(4599);
const GATE = process.argv.includes('gate');
const shots = process.env.SHOTS || '/tmp/shots';
fs.mkdirSync(shots, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME });
const ctx = await browser.newContext({ viewport: { width: 390, height: 800 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, acceptDownloads: true });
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
  assert.deepEqual([s.daralamirat.price, s.niceone.price, s.nahdi.price, s.careoutlet.price], [13.57, 15, 18.95, 13.8]);
  await page.waitForTimeout(2500);
  await page.reload();
  await until((d) => d.catalog.length === 1 && d.prices['3610340673801'], 40);
  await page.waitForTimeout(1500);
  assert.ok((await page.evaluate(() => document.body.innerText)).length > 200, 'the screen is empty');
  await shot('gate'); await noSideScroll('home');
  assert.deepEqual(errors, []);
  console.log('gate OK');
  await browser.close(); srv.close(); process.exit(0);
}
await page.getByText('اكتمال الفحص التلقائي').waitFor();
assert.deepEqual(await kpi(), [0, 0]);
await shot('8-empty');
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
await page.getByText('تم العثور على الباركود في 4 من 4 متاجر').waitFor();
await page.waitForTimeout(600); await shot('3-detail');
// Android back closes the drawer
assert.equal(await back(), true);
await page.getByLabel('إغلاق النافذة').waitFor({ state: 'detached' });

for (const [name, file] of [['تحليلات السوق', '4-analytics'], ['استيراد وتصدير', '5-import'], ['محركات السحب', '6-engines']]) {
  await page.getByLabel('فتح القائمة').click();
  await page.waitForTimeout(350);
  if (file === '4-analytics') await shot('0-menu');
  await page.locator('aside nav').getByText(name).click();
  await page.waitForTimeout(700); await shot(file); await noSideScroll(name);
}
await page.getByRole('button', { name: 'اختبار الاتصال المباشر' }).click();
await page.getByText('متصل (HTTP 200)').nth(3).waitFor({ timeout: 15000 });

assert.equal(await back(), true);
const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /تحميل Excel/ }).click()]);
await dl.saveAs(`${shots}/${dl.suggestedFilename()}`);
assert.equal(await back(), false, 'nothing left to go back from');
await page.getByLabel('فتح القائمة').click(); await page.waitForTimeout(300);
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
await page.getByLabel('فتح القائمة').click(); await page.locator('aside nav').getByText('استيراد وتصدير').click();
await page.getByRole('button', { name: 'استعادة القائمة الأصلية' }).click();
await page.getByText('تمت استعادة قائمة المنتجات الأساسية (3 منتج)').waitFor();
assert.equal(await back(), true);
await page.getByRole('button', { name: 'حذف البيانات الأخيرة' }).click();
await page.getByRole('button', { name: 'حذف الكل' }).click();
await page.getByText('جاهز لرفع ملف جديد').waitFor(); 
await page.waitForTimeout(2500); await page.reload(); await page.getByText('اكتمال الفحص التلقائي').waitFor();
assert.deepEqual(await kpi(), [0, 0], 'cleared data stays cleared');
assert.deepEqual(errors, []);
console.log('phone UI OK');
await browser.close(); srv.close(); process.exit(0);
