import { App as NativeApp } from '@capacitor/app';
import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import '@fontsource/ibm-plex-sans-arabic/400.css';
import '@fontsource/ibm-plex-sans-arabic/500.css';
import '@fontsource/ibm-plex-sans-arabic/600.css';
import '@fontsource/ibm-plex-sans-arabic/700.css';
import '@fontsource/jetbrains-mono/latin-400.css';
import '@fontsource/jetbrains-mono/latin-500.css';
import '@fontsource/jetbrains-mono/latin-600.css';
import type { FromWorker, NetRequest, NetResponse, ToWorker } from './protocol';
import { startUpdates } from './updates';

const native = Capacitor.isNativePlatform();

async function doNet(req: NetRequest): Promise<NetResponse> {
  if (!native) {
    const r = await realFetch(req.url, { method: req.method, headers: req.headers, body: req.body });
    return { status: r.status, headers: Object.fromEntries(r.headers.entries()), text: await r.text() };
  }
  const r = await CapacitorHttp.request({
    url: req.url,
    method: req.method,
    headers: req.headers,
    data: req.body === undefined ? undefined : JSON.parse(req.body),
    responseType: 'text',
    connectTimeout: 10000,
    readTimeout: 10000,
  });
  return {
    status: r.status,
    headers: r.headers as Record<string, string>,
    // Android parses JSON responses on its own; the engine expects raw text
    text: typeof r.data === 'string' ? r.data : JSON.stringify(r.data ?? ''),
  };
}

const realFetch = window.fetch.bind(window);
const worker = new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' });
const send = (msg: ToWorker): void => worker.postMessage(msg);

const apiWaiting = new Map<number, (r: { status: number; json: unknown }) => void>();
let apiSeq = 0;
let markReady: () => void;
const ready = new Promise<void>((r) => (markReady = r));

worker.onmessage = (ev: MessageEvent<FromWorker>) => {
  const msg = ev.data;
  if (msg.t === 'ready') {
    markReady();
  } else if (msg.t === 'api') {
    apiWaiting.get(msg.id)?.({ status: msg.status, json: msg.json });
    apiWaiting.delete(msg.id);
  } else {
    doNet(msg.req).then(
      (res) => send({ t: 'net', id: msg.id, res }),
      (e: unknown) => send({ t: 'net', id: msg.id, error: e instanceof Error ? e.message : String(e) })
    );
  }
};
worker.onerror = (e) => console.error('engine worker error', e.message);

/** The UI keeps calling fetch('/api/...') exactly like the web app; here it is answered on the phone. */
window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  if (typeof input !== 'string' || !input.startsWith('/api/')) return realFetch(input, init);
  await ready;
  const id = ++apiSeq;
  const r = await new Promise<{ status: number; json: unknown }>((resolve) => {
    apiWaiting.set(id, resolve);
    send({
      t: 'api',
      id,
      method: init?.method || 'GET',
      path: input,
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    });
  });
  const job = (r.json as { job?: { running?: boolean } } | null)?.job;
  if (job) keepAwake(Boolean(job.running));
  return { ok: r.status < 400, status: r.status, json: async () => r.json } as Response;
};

/** Android suspends the page when the screen sleeps, so hold the screen on while a scan runs. */
let wakeLock: { release(): Promise<void>; released: boolean } | null = null;
let wakePending = false;
function keepAwake(on: boolean): void {
  if (!on) {
    void wakeLock?.release().catch(() => undefined);
    wakeLock = null;
  } else if ((!wakeLock || wakeLock.released) && !wakePending && document.visibilityState === 'visible') {
    wakePending = true;
    void Promise.resolve(navigator.wakeLock?.request('screen'))
      .then((l) => (wakeLock = l ?? null))
      .catch(() => undefined)
      .finally(() => (wakePending = false));
  }
}

const connection = (navigator as Navigator & { connection?: EventTarget & { type?: string } }).connection;
const onWifi = (): boolean => connection?.type !== 'cellular';
connection?.addEventListener('change', () => send({ t: 'network', onWifi: onWifi() }));
send({ t: 'init', onWifi: onWifi() });

if (native) {
  void StatusBar.setStyle({ style: Style.Light }).catch(() => undefined);
  void StatusBar.setBackgroundColor({ color: '#FFFFFF' }).catch(() => undefined);
  void NativeApp.addListener('backButton', () => {
    // The UI cancels the event when it had something to close
    const unhandled = window.dispatchEvent(new CustomEvent('rasad:back', { cancelable: true }));
    if (unhandled) void NativeApp.minimizeApp();
  });
}

startUpdates(ready, async () => {
  const r = await window.fetch('/api/scrape/status');
  return Boolean((await r.json()).job?.running);
});
