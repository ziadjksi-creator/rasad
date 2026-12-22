import { algoliaInit, type Index } from './catalog/algolia';
import { NAHDI, UNITED } from './catalog/stores';
const post = async (u: string, init: any) => { const t = Date.now(); const r = await fetch(u, { ...init, signal: AbortSignal.timeout(40000) }); const x = await r.text(); return { s: r.status, x, ms: Date.now() - t }; };
const base = (a: Index) => `https://${a.app.toLowerCase()}-dsn.algolia.net/1/indexes`;
for (const filters of ['hidden_item:Regular', 'hidden_item:OOS']) {
  const q = await post(`${base(NAHDI)}/${NAHDI.index}/query`, algoliaInit(NAHDI, { query: '', hitsPerPage: 1000, page: 0, filters, attributesToRetrieve: ['sku', 'name'], attributesToHighlight: [] })); const hits = JSON.parse(q.x).hits as any[];
  const g = await post(`${base(NAHDI)}/*/objects`, algoliaInit(NAHDI, { requests: hits.map((h) => ({ indexName: 'prod_en_products', objectID: h.objectID, attributesToRetrieve: ['name', 'sku'] })) })); const r = JSON.parse(g.x).results as any[];
  console.log(filters, hits.length, 'objects', g.s, g.ms + 'ms', g.x.length, 'found', r.filter(Boolean).length, 'same sku', r.filter((x, i) => x && x.sku === hits[i].sku).length, JSON.stringify(r.slice(0, 2)), hits[0].name);
}
const q = await post(`${base(NAHDI)}/${NAHDI.index}/query`, algoliaInit(NAHDI, { query: '', hitsPerPage: 1, attributesToHighlight: [] })); const o = JSON.parse(q.x).hits[0]; console.log(Object.keys(o).join(' ')); console.log(JSON.stringify(o).slice(0, 3000));
const u = await post(`${base(UNITED)}/${UNITED.index}/query`, algoliaInit(UNITED, { query: '', hitsPerPage: 1, attributesToHighlight: [] })); const p = JSON.parse(u.x).hits[0]; console.log(Object.keys(p).join(' ')); console.log(JSON.stringify(p).slice(0, 2500));
