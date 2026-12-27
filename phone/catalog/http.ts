/**
 * One polite client per shop. The pace follows how fast the shop answers (the AutoThrottle rule of Scrapy,
 * BSD-3), and slows down when the shop says so (the block back-off of Scrapling, BSD-3): Retry-After is
 * obeyed, a refusal is final.
 */
export class Refused extends Error {}
export class Stopped extends Error {}

export interface Stats { requests: number; bytes: number; retries: number; waited: number }
const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** `Retry-After` is a number of seconds, or a date. */
export function retryAfter(value: string | null | undefined, now = Date.now()): number | null {
  if (!value) return null;
  const s = Number(value);
  if (Number.isFinite(s)) return Math.max(0, s * 1000);
  const at = Date.parse(value);
  return Number.isNaN(at) ? null : Math.max(0, at - now);
}

export class Shop {
  readonly stats: Stats = { requests: 0, bytes: 0, retries: 0, waited: 0 };
  private delay: number;
  private nextAt = 0;
  private busy = 0;
  private waiting: (() => void)[] = [];

  constructor(readonly name: string, readonly parallel = 3, private readonly signal?: AbortSignal, startDelay = 60, private readonly maxDelay = 30_000, private readonly tries = 5, private readonly before?: () => Promise<void>) {
    this.delay = startDelay;
  }

  /** After each answer: aim for `parallel` requests in flight, never faster after a bad answer. */
  private learn(latency: number, ok: boolean, asked: number | null): void {
    const target = latency / this.parallel;
    let next = Math.max(target, (this.delay + target) / 2);
    if (!ok) next = Math.max(next, asked ?? this.delay * 2, this.delay);
    this.delay = Math.min(next, this.maxDelay);
    if (asked !== null) this.nextAt = Math.max(this.nextAt, Date.now() + Math.min(asked, 120_000));
  }

  private async slot(): Promise<void> {
    if (this.busy >= this.parallel) await new Promise<void>((r) => this.waiting.push(r));
    else this.busy++;
    const wait = Math.max(0, this.nextAt - Date.now());
    this.nextAt = Math.max(this.nextAt, Date.now()) + this.delay;
    if (wait) {
      this.stats.waited += wait;
      await pause(wait);
    }
  }
  private free(): void {
    const next = this.waiting.shift();
    if (next) next();
    else this.busy--;
  }

  /** "Stop" is obeyed at once: whatever is on its way or being waited for is left behind. */
  text(url: string, init: RequestInit = {}, timeout = 25_000): Promise<string> {
    const { signal } = this;
    if (!signal) return this.asking(url, init, timeout);
    return new Promise((ok, no) => {
      const stop = (): void => no(new Stopped('stopped'));
      if (signal.aborted) return stop();
      signal.addEventListener('abort', stop, { once: true });
      this.asking(url, init, timeout).then(ok, no).finally(() => signal.removeEventListener('abort', stop));
    });
  }
  private async asking(url: string, init: RequestInit, timeout: number): Promise<string> {
    for (let attempt = 0; ; attempt++) {
      if (this.signal?.aborted) throw new Stopped('stopped');
      await this.before?.();
      await this.slot();
      const t0 = Date.now();
      let bad: string;
      let asked: number | null = null;
      try {
        if (this.signal?.aborted) throw new Stopped('stopped');
        const r = await fetch(url, { ...init, signal: AbortSignal.timeout(timeout) });
        this.stats.requests++;
        if (r.ok) {
          const body = await r.text();
          this.stats.bytes += body.length;
          this.learn(Date.now() - t0, true, null);
          return body;
        }
        // The shop does not want this asked: no second try, no other way in
        if (r.status === 401 || r.status === 403) throw new Refused(`${this.name}: HTTP ${r.status}`);
        if (r.status === 400 || r.status === 404) throw new Refused(`${this.name}: HTTP ${r.status} ${(await r.text().catch(() => '')).slice(0, 120)}`);
        asked = retryAfter(r.headers?.get?.('retry-after'));
        bad = `HTTP ${r.status}`;
        this.learn(Date.now() - t0, false, asked);
      } catch (e) {
        if (e instanceof Refused || e instanceof Stopped) throw e;
        bad = e instanceof Error ? e.message : String(e);
        this.learn(Date.now() - t0, false, null);
      } finally {
        this.free();
      }
      if (attempt + 1 >= this.tries) throw new Error(`${this.name}: ${bad}`);
      this.stats.retries++;
      // Exponential back-off with jitter, on top of the pace above
      if (asked === null) await pause(Math.min(20_000, 600 * 2 ** attempt) * (0.6 + Math.random() * 0.8));
    }
  }
  async json<T>(url: string, init?: RequestInit, timeout?: number): Promise<T> {
    return JSON.parse(await this.text(url, init, timeout)) as T;
  }
}

/** Runs `job` over the list, at most `n` at a time. */
export async function each<T>(list: T[], n: number, job: (x: T, i: number) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => {
    while (next < list.length) {
      const i = next++;
      await job(list[i], i);
    }
  }));
}
