import { algoliaInit, type Index } from './catalog/algolia';
import { WHITES, BOOTS } from './catalog/stores';
const NICE: Index = { app: 'E49BSRDT7I', key: 'cd880ab2b70d0c7d0dc6c334a106ccde', index: 'prod_products_data_web_replica' };
const post = async (u: string, init: any) => { const t = Date.now(); const r = await fetch(u, { ...init, signal: AbortSignal.timeout(40000) }); const x = await r.text(); return { s: r.status, x, ms: Date.now() - t }; };
const base = (a: Index) => `https://${a.app.toLowerCase()}-dsn.algolia.net/1/indexes`;
for (const [k, a, codes, f] of [['whites', WHITES, ['3610340673801', '4005900371553', '8901526652945'], 'gtin'], ['boots', BOOTS, ['5000167005660', '3282770100617'], 'attr_aims_barcode'], ['nice', NICE, ['3610340673801', '4005900371553', '3337875597227'], 'isbn']] as [string, Index, string[], string][]) {
  const any = JSON.parse((await post(`${base(a)}/${a.index}/query`, algoliaInit(a, { query: '', hitsPerPage: 3, page: 7, attributesToRetrieve: [f, 'barcodes'], attributesToHighlight: [] }))).x).hits.map((h: any) => String(h[f] || '').split(',')[0]);
  for (const q of [...codes, ...any]) { const r = await post(`${base(a)}/${a.index}/query`, algoliaInit(a, { query: q, hitsPerPage: 3, attributesToRetrieve: [f, 'barcodes', 'title', 'ar.name', 'price', 'final_price'], attributesToHighlight: [], typoTolerance: false })); const d = JSON.parse(r.x); console.log(k, q, r.s, r.ms + 'ms', d.nbHits, JSON.stringify(d.hits?.[0] ?? d.message ?? '').slice(0, 220)); }
}
