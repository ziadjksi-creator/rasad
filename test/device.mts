/** Installs the APK on the running emulator and checks the engine, live stores and self-update. */
import { execSync } from 'node:child_process';
import fs from 'node:fs';
const sh = (c: string) => execSync(c, { encoding: 'utf8', maxBuffer: 1e8 });
const sleep = (s: number) => new Promise((r) => setTimeout(r, s * 1000));
fs.mkdirSync('results', { recursive: true });
const log: string[] = [];
const say = (m: string) => { console.log(m); log.push(m); fs.writeFileSync('results/report.txt', log.join('\n')); };
const shot = (n: string) => sh(`adb exec-out screencap -p > results/${n}.png`);
const PKG = 'com.ziad.rasad.v2';

/** Evaluate JS inside the app's WebView (raw DevTools protocol; Playwright cannot attach to WebView). */
async function ev<T = any>(expression: string, timeout = 90): Promise<T> {
  const pid = sh(`adb shell pidof ${PKG}`).trim();
  sh(`adb forward tcp:9333 localabstract:webview_devtools_remote_${pid}`);
  const targets = (await fetch('http://127.0.0.1:9333/json').then((r) => r.json())) as any[];
  const ws = new WebSocket(targets.find((t) => t.type === 'page' && /localhost/.test(t.url)).webSocketDebuggerUrl);
  try {
    return await new Promise<T>((resolve, reject) => {
      setTimeout(() => reject(new Error('timeout: ' + expression.slice(0, 80))), timeout * 1000).unref();
      ws.onerror = () => reject(new Error('devtools socket error'));
      ws.onclose = () => reject(new Error('page went away'));
      ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true, userGesture: true } }));
      ws.onmessage = (m) => {
        const d = JSON.parse(String(m.data));
        if (d.id !== 1) return;
        if (d.result?.exceptionDetails) reject(new Error(d.result.exceptionDetails.exception?.description || 'js error'));
        else resolve(d.result.result.value);
      };
    });
  } finally { ws.close(); }
}
async function until(expr: string, seconds: number, what: string) {
  let last = '';
  for (let i = 0; i < seconds; i += 2) {
    try { if (await ev(expr, 20)) return; } catch (e) { last = String(e); }
    await sleep(2);
  }
  throw new Error(`${what} never happened ${last}`);
}
const ask = (p: string, body?: unknown, timeout = 90) => ev(`window.__rasadAsk(${body === undefined ? "'GET'" : "'POST'"},${JSON.stringify(p)},${JSON.stringify(body ?? null)}).then(r=>{if(r.status!==200)throw new Error(JSON.stringify(r.body));return r.body})`, timeout);
const launch = async () => {
  // Another app falling over at that moment can swallow the start
  for (let i = 0; i < 4; i++) {
    try { sh(`adb shell monkey -p ${PKG} -c android.intent.category.LAUNCHER 1`); } catch { /* tried again below */ }
    await sleep(6);
    try { if (sh(`adb shell pidof ${PKG}`).trim()) break; } catch { /* not up yet */ }
  }
  await until(`!!document.querySelector('.nav')&&/إصدار/.test(document.body.innerText)`, 120, 'app start');
};
const version = () => ev<string>(`(document.body.textContent.match(/إصدار\\s*(2\\.0\\.\\d+)/)||[])[1]`);
const status = async () => (await ask('/api/status')).status;
const settled = async (seconds: number, what: string) => {
  let calm = 0;
  let last: any;
  for (let i = 0; i < seconds; i += 2) {
    try { last = await status(); calm = last.running ? 0 : calm + 1; if (calm > 2 && last.done) return last; } catch { calm = 0; }
    await sleep(2);
  }
  throw new Error(`${what} did not end: ${JSON.stringify(last)}`);
};
const memory = () => sh(`adb shell dumpsys meminfo ${PKG} | grep -E 'TOTAL PSS'`).replace(/\s+/g, ' ') + ' | page: ' + sh(`adb shell dumpsys meminfo | grep -i sandboxed | head -2`).replace(/\s+/g, ' ');
const jobLog = () => sh('adb logcat -d -s PriceJob:V').split('\n').filter((l) => l.includes('PriceJob')).map((l) => l.replace(/^.*PriceJob\s*:\s*/, ''));

