/** Offline stand-ins for the four stores, built from the exact markup the parsers rely on. */
const card = (title: string, price: string, old: string) => `
<div class="s-product-card"><img src="https://cdn.salla.sa/x.jpg"><h3 class="s-product-card-content-title"><a href="https://daralamirat.com.sa/ar/p1" aria-label="${title}">${title}</a></h3>
<div class="s-product-card-sale-price"><h4>${price} ر.س</h4><span>${old} ر.س</span></div></div>`;
const zid = (title: string, price: string, qty: number) => `
<div><img src="https://media.zid.store/x.jpg"><div class="tp-content-wrapper"><a class="tp-content-product" href="/products/p1"><h3 class="product-card-title">${title}</h3></a>
<span class="price-new">${price} ر.س</span><span class="quantity-value">${qty}</span></div></div>`;

/** Prices a test may change while running. */
export const mock = { daralamirat: 13.57, dawaaAsked: 0 };

export interface MockReply { status: number; type: string; body: string }
const html = (body: string): MockReply => ({ status: 200, type: 'text/html; charset=utf-8', body });

export function mockStore(rawUrl: string, body?: string): MockReply | null {
  const u = new URL(rawUrl);
  const q = u.searchParams.get('q') || '';
  if (u.hostname === 'daralamirat.com.sa') {
    return q === '3610340673801' ? html(`<i>${q}</i>` + card('لوريال باريس - شامبو الفيف جليكوليك جلوس فائق اللم...', '13.57', '20.00')) : html('');
  }
  if (u.hostname === 'care-outlet.com') {
    return q === '3610340673801' ? html(zid('شامبو جليكوليك جلوس من لوريال - 400مل', '13.80', 4)) : html('');
  }
  if (u.hostname === 'niceonesa.com') {
    const pool = ['x', { name: 2, url: 3, priceWithoutCurrency: 4, originalPriceWithoutCurrency: 5, ean: 6, in_stock: 7 },
      'لوريال باريس شامبو ايفليف جليكوليك جلوس - 400مل', 'loreal-gloss', 15, 22, '3610340673801', true];
    return html(`<script type="application/json" id="__NUXT_DATA__">${JSON.stringify(pool)}</script>`);
  }
  if (u.hostname === 'www.nahdionline.com') {
    return u.pathname.endsWith('.js')
      ? { status: 200, type: 'application/javascript', body: 'algolia("ABCDE12345","0123456789abcdef0123456789abcdef");"prod_ar_products"' }
      : html('<script src="/_next/static/chunks/app/search-1.js"></script>');
  }
  if (u.hostname === 'api.lableb.com') {
    const results = q === '3610340673801'
      ? [{ lang: 'ar', name: 'لوريال باريس - شامبو الفيف جليكوليك جلوس 400 مل', skus: [q], price: 20, sale_price: mock.daralamirat, is_sale: true, is_available: true, stock_quantity: 120, url: 'https://daralamirat.com.sa/ar/x/p1' }]
      : [];
    return { status: 200, type: 'application/json', body: JSON.stringify({ response: { results } }) };
  }
  if (u.hostname.toLowerCase() === 'e49bsrdt7i-dsn.algolia.net') {
    const first = String(body).includes('product_id%3E%3D0%22');
    const hits = first
      ? [{ product_id: 1, isbn: '3610340673801', price: 13.0435, actualPrice: 21.7391, tax_class_id: 9, inStock: 0, ar: { name: 'لوريال باريس شامبو ايفليف جليكوليك جلوس - 400مل' } },
         ...Array.from({ length: 1100 }, (_, i) => ({ product_id: i + 2, isbn: String(7000000000000 + i), price: 10, ar: { name: 'x' } }))]
      : [];
    return { status: 200, type: 'application/json', body: JSON.stringify({ results: [{ hits }] }) };
  }
  if (u.hostname.toLowerCase() === 'abcde12345-dsn.algolia.net') {
    const query = String(JSON.parse(body || '{}').query || '');
    const hits = /جليكوليك جلوس/.test(query) && /شامبو/.test(query)
      ? [{ name: 'لوريال الفيف جليكوليك جلوس شامبو 400 مل', sku: '102', price: { SAR: { default: 18.95 } }, in_stock: 1 }] : [];
    return { status: 200, type: 'application/json', body: JSON.stringify({ hits }) };
  }
  if (u.hostname.toLowerCase() === 'y1goq9dtv8-dsn.algolia.net') {
    const hit = (name: string, sku: string, price: number, old?: number) => ({ name, url: `https://unitedpharmacy.sa/ar/${sku}.html`, in_stock: 1, price: { SAR: { default: price, bv_default_original: old } } });
    const all = [hit('لوريال إلفيف شامبو أرجينين ضد تساقط الشعر 400 مل', '1', 21.16), hit('لوريال إلفيف شامبو حمض الجلايكوليك 400 مل', 'catalog/product/view/id/15520/s/elvive-glyco-gloss-shampoo-400ml', 21.16, 26.45), hit('لوريال إلفيف شامبو حمض الجلايكوليك 600 مل', 'elvive-glyco-gloss-shampoo-600ml', 34.5)];
    const asked = JSON.parse(body || '{}').requests as { params: string }[];
    return { status: 200, type: 'application/json', body: JSON.stringify({ results: asked.map((r) => ({ hits: /جليكو|glyco/.test(decodeURIComponent(r.params)) ? all : [] })) }) };
  }
  if (u.hostname === 'www.whites.sa') {
    const code = u.searchParams.get('search_text');
    const products = code === '3610340673801'
      ? [{ name: 'لوريال إلفيف شامبو للشعر الباهت', price: '24.27', retail_price: '30.00', absolute_url: '/loreal-x/', is_ready_to_basket: true, attributes: { GTIN: `89004838,${code}`, Size: '400ML' } }] : [];
    return { status: 200, type: 'application/json', body: JSON.stringify({ products }) };
  }
  if (u.hostname === 'www.al-dawaa.com') mock.dawaaAsked++; // must never happen
  return null;
}
