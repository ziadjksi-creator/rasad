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
import './phone.css';
import './app/app.css';
import './look.css';
import { mountPhoneApp } from './app/App';
import type { ApiReply, FromWorker, NetRequest, NetResponse, ToWorker } from './protocol';
import { adaptUi, goBack } from './ui';
import { APP_VERSION, startUpdates } from './updates';

const native = Capacitor.isNativePlatform();
// Otherwise every store page is also printed, whole, to the phone's log from the drawing thread
(Capacitor as unknown as { isLoggingEnabled: boolean }).isLoggingEnabled = false;

/** Android wants JSON bodies as objects. */
function parseBody(body: string | undefined): unknown {
  if (body === undefined) return undefined;
  try { return JSON.parse(body); } catch { return body; }
}

async function doNet(req: NetRequest): Promise<NetResponse> {
  if (!native) {
    const r = await realFetch(req.url, { method: req.method, headers: req.headers, body: req.body });
    return { status: r.status, headers: Object.fromEntries(r.headers.entries()), text: await r.text() };
  }
  const r = await CapacitorHttp.request({
    url: req.url,
    method: req.method,
    headers: req.headers,
    data: parseBody(req.body),
    responseType: 'text',
    connectTimeout: 12000,
    readTimeout: 25000,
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

const apiWaiting = new Map<number, (r: ApiReply) => void>();
let apiSeq = 0;
let markReady: () => void;
let markFailed: (e: Error) => void;
const ready = new Promise<void>((ok, no) => ((markReady = ok), (markFailed = no)));
ready.catch((e) => console.error('engine did not start', e));

worker.onmessage = (ev: MessageEvent<FromWorker>) => {
  const msg = ev.data;
  if (msg.t === 'ready') markReady();
  else if (msg.t === 'failed') markFailed(new Error(msg.error));
  else if (msg.t === 'api') {
    apiWaiting.get(msg.id)?.(msg.reply);
    apiWaiting.delete(msg.id);
  } else {
    doNet(msg.req).then(
      (res) => send({ t: 'net', id: msg.id, res }),
      (e: unknown) => send({ t: 'net', id: msg.id, error: e instanceof Error ? e.message : String(e) })
    );
  }
};
worker.onerror = (e) => markFailed(new Error(e.message));

/** The UI keeps calling fetch('/api/...') exactly like the web app; here it is answered on the phone. */
window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const path = raw.startsWith(`${location.origin}/api/`) ? raw.slice(location.origin.length) : raw;
  if (!path.startsWith('/api/')) return realFetch(input, init);
  await ready;
  const id = ++apiSeq;
  let body: unknown;
  if (typeof init?.body === 'string') {
    try { body = JSON.parse(init.body); } catch { body = init.body; }
  }
  const r = await new Promise<ApiReply>((resolve) => {
    apiWaiting.set(id, resolve);
    send({ t: 'api', id, method: (init?.method || 'GET').toUpperCase(), path, body });
  });
  if (path.startsWith('/api/scrape/')) keepAwake(/"running":true/.test(r.text));
  // The page redraws its whole list on each answer: while a scan runs, twice as rarely is plenty
  if (path.startsWith('/api/scrape/status?') && /"running":true/.test(r.text)) await new Promise((ok) => setTimeout(ok, 1100));
  return new Response(r.text, { status: r.status, headers: { 'content-type': r.type } });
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
  void StatusBar.setStyle({ style: Style.Dark }).catch(() => undefined);
  void StatusBar.setBackgroundColor({ color: '#1B1C3E' }).catch(() => undefined);
  void NativeApp.addListener('backButton', () => {
    if (!goBack()) void NativeApp.minimizeApp();
  });
}
adaptUi(APP_VERSION);
mountPhoneApp();
(window as unknown as Record<string, unknown>).__rasadBack = goBack; // for the automated tests

startUpdates(ready, async () => {
  const r = await window.fetch('/api/scrape/status');
  return Boolean((await r.json()).job?.running);
});

// Shown under the page title (phone.css)
document.documentElement.style.setProperty('--app-version', `"إصدار ${APP_VERSION}"`);
