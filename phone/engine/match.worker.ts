/** Finds products by name in one shop, away from everything else: a phone has cores to spare for this. */
import type { StoreKey } from '../types';
import { SHOW, type NameIndex } from '../catalog/match';
import { openNames } from './names';

export interface Job { i: number; titles: string[]; price: number; since: number }
export interface Hit { i: number; at: number[]; sure: number[] }
export type ToMatcher = { t: 'open'; store: StoreKey } | { t: 'ask'; jobs: Job[] };
export type FromMatcher = { t: 'opening'; share: number } | { t: 'ready'; n: number } | { t: 'got'; hits: Hit[] } | { t: 'failed'; error: string };

const post = (m: FromMatcher): void => (self as unknown as Worker).postMessage(m);
let index: NameIndex | null = null;
const match = (ix: NameIndex, j: Job): Hit => {
  const found = ix.candidates(j.titles, 4, j.price, j.since).filter((x) => x.p >= SHOW);
  return { i: j.i, at: found.map((x) => x.at), sure: found.map((x) => Math.floor(x.p * 100)) };
};
self.onmessage = async (ev: MessageEvent<ToMatcher>) => {
  try {
    if (ev.data.t === 'open') {
      index = await openNames(ev.data.store, (share) => post({ t: 'opening', share }));
      post({ t: 'ready', n: index.t.n });
    } else post({ t: 'got', hits: ev.data.jobs.map((j) => match(index!, j)) });
  } catch (e) {
    post({ t: 'failed', error: e instanceof Error ? e.message : String(e) });
  }
};
