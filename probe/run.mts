import fs from 'node:fs';
import { Shop, each } from './catalog/http';
import { readAll, browse } from './catalog/algolia';
import { NAHDI, WHITES } from './catalog/stores';
const shop = new Shop('nahdi', 4);
const en: Record<string, string> = {};
for (const facet of ['Regular', 'OOS']) await readAll<any>(shop, { ...NAHDI, index: 'prod_en_products' }, { by: 'price.SAR.default', cap: 4000, filters: `hidden_item:${facet}`, fields: ['name', 'sku'] }, (h) => { for (const x of h) en[x.sku] = String(x.name || '').replace(/\s+/g, ' ').trim(); });
fs.writeFileSync('out/nahdi-en.dump', JSON.stringify(en)); console.log('nahdi english names', Object.keys(en).length, JSON.stringify(shop.stats));
const UA = 'Rasad/2 (price comparison app; +https://github.com/ziadjksi-creator/rasad)';
const page = async (u: string) => { const t = Date.now(); const r = await fetch(u, { headers: { 'User-Agent': UA, 'Accept-Language': 'ar' }, redirect: 'follow', signal: AbortSignal.timeout(30000) }).catch((e) => ({ status: 0, url: u, text: async () => String(e), headers: new Headers() }) as any); const x = await r.text(); return { s: r.status, x, u: r.url, ms: Date.now() - t }; };
for (const u of ['https://www.nahdionline.com/ar-sa/pdp/102956847', 'https://www.nahdionline.com/ar-sa/pdp/102999679', 'https://unitedpharmacy.sa/ar/catalog/product/view/id/15520/s/elvive-glyco-gloss-shampoo-400ml/', 'https://unitedpharmacy.sa/ar/ensure-vanilla-200ml.html', 'https://sa.boots.com/ar/buy-nair-sensitive-hair-removal-cream-110ml']) {
  const r = await page(u); console.log('\n', u, r.s, r.ms + 'ms', r.x.length, r.u);
  for (const k of ['gtin', 'barcode', 'ean', 'upc', '"mpn"']) { const at = [...r.x.matchAll(new RegExp(k, 'gi'))].slice(0, 3).map((m) => r.x.slice(Math.max(0, m.index! - 30), m.index! + 80).replace(/\s+/g, ' ')); if (at.length) console.log('  ', k, at.join('  ||  ')); }
  const ld = [...r.x.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1].slice(0, 500)); console.log('   ld', ld.join(' ## ').slice(0, 900));
  console.log('   codes', [...new Set([...r.x.matchAll(/(?<!\d)(\d{13})(?!\d)/g)].map((m) => m[1]))].slice(0, 8).join(' '));
}
const raw: any[] = []; await browse<any>(new Shop('whites', 1), WHITES, ['sku', 'stock', 'gtin', 'price', 'sale_price', 'title_ar'], (h) => raw.push(...h));
const st: Record<string, number> = {}; for (const x of raw) { const k = x.stock === undefined ? 'missing' : x.stock === null ? 'null' : Number(x.stock) > 0 ? '>0' : String(x.stock); st[k] = (st[k] || 0) + 1; } console.log('\nwhites stock', JSON.stringify(st));
const pick = raw.filter((x) => /^\d{12,14}/.test(x.gtin || '')).filter((_, i) => i % 1700 === 7);
for (const x of pick) { const code = x.gtin.split(',').pop(); const r = await page(`https://www.whites.sa/api/client/list/?search_text=${code}`); let p: any; try { p = JSON.parse(r.x).products?.[0]; } catch {} console.log(code, 'index', x.price, x.sale_price, 'stock', x.stock, '| site', p?.price, p?.retail_price, 'ready', p?.is_ready_to_basket, 'stock', p?.stock, '|', String(x.title_ar).slice(0, 40), '|', p?.absolute_url); }
