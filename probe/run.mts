import { Shop, each } from './catalog/http';
import { algoliaInit, type Index } from './catalog/algolia';
import { NAHDI, WHITES, UNITED, LEMON, BOOTS, CARE, ucpInit, AGENT } from './catalog/stores';
const NICE: Index = { app: 'E49BSRDT7I', key: 'cd880ab2b70d0c7d0dc6c334a106ccde', index: 'prod_products_data_web_replica' };
const O = { Origin: 'https://localhost' };
const post = async (u: string, init: any) => { const t = Date.now(); const r = await fetch(u, { ...init, headers: { ...init.headers, ...O }, signal: AbortSignal.timeout(40000) }); const x = await r.text(); return { s: r.status, x, ms: Date.now() - t, cors: r.headers.get('access-control-allow-origin') }; };
const P: Record<string, string[]> = { nahdi: ['price.SAR.default', 'hidden_item'], united: ['price.SAR.default', 'in_stock'], lemon: ['price_SAR', 'special_SAR'], boots: ['final_price', 'original_price', 'in_stock'], whites: ['price', 'sale_price'], niceone: ['price', 'actualPrice', 'tax_class_id'] };
for (const [k, a] of Object.entries({ nahdi: NAHDI, united: UNITED, lemon: LEMON, boots: BOOTS, whites: WHITES, niceone: NICE })) {
  const base = `https://${a.app.toLowerCase()}-dsn.algolia.net/1/indexes`;
  try {
    const q = await post(`${base}/${a.index}/query`, algoliaInit(a, { query: '', hitsPerPage: 1000, attributesToRetrieve: ['sku', 'product_id', 'id'], attributesToHighlight: [] }));
    const hits = JSON.parse(q.x).hits as any[]; console.log(`\n${k}: query ${q.s} cors=${q.cors} ${q.ms}ms hits ${hits?.length}`, JSON.stringify(hits?.slice(0, 2)), q.s !== 200 ? q.x.slice(0, 200) : '');
    const ids = hits.map((h) => h.objectID);
    const g = await post(`${base}/*/objects`, algoliaInit(a, { requests: ids.map((objectID) => ({ indexName: a.index, objectID, attributesToRetrieve: P[k] })) }));
    let n = 0; let first: any; try { const r = JSON.parse(g.x).results; n = r.filter(Boolean).length; first = r.slice(0, 2); } catch {}
    console.log(`   objects ${g.s} cors=${g.cors} ${g.ms}ms ${g.x.length} bytes, ${n} of ${ids.length}`, JSON.stringify(first ?? g.x.slice(0, 200)));
  } catch (e) { console.log(k, 'failed', String(e)); }
}
const wk = await fetch('https://care-outlet.com/.well-known/ucp', { headers: O }).then(async (r) => ({ s: r.status, x: await r.text(), c: r.headers.get('access-control-allow-origin') })); console.log('\ncare well-known', wk.s, wk.c, wk.x.slice(0, 2500));
const s = await post(CARE, ucpInit({ pagination: { limit: 5 } })); console.log('care search', s.s, s.cors, s.ms, s.x.slice(0, 900));
let ids: string[] = []; try { const d = JSON.parse(s.x); ids = d.products.flatMap((p: any) => p.variants.map((v: any) => v.id)); const pid = d.products.map((p: any) => p.id);
  for (const [u, b] of [['https://care-outlet.com/api/v1/ucp/catalog/lookup', { ids: pid }], ['https://care-outlet.com/api/v1/ucp/catalog/lookup', { ids }], ['https://care-outlet.com/api/v1/ucp/catalog/product', { id: pid[0] }], [CARE, { query: d.products[0].variants[0].sku, pagination: { limit: 3 } }]] as [string, any][]) { const r = await post(u, ucpInit(b)); console.log('care', u.split('/').pop(), JSON.stringify(b).slice(0, 120), r.s, r.ms + 'ms', r.x.slice(0, 500)); }
} catch (e) { console.log(String(e)); }
const dar = await fetch('https://api.lableb.com/v2/projects/salla_1945128061/indices/index/search/default?apikey=jaLzW7576005--A-8-Us-kWgIHki2sYR7YC1S&q=*&limit=3&filter=lang:ar&sort=updated_at%20desc', { headers: O }).then(async (r) => ({ s: r.status, c: r.headers.get('access-control-allow-origin'), x: await r.text() })); console.log('\ndar', dar.s, dar.c, dar.x.slice(0, 200));
