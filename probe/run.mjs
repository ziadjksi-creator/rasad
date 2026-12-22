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
const rpc = (u, method, params, id = 1) => get(u, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...H }, body: JSON.stringify({ jsonrpc: '2.0', id, method, params }) });
const D = 'https://daralamirat.com.sa/_app/ucp/mcp';
{ const r = await rpc(D, 'tools/list', {}, 2); const d = JSON.parse(r.text); for (const t of d.result.tools) { console.log('TOOL', t.name, '|', t.description.slice(0, 500)); if (/catalog|product/.test(t.name)) console.log(JSON.stringify(t.inputSchema).slice(0, 3500)); } }
const call = async (name, args) => { const r = await rpc(D, 'tools/call', { name, arguments: args }, 3); console.log(`\n== ${name} ${JSON.stringify(args).slice(0, 160)} -> ${r.s} ${r.ms}ms ${r.text.length}b`); return r; };
for (const a of [{ query: '3610340673801' }, { catalog: { query: '3610340673801' } }, { catalog: { query: 'شامبو', pagination: { limit: 50 } } }]) { const r = await call('search_catalog', a); console.log(r.text.slice(0, 2600)); }
show(await get('https://daralamirat.com.sa/.well-known/api-catalog', { headers: H }), 1500);
show(await get('https://daralamirat.com.sa/llms.txt', { headers: H }), 1800);
show(await get('https://daralamirat.com.sa/sitemap.xml', { headers: H }), 1500);
console.log('\n######## CARE UCP');
const C = 'https://care-outlet.com/api/v1/ucp';
for (const [p, b] of [['/catalog/search', { query: '3610340673801' }], ['/catalog/search', { query: 'شامبو', pagination: { limit: 100 } }], ['/catalog/search', { pagination: { limit: 100 } }], ['/catalog/lookup', { ids: ['3610340673801'] }]]) {
  const r = await get(C + p, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...H }, body: JSON.stringify(b) });
  console.log(`\n== ${p} ${JSON.stringify(b)}`); show(r, 2600);
}
show(await get('https://care-outlet.com/sitemap.xml'), 1500);
{ const r = await get('https://care-outlet.com/sitemap_products.xml'); console.log('products sitemap', r.s, r.text.length, (r.text.match(/<loc>/g) || []).length); console.log(r.text.slice(0, 900)); }
show(await get('https://ucp.dev/2026-08-25/schemas/shopping/catalog_search.json'), 3500);
show(await get('https://ucp.dev/2026-08-25/schemas/shopping/catalog_lookup.json'), 2500);
