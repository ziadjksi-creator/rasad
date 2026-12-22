/** (run 28) Installs the APK on the running emulator and checks the engine, live stores and self-update. */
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
  const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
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
const launch = async () => {
  sh(`adb shell monkey -p ${PKG} -c android.intent.category.LAUNCHER 1`);
  await until(`!!document.querySelector('.ph-nav') && document.body.textContent.includes('إصدار التطبيق')`, 120, 'app start');
};
const version = () => ev<string>(`(document.body.textContent.match(/إصدار التطبيق\\s*(2\\.0\\.\\d+)/)||[])[1]`);
const api = (p: string, post = false) => ev(`fetch('${p}',{method:'${post ? 'POST' : 'GET'}'}).then(r=>r.json())`);

try {
  // Next to the original app, not over it
  sh('curl -sLo /tmp/original.apk https://github.com/ziadjksi-creator/rasad/releases/latest/download/rasad.apk && adb install -r /tmp/original.apk');
  const manifests = await Promise.all(process.env.VITE_OTA_MANIFESTS!.split(',').map((u) =>
    fetch(u + '?t=' + Date.now()).then((r) => (r.ok ? r.json() : null)).catch(() => null)));
  const manifest = (manifests.filter(Boolean) as any[]).sort((a, b) => b.build - a.build)[0];
  say(`published update: ${manifest ? '2.0.' + (manifest.build - 24) : 'none yet'}`);
  sh('adb install -r rasad-v2.apk');
  await launch(); shot('1-launch'); say(`first launch: ${await version()}`);
  if (manifest) await until(`document.body.textContent.includes('2.0.${manifest.build - 24}')`, 90, 'self-update');
  await sleep(12);
  say(`after self-update: ${await version()}`); shot('2-after-update');

  for (const r of (await api('/api/stores/test', true)).results)
    say(`store ${r.store}: ok=${r.ok} price=${r.samplePrice} ${r.latencyMs}ms ${r.sampleTitle || ''} ${r.message}`);

  await ev(`(()=>{const i=document.querySelector('[aria-label="باركود صنف واحد"]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'3610340673801');
    i.dispatchEvent(new Event('input',{bubbles:true}));setTimeout(()=>i.form.requestSubmit(),200)})()`);
  await until(`!!document.querySelector('[aria-label="إغلاق النافذة"]')`, 90, 'barcode lookup');
  await sleep(4); shot('3-lookup');
  sh('adb shell input keyevent 4'); await sleep(2);
  say(`back button closes the detail: ${await ev(`!document.querySelector('[aria-label="إغلاق النافذة"]')`)}`);
  await sleep(4);

  // closed and opened again and again: it must stay up every time
  let alive = 0;
  for (let i = 0; i < 8; i++) {
    sh(`adb shell am force-stop ${PKG}`); await sleep(1);
    sh(`adb shell monkey -p ${PKG} -c android.intent.category.LAUNCHER 1`); await sleep(9);
    try { sh(`adb shell pidof ${PKG}`); alive++; } catch { say(`closed by itself on start ${i + 1}`); }
  }
  say(`stays open: ${alive} of 8 starts`);
  say('memory: ' + sh(`adb shell dumpsys meminfo ${PKG} | grep -E 'TOTAL PSS|Graphics:'`).replace(/\s+/g, ' '));
  sh(`adb shell am force-stop ${PKG}`);
  await launch(); await sleep(12);
  const c = await api('/api/catalog');
  say(`relaunch: ${await version()}, saved products ${c.catalog.length}, saved prices ${Object.keys(c.prices).length}`);
  if (manifest && (await version()) !== `2.0.${manifest.build - 24}`) throw new Error('update was rolled back');
  if (c.catalog.length !== 1 || !c.prices['3610340673801']) throw new Error('data was not kept');
  say('lookup prices: ' + Object.values(c.prices['3610340673801'].stores as any).map((x: any) => `${x.store} ${x.price} (${x.title})`).join(' | '));
  await ev(`document.querySelector('main tbody tr').scrollIntoView({block:'center'})`); await sleep(3); shot('4-card');
  await ev(`[...document.querySelectorAll('button')].find(b=>b.innerText.includes('تحميل Excel')).click()`); await sleep(8); shot('5-share');
  say(`share sheet opened: ${/Chooser|Resolver|intentresolver/i.test(sh('adb shell dumpsys window | grep -i mCurrentFocus'))}`);
  sh('adb shell input keyevent 4'); await sleep(2);
  // phone features: watch with a target, then the camera
  const w = await ev(`fetch('/api/phone/watch',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:'3610340673801',target:14})}).then(r=>r.json())`);
  say(`watch: target ${w.watch.target}, start ${w.watch.startPrice}, history points ${w.history.length}`);
  await ev(`[...document.querySelectorAll('.ph-nav button')].find(b=>b.innerText.includes('المتابعة')).click()`); await sleep(3); shot('7-watch');
  const watchState = `(()=>{const e=document.querySelector('.ph-screen');if(!e)return 'missing';const c=getComputedStyle(e),r=e.getBoundingClientRect();const t=document.elementFromPoint(150,200);return JSON.stringify({op:c.opacity,z:c.zIndex,pos:c.position,vis:c.visibility,r:[r.x,r.y,r.width,r.height],top:t&&t.closest('.ph-screen')?'watch':t&&t.className,anim:e.getAnimations().map(a=>a.playState),ua:navigator.userAgent.match(/Chrome\\/[0-9]+/)[0],html:e.innerText.slice(0,120)})})()`;
  say(`watch screen: ${await ev(watchState)}`);
  await ev(`document.querySelector('.ph-list button')?.click()`); await sleep(3); shot('7b-sheet');
  sh('adb shell input keyevent 4'); await sleep(1); shot('7c-watch-again');
  say(`watch screen again: ${await ev(watchState)}`);
  sh('adb shell input keyevent 4'); await sleep(1);
  sh(`adb shell pm grant ${PKG} android.permission.CAMERA`);
  await ev(`document.querySelector('[aria-label="مسح باركود"]').click()`);
  await until(`!!document.querySelector('.ph-scan-frame')`, 40, 'camera');
  await sleep(2); shot('8-camera'); say('camera opens: true');
  sh('adb shell input keyevent 4'); await sleep(1);
  say(`back closes the scanner: ${await ev(`!document.querySelector('.ph-scan')`)}`);
  // a short real list, scanned the way a user would
  const items = [['3610340673849', 'بلسم لوريال باريس جليكو جلوس 360 مل'], ['3610340673863', 'شامبو لوريال باريس جليكو جلوس 600 مل'],
    ['3610340673788', 'شامبو لوريال باريس جليكو جلوس 200مل'], ['8700216684699', 'شامبو للشعر هيربل بزيت الارغان المغربي 400مل'],
    ['3610340670992', 'شامبو لوريال باريس الفيف هيالورون بيور 200 مل'], ['6281006438828', 'شامبو شعر كلير 700 مل لتساقط الشعر رجال']].map(([id, name]) => ({ id, name }));
  const wrong = await ev(`(async()=>{const post=(u,b)=>fetch(u,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)}).then(r=>r.json());
    const id='3610340673801',st='careoutlet';await post('/api/phone/reject',{id,store:st});const a=(await post('/api/scrape/one',{productId:id,stores:[st]})).record.stores[st].title;
    await post('/api/phone/reject',{id,store:st,on:false});const b=(await post('/api/scrape/one',{productId:id,stores:[st]})).record.stores[st].title;return [a,b]})()`);
  say('wrong match dropped, then taken back: ' + JSON.stringify(wrong));
  // how long after a scan each price shows
  for (const code of ['3610340673849', '8700216684699', '6281006438828', '3610340670992']) {
    const t = await ev(`(async()=>{const t0=Date.now();let done=false,ms={},seen={};
      const p=fetch('/api/lookup/one',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({barcode:'${code}'})}).then(r=>r.json()).then(d=>{done=true;return d});
      while(!done){const s=await fetch('/api/phone/live?id=${code}').then(r=>r.json());
        for(const [k,v] of Object.entries(s.stores||{}))if(v&&v.found&&!(k in seen))seen[k]=Date.now()-t0;
        await new Promise(r=>setTimeout(r,60))}
      const d=await p;return {seen,total:Date.now()-t0,found:Object.values(d.record.stores).filter(x=>x.found).length}})()`);
    say(`timing ${code}: ${JSON.stringify(t)}`);
  }
  await ev(`fetch('/api/catalog/import',{method:'POST',headers:{'Content-Type':'application/json'},body:${JSON.stringify(JSON.stringify({ mode: 'replace', clearOldPrices: true, autoStart: true, items }))}}).then(r=>r.json()).then(()=>1)`);
  await sleep(3);
  await until(`fetch('/api/catalog').then(r=>r.json()).then(d=>!d.job.running&&Object.keys(d.prices).length===6)`, 150, 'list scan');
  const d = await api('/api/catalog');
  for (const it of items) say(`${it.name}: ` + Object.values(d.prices[it.id].stores as any).map((x: any) => `${x.store}=${x.found ? `${x.price} ${x.matchMethod}` : x.error || x.matchMethod}`).join(' | '));
  shot('6-list');
  // the two pharmacies on barcodes alone: how many are found, how sure, how long
  const t: Record<string, number[]> = { united: [], whites: [] };
  const sure: Record<string, number> = { united: 0, whites: 0 };
  for (const code of ["6281006408708", "3610340673801", "3610340668944", "8700216685030", "3610340651410", "6281006619432", "6281006605763", "6281006618701", "6281006617698", "6281006619449", "4084500944107", "8006530633192", "6281006617889", "8001090742322", "3474637106461", "3610340636691", "4084500807488", "3610340636646", "4084500635746", "6291069706376", "6291069208252"]) {
    const r = await ev(`(async()=>{const t0=Date.now(),seen={};let done=false;const p=fetch('/api/lookup/one',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({barcode:'${code}'})}).then(r=>r.json()).then(d=>{done=true;return d});
      while(!done){const s=await fetch('/api/phone/live?id=${code}').then(r=>r.json());for(const [k,v] of Object.entries(s.stores||{}))if(v&&!(k in seen))seen[k]=Date.now()-t0;await new Promise(r=>setTimeout(r,60))}
      const d=await p;return {seen,total:Date.now()-t0,s:d.record&&d.record.stores}})()`);
    const show = (k: string) => { const x = r.s?.[k]; if (x?.found && /barcode|name_exact/.test(x.matchMethod)) sure[k]++; if (r.seen[k]) t[k].push(r.seen[k]); return x?.found ? `${x.price} ${x.matchMethod} (${x.title})` : x?.matchMethod + (x?.error ? ' ' + x.error : ''); };
    say(`${code} total=${r.total} | united ${show('united')} | whites ${show('whites')} | care ${r.s?.careoutlet?.title} | dar ${r.s?.daralamirat?.title}`);
  }
  for (const k of ['united', 'whites']) say(`${k}: sure matches ${sure[k]}, median ms ${t[k].sort((a, b) => a - b)[t[k].length >> 1]}`);
  // the kept Nice One list, made two hours old: no download at start, and the price still comes fresh
  say('nice list kept, bytes: ' + await ev(`new Promise((ok,no)=>{const q=indexedDB.open('rasad-own',1);q.onerror=()=>no(q.error);q.onsuccess=()=>{const st=q.result.transaction('kv','readwrite').objectStore('kv');const g=st.get('nice');g.onsuccess=()=>{
    const d=JSON.parse(g.result);d.at-=2*3600e3;for(const h of d.hits)h.price=1;const t=JSON.stringify(d);st.put(t,'nice').onsuccess=()=>ok(t.length)}}})`));
  sh(`adb shell am force-stop ${PKG}`); await sleep(3); await launch();
  say('nice price from the old list: ' + await ev(`fetch('/api/lookup/one',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({barcode:'3610340673801'})}).then(r=>r.json()).then(d=>d.record.stores.niceone.price+' '+d.record.stores.niceone.matchMethod)`));
  // smoothness: how often the screen freezes in the seconds after opening, and while a list is being scanned
  const frames = `(async(s)=>{const f=[];let last=performance.now();const end=last+s*1000;await new Promise(d=>{const g=t=>{f.push(t-last);last=t;t<end?requestAnimationFrame(g):d()};requestAnimationFrame(g)});
    return {fps:Math.round(f.length/s),frozenMs:Math.round(f.filter(x=>x>100).reduce((a,b)=>a+b,0)),freezes:f.filter(x=>x>100).length,worst:Math.round(Math.max(...f))}})`;
  for (let i = 0; i < 3; i++) {
    sh(`adb shell am force-stop ${PKG}`); await sleep(3); await launch();
    say(`smooth after opening #${i + 1}: ${JSON.stringify(await ev(frames + '(20)'))}`);
  }
  say(`smooth at rest: ${JSON.stringify(await ev(frames + '(10)'))}`);
  say('installed side by side: ' + sh('adb shell pm list packages com.ziad').trim().split(/\s+/).join(' , '));
  say('DEVICE OK');
} catch (e) {
  say('FAILED: ' + (e as Error).stack);
  try { shot('failure'); } catch {}
  process.exitCode = 1;
} finally {
  fs.writeFileSync('results/crash.txt', sh('adb logcat -b crash -d').split('\n').slice(-200).join('\n'));
  fs.writeFileSync('results/logcat.txt', sh('adb logcat -d').split('\n').filter((l) => /Capacitor|chromium|Capgo|AndroidRuntime/i.test(l) && !/AppsFilter|CapacitorCookies/.test(l)).map((l) => l.slice(0, 400)).slice(-600).join('\n'));
  process.exit(process.exitCode ?? 0);
}
