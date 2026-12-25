/** The thread the engine lives in, and its way out through Android for the shops that allow no web page. */
import { Capacitor, CapacitorHttp } from '@capacitor/core';
import type { ApiReply, FromWorker, NetRequest, NetResponse, ToWorker } from './protocol';

/** The window without a screen that the phone's clock opens for the daily update (see android/…/PriceJob.java). */
interface JobHost { http(id: number, request: string): void; done(report: string): void }
const host = (window as unknown as { RasadJob?: JobHost }).RasadJob;
export const isJob = Boolean(host);

const native = Capacitor.isNativePlatform();
// Otherwise every shop's answer is also printed, whole, to the phone's log from the drawing thread
(Capacitor as unknown as { isLoggingEnabled: boolean }).isLoggingEnabled = false;

/** Android wants JSON bodies as objects. */
function parseBody(body: string | undefined): unknown {
  if (body === undefined) return undefined;
  try { return JSON.parse(body); } catch { return body; }
}
const jobAnswers = new Map<number, (r: { status: number; headers: Record<string, string>; text: string; error?: string }) => void>();
let jobSeq = 0;
(window as unknown as Record<string, unknown>).__rasadHttp = (id: number, r: Parameters<NonNullable<ReturnType<typeof jobAnswers.get>>>[0]) => { jobAnswers.get(id)?.(r); jobAnswers.delete(id); };

async function doNet(req: NetRequest): Promise<NetResponse> {
  if (host) {
    const r = await new Promise<{ status: number; headers: Record<string, string>; text: string; error?: string }>((ok) => { const id = ++jobSeq; jobAnswers.set(id, ok); host.http(id, JSON.stringify(req)); });
    if (r.error) throw new Error(r.error);
    return r;
  }
  if (!native) {
    const r = await realFetch(req.url, { method: req.method, headers: req.headers, body: req.body });
    return { status: r.status, headers: Object.fromEntries(r.headers.entries()), text: await r.text() };
  }
  const r = await CapacitorHttp.request({ url: req.url, method: req.method, headers: req.headers, data: parseBody(req.body), responseType: 'text', connectTimeout: 12000, readTimeout: 40000 });
  return { status: r.status, headers: r.headers as Record<string, string>, ...(typeof r.data === 'string' ? { text: r.data } : { data: r.data ?? null }) };
}

const realFetch = window.fetch.bind(window);
const worker = new Worker(new URL('./engine/engine.worker.ts', import.meta.url), { type: 'module' });
const send = (msg: ToWorker): void => worker.postMessage(msg);
const asked = new Map<number, (r: ApiReply) => void>();
let seq = 0;
let markReady: () => void;
let markFailed: (e: Error) => void;
export const ready = new Promise<void>((ok, no) => { markReady = ok; markFailed = no; });
ready.catch((e) => console.error('engine did not start', e));

worker.onmessage = (ev: MessageEvent<FromWorker>) => {
  const msg = ev.data;
  if (msg.t === 'ready') markReady();
  else if (msg.t === 'failed') { markFailed(new Error(msg.error)); host?.done(JSON.stringify({ error: msg.error })); } else if (msg.t === 'job') host?.done(JSON.stringify(msg.report));
  else if (msg.t === 'api') { asked.get(msg.id)?.(msg.reply); asked.delete(msg.id); } else {
    doNet(msg.req).then((res) => send({ t: 'net', id: msg.id, res }), (e: unknown) => send({ t: 'net', id: msg.id, error: e instanceof Error ? e.message : String(e) }));
  }
};
worker.onerror = (e) => markFailed(new Error(e.message));

export async function ask(method: string, path: string, body?: unknown): Promise<ApiReply> {
  await ready;
  return new Promise((ok) => {
    const id = ++seq;
    asked.set(id, ok);
    send({ t: 'api', id, method, path, body });
  });
}

const connection = (navigator as Navigator & { connection?: EventTarget & { type?: string } }).connection;
const onWifi = (): boolean => connection?.type !== 'cellular';
// Some phones change networks without a word: looked at again by the clock and whenever the app is seen
let said = onWifi();
const network = (): void => { if (onWifi() !== said) send({ t: 'network', wifi: (said = onWifi()) }); };
connection?.addEventListener('change', network);
let touchedAt = 0;
/** Milliseconds since he last did something on the screen. */
export const sinceTouch = (): number => Date.now() - touchedAt;
const touched = (): void => { if (sinceTouch() > 250) { touchedAt = Date.now(); send({ t: 'touch' }); } };
if (!isJob) for (const e of ['pointerdown', 'touchmove', 'scroll', 'input', 'keydown']) addEventListener(e, touched, { passive: true, capture: true });
setInterval(network, 20_000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { network(); send({ t: 'awake' }); } });
send({ t: 'init', wifi: said, job: isJob });
