/** The name table of a shop without barcodes: made once, kept, and grown when the shop has new products. */
import type { StoreKey } from '../types';
import { buildNames, NameIndex, type NameTable } from '../catalog/match';
import { textAt } from '../catalog/pack';
import { catGet, catSet } from '../storage';
import type { Shelf } from './shelf';

export async function openNames(store: StoreKey, progress?: (share: number) => void): Promise<NameIndex> {
  const [text, num, kept] = await Promise.all([catGet<Shelf>(`shelf:${store}`), catGet<Shelf>(`price:${store}`), catGet<NameTable>(`names:${store}`)]);
  if (!text || !num) throw new Error(`${store}: no catalogue yet`);
  if (kept?.n === text.n) return new NameIndex(kept);
  const base = kept && kept.n < text.n ? kept : undefined;
  const from = base?.n ?? 0;
  const table = buildNames(text.n, (i) => ({ n: textAt(text.names, i), a: textAt(text.alts, i), g: text.brands[text.brandOf[i]], p: num.price[i] / 100 }), base, (i) => progress?.((i - from) / (text.n - from)));
  await catSet(`names:${store}`, table);
  return new NameIndex(table);
}
