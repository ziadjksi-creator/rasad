import * as upstream from 'studio:scrapers';
import type { ProductItem, ProductPriceRecord, StoreKey, StorePriceResult } from '../../upstream/src/types';
import { STORE_KEYS } from '../../upstream/src/types';
import { recordPrices } from '../history';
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
  const hits: Partial<Record<StoreKey, StorePriceResult>> = {};
  if (/^\d{8,14}$/.test(product.id)) {
    await Promise.all(
      stores.map(async (store) => {
        const hit = await barcodeEngines[store]?.(product.id).catch(() => null);
        if (hit) hits[store] = hit;
      })
    );
  }
  const rest = stores.filter((s) => !hits[s]);
  const record = rest.length > 0 ? await upstream.scrapeProductAllStores(product, rest, existing) : existing;
  const done = upstream.buildProductRecord(product.id, { ...(record?.stores as object), ...hits } as Record<StoreKey, StorePriceResult>);
  recordPrices(product, existing, done);
  return done;
}
