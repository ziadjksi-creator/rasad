import fs from 'node:fs';
import { Shop } from './catalog/http';
import { SOURCES, type Item } from './catalog/stores';
const only = (process.env.ONLY || '').split(',').filter(Boolean);
await Promise.all(Object.entries(SOURCES).filter(([k]) => !only.length || only.includes(k)).map(async ([k, s]) => {
  const t0 = Date.now();
  const all = new Map<string, Item>();
  const shop = new Shop(k, s!.parallel);
  let bytes = 0;
  try {
    const r = await s!.read({ shop, since: null, take: (l) => { for (const x of l) all.set(x.i, x); }, progress: () => undefined });
    const list = [...all.values()];
    const text = JSON.stringify(list);
    bytes = text.length;
    fs.writeFileSync(`out/${k}.dump`, text);
    const coded = list.filter((x) => x.b?.length).length;
    console.log(`\n## ${k}: ${list.length} of ${r.expected} expected, ${coded} with a barcode, ${list.filter((x) => x.x).length} out of stock, ${list.filter((x) => x.o).length} discounted | ${((Date.now() - t0) / 1000).toFixed(1)}s ${JSON.stringify(shop.stats)} | compact ${(bytes / 1e6).toFixed(1)}MB since=${r.since ?? ''}`);
    for (const x of list.slice(100, 103)) console.log('   ', JSON.stringify(x).slice(0, 420));
  } catch (e) { console.log(`\n## ${k} FAILED after ${((Date.now() - t0) / 1000).toFixed(1)}s with ${all.size}: ${e} ${JSON.stringify(shop.stats)}`); }
}));
