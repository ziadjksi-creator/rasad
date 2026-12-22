/** The part of Express the server uses, answered in-process instead of over HTTP. */
type Next = (err?: unknown) => void;
type Handler = (req: any, res: any, next: Next) => unknown;
interface Route { method: string; re: RegExp; keys: string[]; handlers: Handler[] }

const routes: Route[] = [];
let onListen: (() => void) | null = null;
let listening: () => void;
export const ready = new Promise<void>((r) => (listening = r));
/** Runs the server's own start-up work (first scan); the worker holds it back on mobile data. */
export function runStartup(): void {
  const fn = onListen;
  onListen = null;
  fn?.();
}

function add(method: string, path: unknown, handlers: Handler[]): void {
  if (typeof path !== 'string' || path === '*') return; // static files / SPA fallback: not needed here
  const keys: string[] = [];
  const re = new RegExp(`^${path.replace(/[.+]/g, '\\$&').replace(/:(\w+)/g, (_, k) => (keys.push(k), '([^/]+)')).replace(/\*/g, '.*')}/?$`);
  routes.push({ method, re, keys, handlers: handlers.flat() });
}
function makeRouter(prefix = '') {
  const on = (m: string) => (p: unknown, ...h: Handler[]) => {
    add(m, typeof p === 'string' ? prefix + p : p, h);
    return api;
  };
  const api: any = {
    get: on('GET'), post: on('POST'), put: on('PUT'), patch: on('PATCH'), delete: on('DELETE'), all: on('ALL'),
    use: () => api, set: () => api, disable: () => api, enable: () => api,
    listen: (...args: unknown[]) => {
      onListen = (args.find((a) => typeof a === 'function') as () => void) || null;
      setTimeout(listening, 0);
      return { close() {}, on() {} };
    },
  };
  return api;
}
const express: any = () => makeRouter();
const passThrough = () => (_q: unknown, _s: unknown, next: Next) => next();
Object.assign(express, { json: passThrough, text: passThrough, raw: passThrough, urlencoded: passThrough, static: passThrough, Router: () => makeRouter() });
export default express;
export const { json, text, raw, urlencoded, Router } = express;

export interface Reply { status: number; type: string; text: string }

export function handle(method: string, fullPath: string, body: unknown): Promise<Reply> {
  const url = new URL(fullPath, 'https://app.local');
  const route = routes.find((r) => (r.method === method || r.method === 'ALL') && r.re.test(url.pathname));
  const fail = (status: number, error: string): Reply => ({ status, type: 'application/json', text: JSON.stringify({ error }) });
  if (!route) return Promise.resolve(fail(404, 'Not found'));
  return new Promise((resolve) => {
    let status = 200;
    let sent = '';
    const headers: Record<string, string> = {};
    const end = (chunk?: unknown): void => {
      if (chunk !== undefined && typeof chunk !== 'function') sent += String(chunk);
      resolve({ status, type: headers['content-type'] || 'text/plain', text: sent });
    };
    const res: any = {
      headersSent: false, locals: {},
      status: (c: number) => ((status = c), res),
      setHeader: (k: string, v: unknown) => ((headers[k.toLowerCase()] = String(v)), res),
      getHeader: (k: string) => headers[k.toLowerCase()],
      flushHeaders() {}, on: () => res, once: () => res,
      write: (c: unknown) => ((sent += String(c)), true),
      end,
      json: (v: unknown) => (res.setHeader('content-type', 'application/json'), end(JSON.stringify(v))),
      send: (v: unknown) => (typeof v === 'object' && v ? res.json(v) : end(v ?? '')),
      sendStatus: (c: number) => ((status = c), end('')),
    };
    res.set = res.header = res.setHeader;
    res.type = (t: string) => res.setHeader('content-type', t);
    const m = route.re.exec(url.pathname)!;
    const req: any = {
      method, path: url.pathname, url: fullPath, originalUrl: fullPath, body: body ?? {}, headers: {}, ip: '127.0.0.1',
      query: Object.fromEntries(url.searchParams),
      params: Object.fromEntries(route.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])])),
      on: () => req, get: () => undefined, header: () => undefined,
    };
    const run = async (i: number, err?: unknown): Promise<void> => {
      if (err) throw err;
      await route.handlers[i]?.(req, res, (e) => void run(i + 1, e).catch(oops));
    };
    const oops = (e: unknown): void => resolve(fail(500, e instanceof Error ? e.message : 'خطأ داخلي'));
    run(0).catch(oops);
  });
}
