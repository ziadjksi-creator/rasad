/** The engine: catalogues, matching, updates. It lives in its own thread, so the screen never waits for it. */
import { loadManual } from '../manual';
import { touch } from './calm';
import type { ApiReply, FromWorker, NetResponse, ToWorker } from '../protocol';
import { loadRejects } from '../rejects';
import { catGet, catSet, kvGet } from '../storage';
import type { ProductItem } from '../types';
import { api, dueNow, update } from './api';
import { autoNow, due, loadAuto, setAuto } from './auto';
import { book, READ } from './book';
import { loadProjects } from './projects';
import { halted, loadSync, namesLeft, state, unfinished } from './sync';
import { loadWatch, reached } from './watch';

const post = (msg: FromWorker): void => (self as unknown as Worker).postMessage(msg);

// --- the way out: straight to the shops that allow any web page, through Android for the others -----------------
let seq = 0;
const waiting = new Map<number, { resolve: (r: NetResponse) => void; reject: (e: Error) => void }>();
const direct = self.fetch.bind(self);
const OPEN = /^https:\/\/(?:[\w-]+\.algolia\.net|api\.lableb\.com)\//i;
let openAgainAt = 0;
self.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input);
  if (OPEN.test(url) && Date.now() > openAgainAt) {
    try {
      return await direct(url, init);
    } catch (e) {
      if (init?.signal?.aborted) throw e;
      openAgainAt = Date.now() + 60_000; // not from here today: Android's own client
    }
  }
  const id = ++seq;
  const raw = await new Promise<NetResponse>((resolve, reject) => {
    const settle = (fn: () => void): void => { if (waiting.delete(id)) fn(); };
    waiting.set(id, { resolve: (r) => settle(() => resolve(r)), reject: (e) => settle(() => reject(e)) });
    init?.signal?.addEventListener('abort', () => waiting.get(id)?.reject(new Error('انتهت مهلة الاتصال')));
    post({ t: 'net', id, req: { url, method: init?.method || 'GET', headers: Object.fromEntries(new Headers(init?.headers).entries()), body: typeof init?.body === 'string' ? init.body : undefined } });
  });
  const headers = new Headers();
  for (const [k, v] of Object.entries(raw.headers)) { try { headers.set(k, v); } catch { /* not a valid header name */ } }
  return { ok: raw.status >= 200 && raw.status < 300, status: raw.status, headers, text: async () => raw.text ?? JSON.stringify(raw.data), json: async () => (raw.text === undefined ? raw.data : JSON.parse(raw.text)) };
}) as unknown as typeof fetch;

// --- start --------------------------------------------------------------------------------------------------
let wifi = true;
/** Lists made before 2.0.9 lived in one text file. */
async function migrate(): Promise<void> {
  if ((await catGet('list')) !== undefined) return; // also a list he emptied himself
  const old = await kvGet<string>('file:data/custom-catalog.json') ?? await kvGet<string>('file:src/data/catalog.json');
  const items = old ? (JSON.parse(old) as ProductItem[]) : [];
  if (items.length) {
    book.add(items.map((x) => ({ ...x, brand: /^(?:أخرى|غير محدد)$/.test(x.brand) ? '' : x.brand, category: x.category === 'عناية بالشعر' ? '' : x.category })));
    await book.saveList();
    await catSet('last-list', { file: '', items, qty: null });
  }
  const settings = await kvGet<{ autoScanEnabled?: boolean }>('settings');
  if (settings?.autoScanEnabled === false) await setAuto({ every: 'off' });
}
async function start(job: boolean): Promise<void> {
  await Promise.all([loadRejects(), loadManual(), loadWatch(), loadAuto()]);
  await book.load();
  await loadSync(); // after the list: it says whether names are to be looked for anew
  await loadProjects();
  await migrate();
  post({ t: 'ready' });
  if (job) return scheduled();
  setTimeout(look, book.n ? 6000 : 1200); // the screen first
  setInterval(look, 60_000);
}
const empty = (): boolean => READ.some((k) => !book.off.has(k) && !book.known(k));
/** An update that is due, one that was cut short, or the very first reading of the shops. */
function look(): void {
  if (!state.running && book.expire()) book.count();
  if (!state.running && namesLeft() && !unfinished() && !due()) return update('names'); // needs no network
  if (state.running || (!wifi && autoNow().wifi)) return;
  if (halted() && !due()) return; // he said stop
  if (unfinished() || due() || (wifi && empty() && triedFirst++ < 3)) update('prices', !wifi);
}
let triedFirst = 0;

async function scheduled(): Promise<void> {
  await dueNow(!wifi);
  const r = state.done;
  post({ t: 'job', report: r ? { prices: r.prices, down: r.down, up: r.up, reached: reached().map((w) => w.name).slice(0, 5) } : null });
}

self.onmessage = (ev: MessageEvent<ToWorker>) => {
  const msg = ev.data;
  if (msg.t === 'init') {
    wifi = msg.wifi;
    start(Boolean(msg.job)).catch((e) => {
      console.error('engine failed to start', e);
      post({ t: 'failed', error: e instanceof Error ? e.message : String(e) });
    });
  } else if (msg.t === 'network') {
    wifi = msg.wifi;
    look();
  } else if (msg.t === 'touch') touch();
  else if (msg.t === 'awake') setTimeout(look, 5000);
  else if (msg.t === 'net') {
    const w = waiting.get(msg.id);
    if (msg.res) w?.resolve(msg.res);
    else w?.reject(new Error(msg.error || 'فشل الاتصال'));
  } else {
    api(msg.method, msg.path, msg.body)
      .then((body): ApiReply => (body instanceof Blob ? { status: 200, blob: body } : { status: 200, body }))
      .catch((e): ApiReply => ({ status: 400, body: { error: e instanceof Error ? e.message : String(e) } }))
      .then((reply) => post({ t: 'api', id: msg.id, reply }));
  }
};
