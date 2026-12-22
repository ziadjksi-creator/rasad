import * as upstream from 'studio:scrapers';
import type { ProductItem, ProductPriceRecord, StoreKey, StorePriceResult } from '../../upstream/src/types';
import { STORE_KEYS } from '../../upstream/src/types';
import { recordPrices } from '../history';
import * as live from '../live';
import { barcodeEngines } from './barcode';
import { nahdiEnabled, smartNahdi, warmNahdi } from './nahdi';
export * from 'studio:scrapers';

/**
 * Ask the stores that can be searched by exact barcode first; only what they do not have goes
 * through the AI Studio engines (which match by name).
 */
export async function scrapeProductAllStores(
  product: ProductItem,
  stores: StoreKey[] = STORE_KEYS,
  existing?: ProductPriceRecord
): Promise<ProductPriceRecord> {
  live.pending(product.id, stores);
  const hasBarcode = /^\d{8,14}$/.test(product.id);
  // Every store runs on its own, start to finish: a slow one never holds back the others' prices
  const asked = new Map<StoreKey, Promise<StorePriceResult | null>>(); // shared: a store is asked once
  const byBarcode = (store: StoreKey): Promise<StorePriceResult | null> => {
    if (!asked.has(store)) asked.set(store, hasBarcode ? (barcodeEngines[store]?.(product.id) ?? Promise.resolve(null)).catch(() => null) : Promise.resolve(null));
    return asked.get(store)!;
  };
  const ask = async (store: StoreKey): Promise<StorePriceResult> =>
    (await byBarcode(store)) ?? (await upstream.scrapeProductAllStores(product, [store], existing)).stores[store];
  const smart = nahdiEnabled() && stores.includes('nahdi');
  const others = stores.filter((s) => !(smart && s === 'nahdi')).map((store) => [store, ask(store)] as const);
  const jobs: (readonly [StoreKey, Promise<StorePriceResult>])[] = [...others];
  if (smart) {
    const title = (r?: StorePriceResult | null): string[] => (r?.found && r.matchMethod === 'barcode' && r.title ? [r.title] : []);
    const saved = STORE_KEYS.filter((s) => s !== 'nahdi').flatMap((s) => title(existing?.stores?.[s]));
    const early = saved.length > 1 ? Promise.resolve(saved)
      : Promise.all([byBarcode('daralamirat'), byBarcode('niceone')]).then((r) => [...saved, ...r.flatMap(title)]);
    const late = Promise.all(others.map(([, p]) => p.catch(() => null))).then((r) => r.flatMap(title));
    jobs.push(['nahdi', smartNahdi(product, early, late)]);
  }
  const fresh = await Promise.all(
    jobs.map(async ([store, job]) => {
      const r = await job;
      // A failed request does not wipe a price we already had
      const kept = !r.found && r.matchMethod === 'error' && existing?.stores?.[store]?.found ? existing.stores[store] : r;
      live.arrived(product.id, kept);
      return [store, kept] as const;
    })
  );
  const done = upstream.buildProductRecord(product.id, { ...(existing?.stores as object), ...Object.fromEntries(fresh) } as Record<StoreKey, StorePriceResult>);
  recordPrices(product, existing, done);
  return done;
}

/** Load ahead what the first lookup would otherwise wait for. Dar Al Amirat's sitemap is big: Wi-Fi only. */
export async function warm(onWifi: boolean): Promise<void> {
  // One after the other: together they crowd a phone's connection and the first one times out
  await barcodeEngines.niceone?.('00000000').catch(() => null);
  await warmNahdi().catch(() => undefined);
  if (onWifi) await upstream.warmScraperConfig().catch(() => undefined);
}
