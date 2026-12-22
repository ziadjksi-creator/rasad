import * as upstream from 'studio:scrapers';
import type { ProductItem, ProductPriceRecord, StoreKey, StorePriceResult } from '../../upstream/src/types';
import { STORE_KEYS } from '../../upstream/src/types';
import { recordPrices } from '../history';
import * as live from '../live';
import { withoutRejected } from '../rejects';
import { barcodeEngines } from './barcode';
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
  const fresh = await Promise.all(
    stores.map(async (store) => {
      const hit = hasBarcode ? await barcodeEngines[store]?.(product.id).catch(() => null) : null;
      const r = withoutRejected(product.id, hit ?? (await upstream.scrapeProductAllStores(product, [store], existing)).stores[store]);
      live.arrived(product.id, r);
      return [store, r] as const;
    })
  );
  const done = upstream.buildProductRecord(product.id, { ...(existing?.stores as object), ...Object.fromEntries(fresh) } as Record<StoreKey, StorePriceResult>);
  recordPrices(product, existing, done);
  return done;
}

/** Load ahead what the first lookup would otherwise wait for. Dar Al Amirat's sitemap is big: Wi-Fi only. */
export async function warm(onWifi: boolean): Promise<void> {
  await Promise.allSettled([barcodeEngines.niceone?.('00000000'), onWifi ? upstream.warmScraperConfig() : undefined]);
}