try {
  // Next to the original app, not over it
  sh('curl -sLo /tmp/original.apk https://github.com/ziadjksi-creator/rasad/releases/latest/download/rasad.apk && adb install -r /tmp/original.apk');
  const manifest: any = await fetch(process.env.VITE_OTA_MANIFESTS + '?t=' + Date.now()).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const candidate = Number(process.env.VITE_BUILD) > (manifest?.build ?? 0);
  const newest = candidate ? `2.0.${Number(process.env.VITE_BUILD) - 24}` : manifest ? `2.0.${manifest.build - 24}` : 'none yet';
  say(`published update: ${newest}`);
  sh('adb install -r rasad-v2.apk');
  await launch(); shot('1-launch'); say(`first launch: ${await version()}`);
  if (manifest && !candidate) await until(`document.body.textContent.includes('${newest}')`, 120, 'self-update');
  await sleep(5); shot('2-after-update');
  say(`after self-update: ${await version()}`);

  // A short list and three shops, from nothing: 304 barcodes that Whites and Nice One sell
  await ask('/api/shops', { off: ['nahdi', 'united', 'lemon', 'niceone', 'boots', 'dawaa', 'sephora', 'amazon', 'noon'] });
  const few: any[] = [];
  for (let from = 1500; from < 90_000 && few.length < 304; from += 7500) {
    const d: any = await fetch('https://e49bsrdt7i-dsn.algolia.net/1/indexes/*/queries', { method: 'POST', headers: { 'X-Algolia-Application-Id': 'E49BSRDT7I', 'X-Algolia-API-Key': 'cd880ab2b70d0c7d0dc6c334a106ccde' },
      body: JSON.stringify({ requests: [{ indexName: 'prod_products_data_web_replica', params: `query=&hitsPerPage=300&attributesToRetrieve=barcodes,ar.name&attributesToHighlight=&numericFilters=${encodeURIComponent(JSON.stringify([`product_id>=${from}`, `product_id<${from + 1500}`]))}` }] }) }).then((r) => r.json());
    few.push(...(d.results?.[0]?.hits ?? []).filter((h: any) => /^\d{12,13}$/.test(h.barcodes?.[0]) && h.ar?.name).slice(0, Math.min(60, 304 - few.length)));
  }
  const smooth = `(async(s)=>{const f=[];let last=performance.now();const end=last+s*1000;await new Promise(d=>{const g=t=>{f.push(t-last);last=t;t<end?requestAnimationFrame(g):d()};requestAnimationFrame(g)});return {fps:Math.round(f.length/s),freezes:f.filter(x=>x>100).length,worst:Math.round(Math.max(...f))}})`;
  say(`short list: ${JSON.stringify(await ask('/api/import', { text: few.map((h) => `${h.barcodes[0]}\t${String(h.ar.name).replace(/\s+/g, ' ')}`).join('\n'), mode: 'replace' }))}`);
  await settled(300, 'short list');
  for (const mode of ['full', 'prices']) {
    await ask('/api/update', { mode });
    const flow = await ev(smooth + '(4)');
    const s = await settled(300, 'short update');
    say(`short list ${mode}: ${JSON.stringify(s.done)}, each shop ${JSON.stringify(s.took)}, screen meanwhile ${JSON.stringify(flow)}`);
  }
  say(`short list result: ${JSON.stringify((await ask('/api/home')).kpis)}`); shot('2a-short');
  await ask('/api/shops', { off: [] });
  await sleep(5);
  // Every shop, from end to end, for the first time. Right after boot the emulator is on mobile data: then it waits for a word
  await sleep(45);
  const kind = await ev('navigator.connection&&navigator.connection.type');
  const by = (await status()).running || (await status()).done;
  say(`network ${kind}, started by itself: ${Boolean(by)}`);
  if (!by) {
    if (kind !== 'cellular') throw new Error('nothing started');
    shot('2b-ask'); await ev(`document.querySelector('.first .main').click()`);
  }
  const net1 = sh('adb shell cat /proc/net/dev').replace(/ +/g, ' ');
  const read = await settled(420, 'first reading');
  say(`first reading: ${JSON.stringify(read.done)}`);
  say(`traffic before: ${net1.split('\n').filter((l) => /wlan|eth/.test(l)).map((l) => l.trim().split(' ').slice(0, 2).join(' '))} after: ${sh('adb shell cat /proc/net/dev').split('\n').filter((l) => /wlan|eth/.test(l)).map((l) => l.trim().split(/\s+/).slice(0, 2).join(' '))}`);
  // What the app itself downloaded; the phone's own services update themselves meanwhile
  const uid = sh(`adb shell dumpsys package ${PKG} | grep -m1 -oE '(userId|appId)=[0-9]+'`).split('=')[1].trim();
  sh('adb shell cmd netstats force-update || true');
  const mb: Record<string, number> = {};
  let of = '';
  for (const l of sh('adb shell dumpsys netstats detail').split('\n')) {
    const u = l.match(/uid=(-?\d+) set=\w+ tag=(0x\w+)/);
    if (u) of = u[2] === '0x0' ? u[1] : '';
    else if (/ident=/.test(l)) of = '';
    const rb = l.match(/\brb=(\d+)/);
    if (rb && of) mb[of] = (mb[of] ?? 0) + Number(rb[1]) / 1e6;
  }
  say(`downloaded by app ${uid}: ${(mb[uid] ?? 0).toFixed(1)} MB (counted ${Object.entries(mb).filter(([, v]) => v > 3).map(([k, v]) => `${k}: ${v.toFixed(0)}`).join(', ')})`);
  say('products kept: ' + Object.entries(read.shelves).map(([k, v]: any) => `${k} ${v.n}`).join(', '));
  say('memory: ' + memory());
  if (read.done.failed.length) say(`shops that did not answer: ${read.done.failed}`);

  // Single barcodes: how long until each price shows
  for (const code of ['3610340673801', '8700216684699', '6281006438828', '3610340670992']) {
    const t = await ev(`(async()=>{const q=(p,b)=>window.__rasadAsk(b?'POST':'GET',p,b).then(r=>r.body);const t0=Date.now();let done=false;const seen={};
      const p=q('/api/lookup',{barcode:'${code}'}).then(d=>{done=true;return d});
      while(!done){const s=await q('/api/live?id=${code}');for(const [k,v] of Object.entries(s.stores||{}))if(v&&v.found&&!(k in seen))seen[k]=Date.now()-t0;await new Promise(r=>setTimeout(r,30))}
      const d=await p;return {name:d.product.name,total:Date.now()-t0,seen,s:Object.values(d.record.stores).filter(x=>x.found).map(x=>x.store+' '+x.price+' '+x.matchMethod+' ('+x.title+')')}})()`);
    say(`barcode ${code}: ${JSON.stringify(t)}`);
  }
  await sleep(2); shot('3-home');

  // A long list: Nice One's own catalogue as a file of barcodes and names
  const hits: any[] = [];
  for (let from = 0; from < 90_000 && hits.length < 12_000; from += 3000) {
    const d: any = await fetch('https://e49bsrdt7i-dsn.algolia.net/1/indexes/*/queries', { method: 'POST', headers: { 'X-Algolia-Application-Id': 'E49BSRDT7I', 'X-Algolia-API-Key': 'cd880ab2b70d0c7d0dc6c334a106ccde' },
      body: JSON.stringify({ requests: [0, 1500].map((x) => ({ indexName: 'prod_products_data_web_replica', params: `query=&hitsPerPage=1000&attributesToRetrieve=barcodes,ar.name&attributesToHighlight=&numericFilters=${encodeURIComponent(JSON.stringify([`product_id>=${from + x}`, `product_id<${from + x + 1500}`]))}` })) }) }).then((r) => r.json());
    for (const r of d.results || []) hits.push(...r.hits);
  }
  const text = hits.filter((h) => h.barcodes?.[0] && h.ar?.name).map((h) => `${h.barcodes[0]}\t${String(h.ar.name).replace(/\s+/g, ' ')}`).join('\n');
  const t0 = Date.now();
  say(`long list: ${JSON.stringify(await ask('/api/import', { text, mode: 'replace' }))}`);
  const long = await settled(600, 'long list');
  say(`long list priced and matched in ${Math.round((Date.now() - t0) / 1000)} s: ${JSON.stringify((await ask('/api/home')).kpis)}`);
  say('memory: ' + memory()); await sleep(3); shot('4-list');
  const t1 = Date.now(); await ask('/api/update', {}); const again = await settled(200, 'second update');
  say(`second update: ${JSON.stringify(again.done)} (${Math.round((Date.now() - t1) / 1000)} s with waiting)`);
  for (const [n, p, b] of [['list', '/api/list', { query: {}, size: 40 }], ['search', '/api/list', { query: { q: 'شامبو' }, size: 40 }], ['market', '/api/market', undefined]] as const) {
    const t = Date.now(); await ask(p, b); say(`${n}: ${Date.now() - t} ms`);
  }

  // Closed and opened again and again: it must stay up every time, with everything in it
  let alive = 0;
  for (let i = 0; i < 6; i++) {
    sh(`adb shell am force-stop ${PKG}`); await sleep(1);
    sh(`adb shell monkey -p ${PKG} -c android.intent.category.LAUNCHER 1`); await sleep(8);
    try { sh(`adb shell pidof ${PKG}`); alive++; } catch { say(`closed by itself on start ${i + 1}`); }
  }
  say(`stays open: ${alive} of 6 starts`);
  const kept = await status();
  say(`relaunch: ${await version()}, ${kept.total} items, last update ${kept.last?.t}`);
  if (manifest && (await version()) !== newest) throw new Error('update was rolled back');
  if (kept.total !== long.total) throw new Error('data was not kept');

  // The daily update with the app closed, then with the app behind another one
  sh(`adb shell pm grant ${PKG} android.permission.POST_NOTIFICATIONS`);
  const cheap = (await ask('/api/list', { query: { status: 'found' }, size: 1 })).rows[0];
  await ask('/api/watch', { id: cheap.product.id, on: true, target: 9999 }); await sleep(2);
  const soon = () => { const [h, m] = sh("adb shell date '+%H:%M'").trim().split(':').map(Number); const x = (h * 60 + m + 1) % 1440; return `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`; };
  for (const closed of [true, false]) {
    sh(`adb shell am force-stop ${PKG}`); await sleep(2); await launch();
    const old = (await status()).last.t;
    await ask('/api/auto', { every: 'daily', at: soon(), wifi: false }); await sleep(6); // the screen passes it on to Android
    sh('adb shell input keyevent 3'); await sleep(2);
    if (closed) { sh(`adb shell am kill ${PKG}`); await sleep(2); let up = ''; try { up = sh(`adb shell pidof ${PKG}`).trim(); } catch {} say(`app closed: ${!up}`); }
    say('planned: ' + sh(`adb shell dumpsys jobscheduler ${PKG} | grep -iE 'Minimum latency|Required constraints|PERSISTED' | head -3`).replace(/\s+/g, ' '));
    const net = () => Number(sh('adb shell cat /proc/net/dev').split('\n').filter((l) => /wlan|eth|radio/.test(l)).reduce((n, l) => n + Number(l.split(':')[1].trim().split(/\s+/)[0]), 0));
    const net0 = net();
    await sleep(66);
    sh('adb logcat -c'); 
    sh(`adb shell cmd jobscheduler run -f ${PKG} 41`);
    for (let i = 0; i < 180 && !jobLog().some((l) => /done|next update/.test(l)); i++) await sleep(3);
    say(`${closed ? 'closed' : 'behind'}: ${jobLog().join(' | ')}`);
    if (closed) { const told = sh(`adb shell dumpsys notification --noredact`).includes('وصل للسعر الذي تنتظره'); say(`notice about the awaited price: ${told}`); shot('4b-notice'); if (!told) throw new Error('no notice'); }
    say(`downloaded: ${((net() - net0) / 1e6).toFixed(1)} MB`);
    await launch(); await sleep(3);
    const now = await status();
    say(`${closed ? 'closed' : 'behind'}: last update moved ${old} -> ${now.last.t}, prices ${now.last.prices}, failed ${now.last.failed}`);
    if (!now.last.prices) throw new Error('the update was not saved');
    if (now.last.t === old) throw new Error('the update did not happen');
  }

  // Screens, back button, camera, report
  await ev(`document.querySelector('.pc button').click()`); await sleep(3); shot('5-item');
  sh('adb shell input keyevent 4'); await sleep(1);
  say(`back closes the item: ${await ev(`!document.querySelector('.sheet')`)}`);
  await ev(`[...document.querySelectorAll('.nav button')].find(b=>b.innerText.includes('المزيد')).click()`); await sleep(2);
  await ev(`[...document.querySelectorAll('.menu button')].find(b=>b.innerText.includes('المتاجر')).click()`); await sleep(2); shot('6-stores');
  say('stores screen says: ' + await ev(`document.querySelector('.note').innerText`));
  sh('adb shell input keyevent 4'); await sleep(1);
  // A shop's own page over the app: opened, read by one tap, closed. A shop that lets programs in stands for the others
  const bounds = (text: string): [number, number] | null => {
    sh('adb shell uiautomator dump /sdcard/ui.xml || true');
    const m = sh('adb shell cat /sdcard/ui.xml').match(new RegExp(`text="${text}"[^>]*bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"`));
    return m ? [(+m[1] + +m[3]) / 2, (+m[2] + +m[4]) / 2] : null;
  };
  const tapOn = async (text: string) => { for (let i = 0; i < 8; i++) { const b = bounds(text); if (b) { sh(`adb shell input tap ${b[0]} ${b[1]}`); return; } await sleep(2); } throw new Error(`no "${text}" on the screen`); };
  const known = (await ask('/api/product?id=3610340673801')).record?.stores ?? (await ask('/api/lookup', { barcode: '3610340673801' })).record.stores;
  const seen = Object.values<any>(known).find((x) => x.found && x.url && ['whites', 'daralamirat', 'careoutlet', 'niceone'].includes(x.store));
  const openPage = () => ev(`(window.__got=null,window.Capacitor.Plugins.ShopPage.open({url:${JSON.stringify(seen.url)},other:${JSON.stringify(seen.url)},otherLabel:'ابحث بالاسم',take:'خذ السعر من هذه الصفحة',script:'('+window.__rasadRead+')()'}).then(r=>{window.__got=r}),true)`);
  await openPage(); await sleep(20); shot('6b-shop-page');
  await tapOn('خذ السعر من هذه الصفحة'); await sleep(4); shot('6c-shop-taken');
  let got = await ev('window.__got');
  say(`price from the page: ${JSON.stringify(got)}; the list says ${seen.price} in ${seen.store} (${seen.url})`);
  if (!got) { await tapOn('رجوع'); await sleep(2); got = await ev('window.__got'); if (!got) throw new Error('the shop page did not close'); }
  await openPage(); await sleep(8); sh('adb shell input keyevent 4'); await sleep(3);
  if (!(await ev('window.__got'))) { sh('adb shell input keyevent 4'); await sleep(3); }
  say(`back leaves the shop page: ${JSON.stringify(await ev('window.__got'))}, app still there: ${await ev(`!!document.querySelector('.nav')`)}`);
  sh(`adb shell pm grant ${PKG} android.permission.CAMERA`);
  await ev(`document.querySelector('.fab').click()`);
  await until(`!!document.querySelector('.scan-frame')`, 40, 'camera');
  await sleep(2); shot('7-camera');
  sh('adb shell input keyevent 4'); await sleep(1);
  say(`back closes the scanner: ${await ev(`!document.querySelector('.scan')`)}`);
  await ev(`[...document.querySelectorAll('.tools button')].find(b=>b.innerText.includes('إكسيل')).click()`);
  let shared = false;
  for (let i = 0; i < 20 && !shared; i++) { await sleep(3); shared = /Chooser|Resolver|intentresolver/i.test(sh('adb shell dumpsys window | grep -i mCurrentFocus')); }
  shot('8-share'); say(`report shared: ${shared}`);
  sh('adb shell input keyevent 4'); await sleep(2);
  const frames = `(async(s)=>{const f=[];let last=performance.now();const end=last+s*1000;await new Promise(d=>{const g=t=>{f.push(t-last);last=t;t<end?requestAnimationFrame(g):d()};requestAnimationFrame(g)});
    return {fps:Math.round(f.length/s),freezes:f.filter(x=>x>100).length,worst:Math.round(Math.max(...f))}})`;
  say(`smooth at rest: ${JSON.stringify(await ev(frames + '(8)'))}`);
  await ask('/api/update', {});
  say(`smooth while updating: ${JSON.stringify(await ev(frames + '(8)'))}`);
  say('installed side by side: ' + sh('adb shell pm list packages com.ziad').trim().split(/\s+/).join(' , '));
  say('DEVICE OK');
} catch (e) {
  say('FAILED: ' + (e as Error).stack);
  try { shot('failure'); } catch {}
  process.exitCode = 1;
} finally {
  fs.writeFileSync('results/crash.txt', sh('adb logcat -b crash -d').split('\n').slice(-200).join('\n'));
  fs.writeFileSync('results/logcat.txt', sh('adb logcat -d').split('\n').filter((l) => /Capacitor|chromium|Capgo|AndroidRuntime|PriceJob/i.test(l) && !/AppsFilter|CapacitorCookies/.test(l)).map((l) => l.slice(0, 400)).slice(-600).join('\n'));
  process.exit(process.exitCode ?? 0);
}
