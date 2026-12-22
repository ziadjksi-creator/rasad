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


const PROFILE = 'https://raw.githubusercontent.com/ziadjksi-creator/rasad/main/README.md';
const H = { 'UCP-Agent': `profile="${PROFILE}"`, 'User-Agent': 'Rasad/2 (price comparison app; +https://github.com/ziadjksi-creator/rasad)' };
const D = 'https://daralamirat.com.sa/_app/ucp/mcp';
const meta = { 'ucp-agent': { profile: PROFILE, version: '2026-08-25' } };
const tool = async (name, catalog) => { const r = await get(D, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...H }, body: JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name, arguments: { catalog, meta } } }) }); console.log(`\n== ${name} ${JSON.stringify(catalog).slice(0, 160)} -> ${r.s} ${r.ms}ms ${r.text.length}b enc=${r.h.get('content-encoding')} retry=${r.h.get('retry-after')} rl=${[...r.h.keys()].filter((k) => /rate/.test(k)).map((k) => k + '=' + r.h.get(k)).join(',')}`); return r; };
for (const a of [{ query: '3610340673801' }, { pagination: { limit: 50 } }]) { const r = await tool('search_catalog', a); console.log(r.text.slice(0, 3000)); console.log('TAIL', r.text.slice(-500)); }
for (const [n, h] of [['REST search', { query: '3610340673801' }], ['REST list', { pagination: { limit: 50 } }]]) { const r = await get('https://daralamirat.com.sa/_app/ucp/catalog/search', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...H }, body: JSON.stringify(h) }); console.log('\n==', n); show(r, 1500); }
console.log('\n######## CARE filters');
const C = 'https://care-outlet.com/api/v1/ucp';
const care = async (b) => { const r = await get(C + '/catalog/search', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...H }, body: JSON.stringify(b) }); let d = {}; try { d = JSON.parse(r.text); } catch {} console.log(JSON.stringify(b).slice(0, 170), '->', r.s, r.ms + 'ms', r.text.length + 'b', 'products', d.products?.length, 'pagination', JSON.stringify(d.pagination || {}).slice(0, 200), JSON.stringify(d.messages || '').slice(0, 200)); return d; };
await care({ filters: { price: { min: 0, max: 100000000 } }, pagination: { limit: 100 } });
await care({ filters: { price: { min: 1000, max: 1100 } }, pagination: { limit: 100 } });
await care({ filters: { categories: ['393130'] }, pagination: { limit: 100 } });
await care({ query: ' ', pagination: { limit: 100 } });
{ let d = await care({ filters: { price: { min: 1000, max: 2000 } }, pagination: { limit: 100 } }); const c = d.pagination?.cursor || d.pagination?.next_cursor; if (c) await care({ filters: { price: { min: 1000, max: 2000 } }, pagination: { limit: 100, cursor: c } }); }
{ const d = await care({ filters: { price: { min: 1000, max: 2000 } }, pagination: { limit: 250 } }); const skus = (d.products || []).flatMap((p) => p.variants.map((v) => v.sku)); console.log('skus', skus.slice(0, 12).join(' ')); }
for (const u of ['https://ucp.dev/2026-08-25/schemas/shopping/types/search_filters.json', 'https://ucp.dev/2026-08-25/schemas/common/types/pagination.json']) show(await get(u), 1800);
console.log('\n######## LEMON objects');
const LE = ['ZEU2NEOJN8', '0d3928c0f3a533082e5daf03872349e2'];
for (const [a, b] of [[1, 1000], [9001, 10000], [14001, 15000], [20001, 21000], [30001, 31000]]) {
  const r = await get(`https://${LE[0]}-dsn.algolia.net/1/indexes/*/objects`, { method: 'POST', headers: { 'X-Algolia-Application-Id': LE[0], 'X-Algolia-API-Key': LE[1], 'Content-Type': 'application/json' }, body: JSON.stringify({ requests: Array.from({ length: b - a + 1 }, (_, i) => ({ indexName: 'products2024', objectID: String(a + i), attributesToRetrieve: ['product_id', 'name_ar', 'sku', 'price_SAR', 'special_SAR', 'price', 'special', 'manufacturer', 'link'] })) }) });
  let d = {}; try { d = JSON.parse(r.text); } catch {}
  const ok = (d.results || []).filter(Boolean); const strip = (v) => String(v ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  console.log(`${a}-${b}`, r.s, r.ms + 'ms', r.text.length + 'b', 'found', ok.length, 'sku13', ok.filter((x) => /^\d{12,14}$/.test(x.sku || '')).length, 'sku8', ok.filter((x) => /^\d{8}$/.test(x.sku || '')).length, cut(d.message || '', 200));
  for (const x of ok.slice(0, 4)) console.log('   ', x.objectID, x.sku, x.name_ar?.slice(0, 50), '|', strip(x.price_SAR), '|', strip(x.special_SAR), '|', x.price, x.special);
}
