const UA = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36';
const cut = (v, n = 70) => { const s = typeof v === 'string' ? v : JSON.stringify(v); return s === undefined ? 'undefined' : s.length > n ? s.slice(0, n) + '…' : s; };
const get = async (url, o = {}) => {
  const t = Date.now();
  try {
    const r = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(30000), ...o, headers: { 'User-Agent': UA, 'Accept-Language': 'ar-sa', ...(o.headers || {}) } });
    const text = await r.text();
    return { s: r.status, ms: Date.now() - t, text, url: r.url, h: r.headers };
  } catch (e) { return { s: 0, ms: Date.now() - t, text: String(e), url, h: new Headers() }; }
};
const show = (r, n = 1500) => console.log(`-> ${r.s} ${r.ms}ms ${r.text.length}b ${r.h.get('content-type')} ${r.url}\n${r.text.slice(0, n)}`);
const algolia = async (app, key, index, body) => { const r = await get(`https://${app}-dsn.algolia.net/1/indexes/${index}/query`, { method: 'POST', headers: { 'X-Algolia-Application-Id': app, 'X-Algolia-API-Key': key, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); try { return { ...r, d: JSON.parse(r.text) }; } catch { return { ...r, d: {} }; } };
console.log('######## DAR agents'); 
show(await get('https://daralamirat.com.sa/agents.md'), 7000);
show(await get('https://daralamirat.com.sa/.well-known/ucp'), 3500);
const rpc = (u, method, params, id = 1, h = {}) => get(u, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...h }, body: JSON.stringify({ jsonrpc: '2.0', id, method, params }) });
show(await rpc('https://daralamirat.com.sa/_app/ucp/mcp', 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'rasad', version: '2' } }), 1500);
show(await rpc('https://daralamirat.com.sa/_app/ucp/mcp', 'tools/list', {}, 2), 6000);
console.log('\n######## CARE');
show(await get('https://care-outlet.com/.well-known/ucp'), 3500);
show(await get('https://care-outlet.com/agents.md'), 3000);
show(await get('https://care-outlet.com/llms.txt'), 1500);
show(await get('https://care-outlet.com/sitemap.xml'), 1200);
for (const u of ['https://care-outlet.com/products?page=1', 'https://care-outlet.com/products?page=2']) { const r = await get(u); console.log(u, r.s, r.ms, r.text.length, 'cards', (r.text.match(/product-card-title/g) || []).length, 'last page', [...r.text.matchAll(/[?&]page=(\d+)/g)].map((m) => +m[1]).sort((a, b) => b - a)[0]); }
console.log('\n######## SEPHORA');
const sm = await get('https://www.sephora.me/sitemap.xml'); show(sm, 2500);
for (const u of ['https://www.sephora.me/sa-ar', 'https://www.sephora.me/sa-en']) { const r = await get(u); console.log(u, r.s, r.ms, r.text.length, [...r.h.entries()].map(([k, v]) => k + '=' + v.slice(0, 40)).join('; ').slice(0, 700)); console.log('scripts:', [...r.text.matchAll(/<script[^>]+src="([^"]+)"/g)].map((m) => m[1]).slice(0, 12).join(' | ').slice(0, 900)); console.log('hints:', ['algolia', '__NEXT_DATA__', '__NUXT__', 'demandware', 'self.__next_f', 'application/ld+json', 'constructor', 'bloomreach', 'gtin'].filter((x) => r.text.includes(x)).join(',')); }
console.log('\n######## LABLEB fields');
const L = 'https://api.lableb.com/v2/projects/salla_1945128061/indices/index/search/default?apikey=jaLzW7576005--A-8-Us-kWgIHki2sYR7YC1S';
for (const q of ['q=*&limit=100&fl=id,name,price', 'q=*&limit=100&fields=id,name,price', 'q=*&limit=100&filter=lang:ar', 'q=*&limit=100&lang=ar', 'q=*&limit=100&filter=lang:ar&skip=27000', 'q=*&limit=100&filter=lang:ar&skip=5000']) { const r = await get(L + '&' + q, { headers: { Accept: 'application/json' } }); let d = {}; try { d = JSON.parse(r.text); } catch {} const R = d.response || {}; console.log(q, r.s, r.ms + 'ms', 'found', R.found_documents, 'got', R.results?.length, 'bytes', r.text.length, 'fields', Object.keys(R.results?.[0] || {}).length, 'langs', [...new Set((R.results || []).map((x) => x.lang))].join('/'), 'enc', r.h.get('content-encoding'), cut(R.errors || d.errors || '', 160)); }
console.log('\n######## NAHDI facets');
const N = ['H9X4IH7M99', '2bbce1340a1cab2ccebe0307b1310881', 'prod_ar_products'];
{ const r = await algolia(...N, { query: '', hitsPerPage: 1, facets: ['*'], maxValuesPerFacet: 4, attributesToHighlight: [] });
  for (const [k, v] of Object.entries(r.d.facets || {})) console.log('  ', k, cut(v, 150), cut(r.d.facets_stats?.[k] || '', 90)); }
for (const f of ['price.SAR.default>=0', 'price.SAR.default<20', 'sku>0', 'in_stock=1']) { const r = await algolia(...N, { query: '', hitsPerPage: 1, numericFilters: [f], attributesToHighlight: [] }); console.log(f, r.d.nbHits, r.d.message || ''); }
