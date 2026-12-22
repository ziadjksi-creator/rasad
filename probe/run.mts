import { CARE, ucpInit } from './catalog/stores';
const post = async (u: string, init: any) => { const t = Date.now(); const r = await fetch(u, { ...init, signal: AbortSignal.timeout(60000) }); const x = await r.text(); return { s: r.status, x, ms: Date.now() - t, h: r.headers }; };
const base = 'https://care-outlet.com/api/v1/ucp';
const ids: string[] = []; const skus: string[] = []; const pids: string[] = [];
for (let c = 1; c <= 3; c++) { const s = await post(CARE, ucpInit({ filters: { price: { min: 1500, max: 1999 } }, pagination: { limit: 100, cursor: String(c) } })); console.log('search', c, s.s, s.ms, s.x.length); const d = JSON.parse(s.x); if (c === 1) console.log(JSON.stringify(d.products[0]).slice(0, 1500), JSON.stringify(d.pagination)); for (const p of d.products) { pids.push(p.id); for (const v of p.variants) { ids.push(v.id); skus.push(v.sku); } } }
console.log(ids.length, 'variants', pids.length, 'products', ids.slice(0, 3), pids.slice(0, 3));
for (const [name, body] of [['3 product ids', { ids: pids.slice(0, 3) }], ['3 variant ids', { ids: ids.slice(0, 3) }], ['3 skus', { ids: skus.slice(0, 3) }], ['50 ids', { ids: ids.slice(0, 50) }], ['100 ids', { ids: ids.slice(0, 100) }], ['250 ids', { ids: ids.slice(0, 250) }]] as [string, any][]) {
  const r = await post(`${base}/catalog/lookup`, ucpInit(body)); let n = -1; try { n = JSON.parse(r.x).products.length; } catch {} console.log('lookup', name, r.s, r.ms + 'ms', r.x.length, 'products', n, n < 1 ? r.x.slice(0, 400) : '');
}
for (const q of [skus[0], skus[5]]) { const r = await post(CARE, ucpInit({ query: q, pagination: { limit: 3 } })); let o: any; try { o = JSON.parse(r.x).products.map((p: any) => [p.title.slice(0, 40), p.variants.map((v: any) => v.sku)]); } catch {} console.log('query', q, r.s, r.ms + 'ms', JSON.stringify(o ?? r.x.slice(0, 200))); }
// How it answers several at once
const t = Date.now(); const all = await Promise.all([0, 1, 2, 3, 4, 5].map((i) => post(`${base}/catalog/lookup`, ucpInit({ ids: ids.slice(i * 50, i * 50 + 50) })))); console.log('6 lookups of 50 together', Date.now() - t, 'ms', all.map((r) => r.s).join(' '), [...all[0].h.entries()].filter(([k]) => /limit|retry|cache/i.test(k)).map((x) => x.join('=')).join('; '));
