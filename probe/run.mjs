const UA = 'Rasad/2 (price comparison app; +https://github.com/ziadjksi-creator/rasad)';
const cut = (v, n = 70) => { const s = typeof v === 'string' ? v : JSON.stringify(v); return s === undefined ? 'undefined' : s.length > n ? s.slice(0, n) + '…' : s; };
const get = async (url, o = {}) => { const t = Date.now(); try { const r = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(30000), ...o, headers: { 'User-Agent': UA, 'Accept-Language': 'ar-sa', ...(o.headers || {}) } }); const text = await r.text(); return { s: r.status, ms: Date.now() - t, text, url: r.url, h: r.headers }; } catch (e) { return { s: 0, ms: Date.now() - t, text: String(e), url, h: new Headers() }; } };
const J = (r) => { try { return JSON.parse(r.text); } catch { return {}; } };
console.log('#### who may call from a web page (CORS)');
const O = { Origin: 'https://localhost' };
const LAB = 'https://api.lableb.com/v2/projects/salla_1945128061/indices/index/search/default?apikey=jaLzW7576005--A-8-Us-kWgIHki2sYR7YC1S';
for (const [n, u, o] of [
  ['lableb', LAB + '&q=*&limit=1', { headers: O }],
  ['care ucp', 'https://care-outlet.com/api/v1/ucp/catalog/search', { method: 'POST', headers: { ...O, 'Content-Type': 'application/json' }, body: '{"query":"dove"}' }],
  ['care ucp preflight', 'https://care-outlet.com/api/v1/ucp/catalog/search', { method: 'OPTIONS', headers: { ...O, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type,ucp-agent' } }],
  ['dar ucp', 'https://daralamirat.com.sa/_app/ucp/catalog/search', { method: 'POST', headers: { ...O, 'Content-Type': 'application/json' }, body: '{"query":"dove"}' }],
  ['whites list', 'https://www.whites.sa/api/client/list/?page=2', { headers: O }],
]) { const r = await get(u, o); console.log(n, r.s, 'allow-origin:', r.h.get('access-control-allow-origin'), 'headers:', r.h.get('access-control-allow-headers'), 'enc', r.h.get('content-encoding')); }
console.log('\n#### lableb: newest changes first?');
for (const q of ['sort=updated_at desc', 'sort=updated_at%20desc&filter=lang:ar', 'sort=created_at%20desc&filter=lang:ar', 'filter=lang:ar&filter=updated_at:[2026-12-22T00:00:00Z TO *]', 'filter=lang:ar AND is_available:true', 'filter=lang:ar&sort=id%20asc']) {
  const r = await get(`${LAB}&q=*&limit=100&${q}`); const R = J(r).response || {}; const u = (R.results || []).map((x) => x.updated_at);
  console.log(q, r.s, r.ms + 'ms', 'found', R.found_documents, 'first', u[0], 'last', u[u.length - 1], cut(R.errors || J(r).errors || '', 200));
}
const day = {}; let n = 0;
for (let s = 0; s < 27700; s += 2700) { const r = await get(`${LAB}&q=*&limit=100&filter=lang:ar&skip=${s}`); for (const x of J(r).response?.results || []) { const d = String(x.updated_at).slice(0, 10); day[d] = (day[d] || 0) + 1; n++; } }
console.log('updated_at days in a sample of', n, JSON.stringify(Object.fromEntries(Object.entries(day).sort().slice(-14))));
console.log('\n#### care: price ladder');
for (const [a, b] of [[0, 500], [500, 1000], [1000, 1500], [1500, 2000], [2000, 3000], [3000, 5000], [5000, 10000], [10000, 1e8]]) { const r = await get('https://care-outlet.com/api/v1/ucp/catalog/search', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ filters: { price: { min: a, max: b } }, pagination: { limit: 1 } }) }); console.log(a, b, r.s, r.ms + 'ms', J(r).pagination?.total_count); }
console.log('\n#### nahdi: which items are Saudi');
const AL = async (body) => J(await get('https://H9X4IH7M99-dsn.algolia.net/1/indexes/prod_ar_products/query', { method: 'POST', headers: { 'X-Algolia-Application-Id': 'H9X4IH7M99', 'X-Algolia-API-Key': '2bbce1340a1cab2ccebe0307b1310881', 'Content-Type': 'application/json' }, body: JSON.stringify(body) }));
for (const f of ['Hubstore', 'KSA DC', 'UAE DC', 'UAE WH']) { const d = await AL({ query: 'شامبو', hitsPerPage: 2, facetFilters: [`fulfilment_source:${f}`], attributesToHighlight: [] }); console.log(f, d.nbHits, (d.hits || []).map((h) => `${h.sku} ${h.name.slice(0, 40)} ${JSON.stringify(h.price).slice(0, 160)} hidden=${h.hidden_item} vis=${h.visibility_search} stock=${h.in_stock}`).join(' || ')); if (f === 'UAE DC') console.log(Object.keys(d.hits?.[0] || {}).join(',').slice(0, 1500)); }
for (const h of ['Regular', 'OOS']) { const d = await AL({ query: '', hitsPerPage: 0, facetFilters: [`hidden_item:${h}`], facets: ['fulfilment_source', 'global_filter'] }); console.log(h, d.nbHits, JSON.stringify(d.facets)); }
