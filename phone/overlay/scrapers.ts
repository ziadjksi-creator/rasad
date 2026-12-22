import * as upstream from 'studio:scrapers';
import type { ProductItem, ProductPriceRecord, StoreKey, StorePriceResult } from '../../upstream/src/types';
import { STORE_KEYS } from '../../upstream/src/types';
import { recordPrices } from '../history';
import * as live from '../live';
import { withoutRejected } from '../rejects';
import { barcodeEngines, warmNice } from './barcode';
import { scrapeDawaa, scrapeUnited, scrapeWhites } from '../../upstream/server/pharmacies';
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
  const asked = new Map<StoreKey, Promise<StorePriceResult | null>>(); // a store asked for its name too is asked once
  const byBarcode = (store: StoreKey): Promise<StorePriceResult | null> => {
    if (!asked.has(store)) asked.set(store, hasBarcode ? (barcodeEngines[store]?.(product.id) ?? Promise.resolve(null)).catch(() => null) : Promise.resolve(null));
    return asked.get(store)!;
  };
  // United has no barcodes: it is searched by what the other shops call this very barcode
  const title = (r?: StorePriceResult | null): string[] => (r?.found && r.matchMethod === 'barcode' && r.title ? [r.title] : []);
  const whites = stores.includes('whites') ? scrapeWhites(product) : null;
  const titles = async (): Promise<string[]> => {
    const saved = STORE_KEYS.flatMap((s) => title(existing?.stores?.[s]));
    return saved.length > 1 ? saved : (await Promise.all([whites, byBarcode('daralamirat'), byBarcode('niceone')])).flatMap(title);
  };
  const fresh = await Promise.all(
    stores.map(async (store) => {
      if (store === 'whites' || store === 'dawaa' || store === 'united') {
        const named = Object.values(existing?.stores ?? {}).find((x) => x?.found && x.title && x.store !== 'dawaa')?.title;
        const job = store === 'whites' ? whites! : store === 'united' ? scrapeUnited(product, titles()) : scrapeDawaa(product, named ?? undefined);
        let r = withoutRejected(product.id, await job);
        const before = existing?.stores?.[store];
        if (r.matchMethod === 'error' && before?.found) r = before; // a failed request does not wipe a known price
        live.arrived(product.id, r);
        return [store, r] as const;
      }
      const hit = await byBarcode(store);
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
  await warmNice();
  if (onWifi) await upstream.warmScraperConfig();
}
