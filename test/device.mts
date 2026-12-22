/** Installs the APK on the running emulator and checks the engine, live stores and self-update. */
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const sh = (c: string) => execSync(c, { encoding: 'utf8', maxBuffer: 1e8 });
const sleep = (s: number) => new Promise((r) => setTimeout(r, s * 1000));
fs.mkdirSync('results', { recursive: true });
const log: string[] = [];
const say = (m: string) => { console.log(m); log.push(m); fs.writeFileSync('results/report.txt', log.join('\n')); };
const shot = (n: string) => sh(`adb exec-out screencap -p > results/${n}.png`);
const PKG = 'com.ziad.rasad';

async function attach() {
  for (let i = 0; i < 40; i++) {
    try {
      const pid = sh(`adb shell pidof ${PKG}`).trim();
      sh(`adb forward tcp:9333 localabstract:webview_devtools_remote_${pid}`);
      const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
      const page = b.contexts()[0].pages()[0];
      await page.waitForSelector('text=اكتمال الفحص التلقائي', { timeout: 20000 });
      return { b, page };
    } catch { await sleep(3); }
  }
  throw new Error('app did not start');
}
const version = (page: any) => page.evaluate(() => (document.body.textContent!.match(/إصدار التطبيق\s*(1\.0\.\d+)/) || [])[1]);
const launch = () => sh(`adb shell monkey -p ${PKG} -c android.intent.category.LAUNCHER 1`);

try {
  sh('adb install -r rasad.apk'); launch();
  let { b, page } = await attach();
  say(`first launch: version ${await version(page)}`);
  await sleep(4); shot('1-launch');
  const stores = await page.evaluate(() => fetch('/api/stores/test', { method: 'POST' }).then((r) => r.json()));
  for (const r of stores.results) say(`store ${r.store}: ok=${r.ok} price=${r.samplePrice} ${r.latencyMs}ms ${r.sampleTitle || r.message}`);
  const job = await page.evaluate(() => fetch('/api/scrape/status').then((r) => r.json()));
  say(`job: ${JSON.stringify(job.job)}`);
  // look one real product up through the app itself, as a user would
  await page.getByLabel('باركود صنف واحد').fill('3610340673801');
  await page.getByRole('button', { name: 'بحث', exact: true }).click();
  await page.getByLabel('إغلاق النافذة').waitFor({ timeout: 60000 }); await sleep(3); shot('1b-lookup');
  await page.evaluate(() => fetch('/api/scrape/stop', { method: 'POST' }));
  await sleep(3);
  await b.close().catch(() => {});

  const manifest = await fetch(process.env.VITE_OTA_MANIFEST! + '?t=' + Date.now()).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  say(`published update: ${manifest ? '1.0.' + manifest.build : 'none yet'}`);
  await sleep(25);
  sh(`adb shell am force-stop ${PKG}`); launch();
  ({ b, page } = await attach());
  await sleep(35);
  await b.close().catch(() => {});
  ({ b, page } = await attach());
  const v = await version(page);
  say(`after relaunch: version ${v}`);
  shot('2-after-update');
  if (manifest && v !== `1.0.${manifest.build}`) throw new Error('self-update did not apply');
  await b.close().catch(() => {});
  sh(`adb shell am force-stop ${PKG}`); launch();
  ({ b, page } = await attach());
  const again = await version(page);
  say(`third launch: version ${again}`);
  if (again !== v) throw new Error('update was rolled back');
  say(`data kept after update: ${await page.locator('article').count()} item`);
  await page.locator('article').first().scrollIntoViewIfNeeded(); await sleep(3); shot('3-cards');
  await page.locator('article').first().click(); await sleep(2); shot('4-detail');
  sh('adb shell input keyevent 4'); await sleep(1);
  say(`back closes detail: ${(await page.getByLabel('إغلاق النافذة').count()) === 0}`);
  await page.getByRole('button', { name: /تحميل Excel/ }).click(); await sleep(8); shot('5-share');
  say(`share sheet: ${/ChooserActivity|ResolverActivity/i.test(sh('adb shell dumpsys activity activities'))}`);
  say('DEVICE OK');
} catch (e) {
  say('FAILED: ' + (e as Error).stack);
  try { shot('failure'); } catch {}
  process.exitCode = 1;
} finally {
  fs.writeFileSync('results/logcat.txt', sh('adb logcat -d').split('\n').filter((l) => /Capacitor|chromium|rasad|AndroidRuntime/i.test(l)).slice(-400).join('\n'));
  process.exit(process.exitCode ?? 0);
}
