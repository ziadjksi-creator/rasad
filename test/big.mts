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

import { SOURCES, type Item } from '../phone/catalog/stores';
import { Shop } from '../phone/catalog/http';
const TOTAL = 80_000;
try {
  // Real products of the shops themselves: every barcode they show, then Al-Nahdi's names to make up the number
  const by = new Map<string, string>();
  for (const k of ['whites', 'niceone', 'boots', 'daralamirat', 'careoutlet'] as const) {
    try { await SOURCES[k]!.read({ shop: new Shop(k, 4), since: null, known: () => true, alias: () => undefined, progress: () => undefined, take: (l: Item[]) => { for (const x of l) for (const b of x.b ?? []) if (!by.has(b)) by.set(b, x.n); } } as any); } catch (e) { say(`${k}: ${e}`); }
  }
  say(`real barcodes: ${by.size}`);
  const names: string[] = [];
  await SOURCES.nahdi!.read({ shop: new Shop('nahdi', 4), since: null, known: () => true, alias: () => undefined, progress: () => undefined, take: (l: Item[]) => void names.push(...l.map((x) => x.n)) } as any);
  for (let i = 0; by.size < TOTAL && i < names.length; i++) by.set(String(2990000000000 + i), names[i]);
  const list = [...by].slice(0, TOTAL);
  say(`list: ${list.length}`);

  sh('adb install -r rasad-v2.apk'); await launch(); say(await version());
  const uid = sh(`adb shell dumpsys package ${PKG} | grep -m1 -oE '(userId|appId)=[0-9]+'`).split('=')[1].trim();
  const mb = (): number => {
    sh('adb shell cmd netstats force-update || true');
    let of = false; let n = 0;
    for (const l of sh('adb shell dumpsys netstats detail').split('\n')) {
      const u = l.match(/uid=(-?\d+) set=\w+ tag=(0x\w+)/);
      if (u) of = u[2] === '0x0' && u[1] === uid; else if (/ident=/.test(l)) of = false;
      const rb = l.match(/\brb=(\d+)/); if (rb && of) n += Number(rb[1]) / 1e6;
    }
    return n;
  };
  const run = async (what: string, go: () => Promise<unknown>) => {
    const t0 = Date.now(); const m0 = mb(); let names = 0; let calm = 0; let s: any;
    await go();
    for (;;) {
      await sleep(1.5);
      try { s = await status(); } catch { continue; }
      if (s.phase === 'names' && !names) names = Date.now();
      calm = s.running ? 0 : calm + 1;
      if (calm > 3 && s.done) break;
      if (Date.now() - t0 > 2_000_000) throw new Error(`${what} did not end ${JSON.stringify(s)}`);
    }
    const end = Date.now() - 6000;
    say(`${what}: all ${Math.round((end - t0) / 1000)} s, prices in after ${names ? Math.round((names - t0) / 1000) : '?'} s, ${(mb() - m0).toFixed(1)} MB, ${JSON.stringify(s.done)}, each ${JSON.stringify(s.took)}`);
    say('memory: ' + memory());
  };
  await run('FIRST', async () => {
    // In parts: one message of this size does not go through the debugger
    const t = Date.now();
    for (let i = 0; i < list.length; i += 10_000) await ev(`(window.__t=(window.__t||'')+${JSON.stringify(list.slice(i, i + 10_000).map(([c, n]) => `${c}\t${n.replace(/\s+/g, ' ')}`).join('\n') + '\n')},1)`);
    say(`import: ${JSON.stringify(await ev(`window.__rasadAsk('POST','/api/import',{text:window.__t,mode:'replace'}).then(r=>r.body)`, 300))} ${Math.round((Date.now() - t) / 1000)} s`);
    if (!(await status()).running) await ask('/api/update', {});
  });
  say(`result: ${JSON.stringify((await ask('/api/home')).kpis)}`); shot('big');
  await run('DAILY 1', () => ask('/api/update', {}));
  await run('DAILY 2', () => ask('/api/update', {}));
  await run('CATALOGUE', () => ask('/api/update', { mode: 'full' }));
  for (const [n, p, b] of [['list', '/api/list', { query: {}, size: 40 }], ['search', '/api/list', { query: { q: 'شامبو' }, size: 40 }]] as const) { const t = Date.now(); await ask(p, b); say(`${n}: ${Date.now() - t} ms`); }
  say('BIG OK');
} catch (e) { say('FAILED: ' + (e as Error).stack); try { shot('failure'); } catch {} process.exitCode = 1; }
fs.writeFileSync('results/crash.txt', sh('adb logcat -b crash -d').split('\n').slice(-200).join('\n'));
process.exit(process.exitCode ?? 0);
