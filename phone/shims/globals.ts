/** Just enough of Node for the AI Studio server file to run inside a Web Worker. */
const g = globalThis as unknown as Record<string, any>;
g.process ??= {};
Object.assign(g.process, {
  env: { NODE_ENV: 'production', ...(g.process.env || {}) },
  cwd: () => '/app',
  exit: (code?: number) => console.error('server asked to exit', code),
  on: () => g.process,
  platform: 'android',
  uptime: () => performance.now() / 1000,
});
g.global ??= g;

/** Set by the worker: false while the phone is on mobile data. */
export const network = { onWifi: true };

// Unattended periodic refreshes (long timers) wait for Wi-Fi so they never burn the data plan
const LONG = 5 * 60 * 1000;
const realSetTimeout = globalThis.setTimeout.bind(globalThis);
g.setTimeout = (fn: (...a: unknown[]) => void, ms = 0, ...args: unknown[]) => {
  if (ms < LONG || typeof fn !== 'function') return realSetTimeout(fn, ms, ...args);
  let id: any;
  const fire = (): void => {
    if (network.onWifi) fn(...args);
    else timers.set(id, realSetTimeout(fire, 60_000));
  };
  id = realSetTimeout(fire, ms);
  return id;
};
const timers = new Map<unknown, any>();
const realClear = globalThis.clearTimeout.bind(globalThis);
g.clearTimeout = (id: any) => {
  realClear(id);
  if (timers.has(id)) realClear(timers.get(id));
  timers.delete(id);
};
