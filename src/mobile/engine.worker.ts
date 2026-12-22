/**
 * Runs the exact same engine as the web server, inside the phone, off the UI thread.
 * HTTP goes through the main thread to Android's native client (no CORS, no server).
 */
import { createEngine, type EngineIO, type EngineSettings, type StoreFile } from '../../server/core';
import type { ProductItem, ProductPriceRecord } from '../types';
import type { FromWorker, NetResponse, ToWorker } from './protocol';
import { kvDelete, kvGet, kvSet } from './storage';

const post = (msg: FromWorker): void => (self as unknown as Worker).postMessage(msg);

// --- fetch bridge -----------------------------------------------------------
let netSeq = 0;
const netWaiting = new Map<number, { resolve: (r: NetResponse) => void; reject: (e: Error) => void }>();

self.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const id = ++netSeq;
  const signal = init?.signal;
  const raw = await new Promise<NetResponse>((resolve, reject) => {
    const settle = (fn: () => void): void => {
      if (netWaiting.delete(id)) fn();
    };
    netWaiting.set(id, {
      resolve: (r) => settle(() => resolve(r)),
      reject: (e) => settle(() => reject(e)),
    });
    signal?.addEventListener('abort', () =>
      netWaiting.get(id)?.reject(new Error('The operation was aborted due to timeout'))
    );
    post({
      t: 'net',
      id,
      req: {
        url: String(input),
        method: init?.method || 'GET',
        headers: (init?.headers as Record<string, string>) || {},
        body: typeof init?.body === 'string' ? init.body : undefined,
      },
    });
  });
  const headers = new Map(Object.entries(raw.headers).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    ok: raw.status >= 200 && raw.status < 300,
    status: raw.status,
    headers: { get: (k: string) => headers.get(k.toLowerCase()) ?? null },
    text: async () => raw.text,
  };
}) as unknown as typeof fetch;

// --- express-shaped in-app router --------------------------------------------
type Handler = (req: unknown, res: unknown) => unknown;
const routes = new Map<string, Handler>();
const router = {
  get: (p: string, h: Handler) => routes.set(`GET ${p}`, h),
  post: (p: string, h: Handler) => routes.set(`POST ${p}`, h),
};

function callApi(method: string, fullPath: string, body: unknown): Promise<{ status: number; json: unknown }> {
  const url = new URL(fullPath, 'https://app.local');
  const handler = routes.get(`${method} ${url.pathname}`);
  if (!handler) return Promise.resolve({ status: 404, json: { error: 'Not found' } });
  return new Promise((resolve) => {
    let status = 200;
    const res = {
      status(code: number) {
        status = code;
        return res;
      },
      json(json: unknown) {
        resolve({ status, json });
      },
    };
    void Promise.resolve(handler({ query: Object.fromEntries(url.searchParams), body: body ?? {} }, res)).catch(
      (e: unknown) => resolve({ status: 500, json: { error: e instanceof Error ? e.message : 'خطأ داخلي' } })
    );
  });
}

// --- engine -------------------------------------------------------------------
let onWifi = true;
/** The last list the user uploaded in "replace" mode; "restore original list" goes back to it. */
let base: ProductItem[] = [];
let engine: ReturnType<typeof createEngine> | null = null;

/** Coalesce writes: the price cache is large and changes several times a second while scanning. */
const dirty = new Map<StoreFile, unknown>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;
function flush(): void {
  flushTimer = null;
  for (const [file, data] of dirty) {
    void kvSet(file, data).catch((e) => console.error('save failed', file, e));
  }
  dirty.clear();
}

async function start(): Promise<void> {
  const [storedCache, storedCatalog, settings, storedBase] = await Promise.all([
    kvGet<Record<string, ProductPriceRecord>>('cache'),
    kvGet<ProductItem[]>('catalog'),
    kvGet<EngineSettings>('settings'),
    kvGet<ProductItem[]>('base'),
  ]);
  base = storedBase ?? [];
  const mem: Record<StoreFile, unknown> = { cache: storedCache ?? null, catalog: storedCatalog ?? null };

  const io: EngineIO = {
    read: <T,>(file: StoreFile) => mem[file] as T | null,
    write: (file, data) => {
      dirty.set(file, data);
      flushTimer ??= setTimeout(flush, 1500);
    },
    remove: (file) => {
      dirty.delete(file);
      void kvDelete(file);
    },
    defaultCatalog: () => structuredClone(base),
    canAutoScan: () => onWifi,
  };
  engine = createEngine(io, settings);
  engine.registerRoutes(router);
  post({ t: 'ready' });
  void engine.boot();
}

self.onmessage = (ev: MessageEvent<ToWorker>) => {
  const msg = ev.data;
  if (msg.t === 'init') {
    onWifi = msg.onWifi;
    void start();
  } else if (msg.t === 'network') {
    const cameBack = msg.onWifi && !onWifi;
    onWifi = msg.onWifi;
    if (cameBack && engine && !engine.isRunning()) void engine.boot();
  } else if (msg.t === 'net') {
    const w = netWaiting.get(msg.id);
    if (msg.res) w?.resolve(msg.res);
    else w?.reject(new Error(msg.error || 'فشل الاتصال'));
  } else if (msg.t === 'api') {
    void callApi(msg.method, msg.path, msg.body).then((r) => {
      post({ t: 'api', id: msg.id, ...r });
      const upload = msg.body as { mode?: string } | undefined;
      if (msg.path === '/api/catalog/import' && upload?.mode === 'replace' && r.status === 200) {
        base = structuredClone((r.json as { catalog: ProductItem[] }).catalog);
        void kvSet('base', base);
      }
      if (msg.method === 'POST' && engine) void kvSet('settings', engine.getSettings());
    });
  }
};
