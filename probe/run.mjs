const UA = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36';
const cut = (v, n = 70) => { const s = typeof v === 'string' ? v : JSON.stringify(v); return s === undefined ? 'undefined' : s.length > n ? s.slice(0, n) + '…' : s; };
const get = async (url, o = {}) => {
  const t = Date.now();
  try {
    const r = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(25000), ...o, headers: { 'User-Agent': UA, 'Accept-Language': 'ar-sa', ...(o.headers || {}) } });
    const text = await r.text();
    return { s: r.status, ms: Date.now() - t, text, url: r.url, h: r.headers };
  } catch (e) { return { s: 0, ms: Date.now() - t, text: String(e), url, h: new Headers() }; }
};
const algolia = async (app, key, index, body) => {
  const r = await get(`https://${app}-dsn.algolia.net/1/indexes/${index}/query`, { method: 'POST', headers: { 'X-Algolia-Application-Id': app, 'X-Algolia-API-Key': key, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  try { return { ...r, d: JSON.parse(r.text) }; } catch { return { ...r, d: {} }; }
};
const A = [
  ['nahdi', 'H9X4IH7M99', '2bbce1340a1cab2ccebe0307b1310881', 'prod_ar_products'],
  ['united', 'Y1GOQ9DTV8', 'NGFkYzM5MDgzYjA0YmI2YzdlYjk4YjIwNDFjZjQzZTg2ZDQ4M2Q0ZGM5ZTVjYTgxYTNjZWRlMjllZDg0YTg3Y3RhZ0ZpbHRlcnM9', 'unitedpharmacy_livear_products'],
  ['whites', 'AHYKO0TELX', 'b0bbe4982fcf187041bf7bfb53afbfb1', 'whites_extensions_prod'],
  ['lemon', 'ZEU2NEOJN8', '0d3928c0f3a533082e5daf03872349e2', 'products2024'],
  ['boots-ar', 'LQE0C6VCY3', 'f12de14eaa992a4ae3a13f40b61c3978', 'bp_prod_sa_ar'],
  ['boots-en', 'LQE0C6VCY3', 'f12de14eaa992a4ae3a13f40b61c3978', 'bp_prod_sa_en'],
  ['nice', 'E49BSRDT7I', 'cd880ab2b70d0c7d0dc6c334a106ccde', 'prod_products_data_web_replica'],
];
for (const [name, app, key, index] of A) {
  const r = await algolia(app, key, index, { query: '', hitsPerPage: 3, facets: ['*'], maxValuesPerFacet: 3, attributesToHighlight: [] });
  console.log(`\n#### ${name} ${r.s} ${r.ms}ms nbHits=${r.d.nbHits} pages=${r.d.nbPages} exhaustive=${r.d.exhaustiveNbHits} msg=${r.d.message || ''}`);
  console.log('facets:', Object.keys(r.d.facets || {}).join(', ').slice(0, 900));
  console.log('stats:', cut(r.d.facets_stats || {}, 500));
  const h = r.d.hits?.[1] || r.d.hits?.[0];
  if (h) for (const [k, v] of Object.entries(h)) if (!/^_(highlight|snippet)/.test(k)) console.log(`   ${k} = ${cut(v, 130)}`);
  const big = await algolia(app, key, index, { query: '', hitsPerPage: 1000, page: 0, attributesToHighlight: [], attributesToRetrieve: ['objectID'] });
  console.log(`hitsPerPage=1000 -> got ${big.d.hits?.length} of ${big.d.nbHits}, pages ${big.d.nbPages}, ${big.ms}ms`);
  const p1 = await algolia(app, key, index, { query: '', hitsPerPage: 1000, page: 1, attributesToHighlight: [], attributesToRetrieve: ['objectID'] });
  console.log(`page 1 -> ${p1.s} got ${p1.d.hits?.length} ${p1.d.message || ''}`);
  const br = await get(`https://${app}-dsn.algolia.net/1/indexes/${index}/browse?hitsPerPage=1`, { headers: { 'X-Algolia-Application-Id': app, 'X-Algolia-API-Key': key } });
  console.log(`browse allowed? ${br.s} ${cut(br.text, 100)}`);
}
console.log('\n#### Dar Al Amirat (lableb)');
for (const q of ['q=*&limit=100', 'q=*&limit=100&skip=100', 'q=*&limit=1000&skip=0', 'q=&limit=10']) {
  const r = await get(`https://api.lableb.com/v2/projects/salla_1945128061/indices/index/search/default?${q}&apikey=jaLzW7576005--A-8-Us-kWgIHki2sYR7YC1S`, { headers: { Accept: 'application/json' } });
  let d = {}; try { d = JSON.parse(r.text); } catch {}
  const R = d.response || {};
  console.log(q, r.s, r.ms + 'ms', 'keys', Object.keys(R).join(','), 'found', R.found_documents ?? R.total ?? '?', 'got', R.results?.length, 'bytes', r.text.length, cut(d.message || '', 120));
  if (q.endsWith('100') && R.results?.[0]) for (const [k, v] of Object.entries(R.results[0])) console.log(`   ${k} = ${cut(v, 110)}`);
}
for (const u of ['https://daralamirat.com.sa/robots.txt', 'https://care-outlet.com/robots.txt', 'https://www.nahdionline.com/robots.txt', 'https://niceonesa.com/robots.txt', 'https://sa.boots.com/robots.txt', 'https://www.boots.sa/robots.txt', 'https://lemon.sa/robots.txt', 'https://www.sephora.me/robots.txt', 'https://www.sephora.sa/robots.txt']) {
  const r = await get(u);
  console.log(`\n#### ${u} ${r.s} -> ${r.url} server=${r.h.get('server')} ${cut(r.h.get('cf-mitigated') || '', 40)}`);
  console.log(r.text.slice(0, 1700));
}
