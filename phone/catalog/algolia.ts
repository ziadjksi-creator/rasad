/**
 * Reads a whole Algolia index through the search-only key a shop's own web page uses. A search shows at most
 * the first 1,000 results, so the index is cut into price windows, each small enough to be read to its end.
 */
import { each, type Shop } from './http';

export interface Index { app: string; key: string; index: string }
interface Answer<T> { results?: { hits?: T[]; nbHits?: number; message?: string }[] }

const url = (a: Index, path: string): string => `https://${a.app.toLowerCase()}-dsn.algolia.net/1/indexes/${path}`;
export const algoliaInit = (a: Index, body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'X-Algolia-Application-Id': a.app, 'X-Algolia-API-Key': a.key, 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});
const params = (o: Record<string, unknown>): string =>
  Object.entries(o).map(([k, v]) => `${k}=${encodeURIComponent(typeof v === 'string' ? v : JSON.stringify(v))}`).join('&');

async function many<T>(shop: Shop, a: Index, list: Record<string, unknown>[]): Promise<{ hits: T[]; nbHits: number }[]> {
  const d = await shop.json<Answer<T>>(url(a, '*/queries'), algoliaInit(a, {
    requests: list.map((p) => ({ indexName: a.index, params: params({ query: '', attributesToHighlight: [], attributesToSnippet: [], analytics: false, ...p }) })),
  }), 40_000);
  return (d.results || []).map((r) => ({ hits: r.hits || [], nbHits: r.nbHits ?? 0 }));
}

interface Window { lo: number; hi: number; n: number }
const LADDER = [0, 5, 10, 15, 20, 25, 30, 35, 40, 50, 60, 70, 80, 100, 120, 150, 200, 300, 450, 700, 1200, 1e7];

export interface Plan { by: string; cap: number; fields: string[]; filters?: string; ladder?: number[] }
/** Windows of [lo, hi) holding at most `cap` products each. */
export async function windows(shop: Shop, a: Index, plan: Plan): Promise<Window[]> {
  const ladder = plan.ladder ?? LADDER;
  let open: Window[] = ladder.slice(0, -1).map((lo, i) => ({ lo, hi: ladder[i + 1], n: 0 }));
  const done: Window[] = [];
  for (let round = 0; open.length && round < 24; round++) {
    const groups = Array.from({ length: Math.ceil(open.length / 40) }, (_, i) => open.slice(i * 40, i * 40 + 40));
    await each(groups, 3, async (g) => {
      const got = await many(shop, a, g.map((w) => ({ hitsPerPage: 0, numericFilters: [`${plan.by}>=${w.lo}`, `${plan.by}<${w.hi}`], ...(plan.filters ? { filters: plan.filters } : {}) })));
      g.forEach((w, i) => (w.n = got[i]?.nbHits ?? 0));
    });
    const next: Window[] = [];
    for (const w of open) {
      if (!w.n) continue;
      // One single price can hold more than a window may show: nothing left to cut
      if (w.n <= plan.cap || w.hi - w.lo < 0.011) { done.push(w); continue; }
      const mid = w.hi > 1e6 ? Math.max(w.lo * 2, 1000) : Math.round(((w.lo + w.hi) / 2) * 100) / 100;
      next.push({ lo: w.lo, hi: mid, n: 0 }, { lo: mid, hi: w.hi, n: 0 });
    }
    open = next;
  }
  return [...done, ...open].sort((x, y) => x.lo - y.lo);
}

export async function readAll<T>(shop: Shop, a: Index, plan: Plan, take: (hits: T[]) => void, progress?: (share: number) => void): Promise<{ expected: number }> {
  const list = await windows(shop, a, plan);
  const pages = list.flatMap((w) => Array.from({ length: Math.max(1, Math.ceil(Math.min(w.n, plan.cap) / 1000)) }, (_, page) => ({ w, page, n: Math.min(1000, w.n - page * 1000) })));
  // Small windows travel together, about 2,000 products a request
  const loads: (typeof pages)[] = [];
  let size = Infinity;
  for (const p of pages) {
    if (size + p.n > 2000 || loads[loads.length - 1].length >= 12) {
      loads.push([]);
      size = 0;
    }
    loads[loads.length - 1].push(p);
    size += p.n;
  }
  let done = 0;
  await each(loads, shop.parallel, async (load) => {
    const got = await many<T>(shop, a, load.map(({ w, page }) => ({
      hitsPerPage: 1000, page, numericFilters: [`${plan.by}>=${w.lo}`, `${plan.by}<${w.hi}`], attributesToRetrieve: plan.fields, ...(plan.filters ? { filters: plan.filters } : {}),
    })));
    for (const g of got) take(g.hits);
    progress?.(++done / loads.length);
  });
  return { expected: list.reduce((s, w) => s + w.n, 0) };
}

/** For a key that may browse: the index from first to last, a thousand at a time. */
export async function browse<T>(shop: Shop, a: Index, fields: string[], take: (hits: T[]) => void, progress?: (share: number) => void): Promise<{ expected: number }> {
  let cursor: string | undefined;
  let expected = 0;
  let got = 0;
  do {
    const d: { hits?: T[]; cursor?: string; nbHits?: number } = await shop.json(url(a, `${a.index}/browse`), algoliaInit(a, cursor ? { cursor } : { params: params({ query: '', hitsPerPage: 1000, attributesToRetrieve: fields }) }), 40_000);
    if (d.nbHits) expected = d.nbHits;
    got += d.hits?.length ?? 0;
    take(d.hits || []);
    if (expected) progress?.(Math.min(1, got / expected));
    cursor = d.cursor;
  } while (cursor);
  return { expected: expected || got };
}

/** By number, for an index whose products are simply numbered. */
export async function objects<T>(shop: Shop, a: Index, ids: number[], fields: string[]): Promise<T[]> {
  const d = await shop.json<{ results?: (T | null)[] }>(url(a, '*/objects'), algoliaInit(a, {
    requests: ids.map((id) => ({ indexName: a.index, objectID: String(id), attributesToRetrieve: fields })),
  }), 40_000);
  return (d.results || []).filter((x): x is T => Boolean(x));
}
/** Products by number, a thousand a request; what the index no longer has comes back as null. */
export async function byNumber<T>(shop: Shop, a: Index, ids: string[], fields: string[], take: (ids: string[], got: (T | null)[], from: number) => void, progress?: (share: number) => void): Promise<void> {
  const parts = Array.from({ length: Math.ceil(ids.length / 1000) }, (_, i) => i * 1000);
  let done = 0;
  await each(parts, shop.parallel, async (from) => {
    const part = ids.slice(from, from + 1000);
    const d = await shop.json<{ results?: (T | null)[] }>(url(a, '*/objects'), algoliaInit(a, { requests: part.map((objectID) => ({ indexName: a.index, objectID, attributesToRetrieve: fields })) }), 40_000);
    if (d.results?.length !== part.length) throw new Error(`${shop.name}: asked for ${part.length}, got ${d.results?.length ?? 0}`);
    take(part, d.results, from);
    progress?.(++done / parts.length);
  });
}
