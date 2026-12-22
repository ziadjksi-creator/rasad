/**
 * Runs the AI Studio project's own server.ts, unmodified, inside the phone (see shims/).
 * HTTP goes through the main thread to Android's native client: no CORS, no server.
 */
import { network } from './shims/globals';
import { handle, ready, runStartup } from './shims/express';
import { preload, writeFileSync } from './shims/fs';
import { clearHistory, loadHistory, phoneApi } from './history';
import * as live from './live';
import { loadNahdi, nahdiApi } from './overlay/nahdi';
import type { ApiReply, FromWorker, NetResponse, ToWorker } from './protocol';
import { kvAll, kvDelete, kvGet, kvSet } from './storage';

const post = (msg: FromWorker): void => (self as unknown as Worker).postMessage(msg);

// --- fetch bridge -----------------------------------------------------------
let netSeq = 0;
const waiting = new Map<number, { resolve: (r: NetResponse) => void; reject: (e: Error) => void }>();
const toHeaders = (h: HeadersInit | undefined): Record<string, string> => Object.fromEntries(new Headers(h).entries());

self.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const id = ++netSeq;
  const raw = await new Promise<NetResponse>((resolve, reject) => {
    const settle = (fn: () => void): void => {
      if (waiting.delete(id)) fn();
    };
    waiting.set(id, { resolve: (r) => settle(() => resolve(r)), reject: (e) => settle(() => reject(e)) });
    init?.signal?.addEventListener('abort', () => waiting.get(id)?.reject(new Error('The operation was aborted due to timeout')));
    post({
      t: 'net', id,
      req: {
        url: input instanceof Request ? input.url : String(input),
        method: init?.method || 'GET',
        headers: toHeaders(init?.headers),
        body: typeof init?.body === 'string' ? init.body : init?.body ? String(init.body) : undefined,
      },
    });
  });
  const headers = new Headers();
  for (const [k, v] of Object.entries(raw.headers)) {
    try { headers.set(k, v); } catch { /* not a valid header name */ }
  }
  const text = async () => raw.text;
  return { ok: raw.status >= 200 && raw.status < 300, status: raw.status, statusText: '', url: String(input), headers, text, json: async () => JSON.parse(raw.text) };
}) as unknown as typeof fetch;

// --- start-up -----------------------------------------------------------------
const CATALOG = 'data/custom-catalog.json';
const DEFAULT_CATALOG = 'src/data/catalog.json'; // what "restore original list" goes back to
const PRICES = 'data/price-cache.json';
interface Settings { refreshIntervalMin?: number; autoScanEnabled?: boolean }

/** Versions up to 1.0.5 stored objects under other names. */
async function migrate(): Promise<void> {
  for (const [old, file] of [['cache', PRICES], ['catalog', CATALOG], ['base', DEFAULT_CATALOG]] as const) {
    const value = await kvGet<unknown>(old);
    if (value === undefined) continue;
    if ((await kvGet(`file:${file}`)) === undefined) await kvSet(`file:${file}`, JSON.stringify(value));
    await kvDelete(old);
  }
}

async function start(): Promise<void> {
  await migrate();
  await loadHistory();
  await loadNahdi();
  for (const [key, value] of await kvAll()) {
    if (key.startsWith('file:') && typeof value === 'string') preload(key.slice(5), value);
  }
  await import('../upstream/server');
  await ready;
  const s = await kvGet<Settings>('settings');
  if (s) {
    await handle('POST', '/api/scrape/config', {
      refreshIntervalMin: s.refreshIntervalMin,
      ...(s.autoScanEnabled === false ? { autoScanEnabled: false } : {}),
    });
  }
  post({ t: 'ready' });
  if (network.onWifi) runStartup();
}

// --- requests from the UI --------------------------------------------------------
const job = async (): Promise<any> => JSON.parse((await handle('GET', '/api/scrape/status', {})).text).job;

async function api(method: string, path: string, body: any): Promise<ApiReply> {
  const route = path.split('?')[0];
  if (route === '/api/phone/warm') {
    void import('./overlay/scrapers').then((m) => m.warm(network.onWifi));
    return { status: 200, type: 'application/json', text: '{}' };
  }
  if (route.startsWith('/api/phone/nahdi')) {
    const text = JSON.stringify(await nahdiApi(method, new URL(path, 'https://app.local'), body, async (id) => {
      const d = JSON.parse((await handle('GET', '/api/catalog', {})).text);
      const stores = Object.values(d.prices[id]?.stores ?? {}) as any[];
      return {
        product: d.catalog.find((p: any) => p.id === id) ?? null,
        titles: stores.filter((s) => s.store !== 'nahdi' && s.found && s.matchMethod === 'barcode' && s.title).map((s) => s.title),
        price: d.prices[id]?.stores?.nahdi ?? null,
      };
    }));
    return { status: 200, type: 'application/json', text };
  }
  if (route.startsWith('/api/phone/')) {
    const answer = phoneApi(method, path, body, async () => JSON.parse((await handle('GET', '/api/catalog', {})).text));
    if (answer) return { status: 200, type: 'application/json', text: JSON.stringify(await answer) };
  }
  // A new list (or a wipe) sent during a scan: let the old scan finish stopping first, otherwise the
  // server skips the new list and late results of the old one leak into it.
  if (method === 'POST' && ['/api/catalog/import', '/api/lookup/barcodes', '/api/cache/clear', '/api/catalog/reset'].includes(route) && (await job())?.running) {
    await handle('POST', '/api/scrape/stop', {});
    if (body?.mode !== 'merge') for (const w of [...waiting.values()]) w.reject(new Error('stopped'));
    for (let i = 0; i < 150 && (await job())?.running; i++) await new Promise((r) => setTimeout(r, 100));
  }
  // Single lookups report store by store (see live.ts)
  const single = route === '/api/lookup/one' ? body?.barcode : route === '/api/scrape/one' ? body?.productId : null;
  if (typeof single === 'string') live.begin(single.trim());
  const reply = await handle(method, path, body).finally(() => typeof single === 'string' && live.end(single.trim()));
  if (method === 'POST' && reply.status === 200) {
    if (route === '/api/cache/clear') clearHistory();
    if (route === '/api/catalog/import' && body?.mode === 'replace') {
      writeFileSync(DEFAULT_CATALOG, JSON.stringify(JSON.parse(reply.text).catalog));
    }
    const j = await job().catch(() => null);
    if (j) void kvSet('settings', { refreshIntervalMin: j.refreshIntervalMin, autoScanEnabled: j.autoScanEnabled });
  }
  return reply;
}

self.onmessage = (ev: MessageEvent<ToWorker>) => {
  const msg = ev.data;
  if (msg.t === 'init') {
    network.onWifi = msg.onWifi;
    start().catch((e) => {
      console.error('engine failed to start', e);
      post({ t: 'failed', error: e instanceof Error ? e.message : String(e) });
    });
  } else if (msg.t === 'network') {
    network.onWifi = msg.onWifi;
    if (msg.onWifi) runStartup();
  } else if (msg.t === 'net') {
    const w = waiting.get(msg.id);
    if (msg.res) w?.resolve(msg.res);
    else w?.reject(new Error(msg.error || 'فشل الاتصال'));
  } else if (msg.t === 'api') {
    api(msg.method, msg.path, msg.body)
      .catch((e): ApiReply => ({ status: 500, type: 'application/json', text: JSON.stringify({ error: String(e?.message || e) }) }))
      .then((reply) => post({ t: 'api', id: msg.id, reply }));
  }
};
