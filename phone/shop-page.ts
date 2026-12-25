/**
 * Shops that let no program in (Amazon, Noon, Sephora, Al-Dawaa): their page opens inside the app, he walks to the
 * product himself, and one tap takes the price of the page in front of him. Nothing is opened, followed or repeated
 * without his finger; a page that asks who is there is for him to answer.
 */
import { Capacitor, registerPlugin } from '@capacitor/core';

export interface Taken { price: number; title: string; url: string }
interface ShopPage { open(o: { url: string; other: string; otherLabel: string; script: string; take: string }): Promise<{ price?: number; title?: string; url?: string }> }
const has = Capacitor.isPluginAvailable('ShopPage');
const plugin = has ? registerPlugin<ShopPage>('ShopPage') : null;
/** False on an APK from before 2.0.14. */
export const canOpenShop = (): boolean => has;

/** Runs inside the shop's page and knows nothing outside itself. What the page declares about its product comes first (schema.org), then what it shows. */
export function readPage(doc: Document = document, href: string = location.href): { price: number; title: string; url: string } | { why: string } {
  const num = (t: unknown): number => {
    const s = String(t ?? '').replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/٫/g, '.').replace(/[٬,](?=\d{3}(?:\D|$))/g, '').replace(/,(?=\d{1,2}(?:\D|$))/g, '.');
    const n = Number(/\d+(?:\.\d+)?/.exec(s)?.[0] ?? NaN);
    return n > 0 && n < 50000 ? Math.round(n * 100) / 100 : 0;
  };
  const u = new URL(href);
  const amazon = /(?:^|\.)amazon\./.test(u.hostname);
  const noon = /(?:^|\.)noon\.com$/.test(u.hostname);
  const wrong = { why: 'افتح صفحة المنتج نفسه أولاً، ثم اضغط الزر' };
  if (amazon && !/\/(?:dp|gp\/product|gp\/aw\/d)\//.test(u.pathname)) return wrong;
  if (noon && !/\/p\/?$/.test(u.pathname)) return wrong;
  const text = (q: string): string => (doc.querySelector(q)?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const attr = (q: string, a: string): string => doc.querySelector(q)?.getAttribute(a) ?? '';
  let price = 0;
  let money = '';
  let name = '';
  const products: Record<string, any>[] = [];
  const walk = (x: any, deep: number): void => {
    if (!x || typeof x !== 'object' || deep > 6) return;
    if (Array.isArray(x)) { for (const y of x) walk(y, deep + 1); return; }
    if ([x['@type']].flat().some((t) => /^(?:https?:\/\/schema\.org\/)?Product(?:Group)?$/.test(String(t)))) { products.push(x); return; }
    if (x['@type'] === 'ItemList') return; // a page of results
    for (const y of Object.values(x)) walk(y, deep + 1);
  };
  for (const s of Array.from(doc.querySelectorAll('script[type="application/ld+json"]'))) { try { walk(JSON.parse(s.textContent || ''), 0); } catch { /* the page's own mistake */ } }
  if (products.length === 1) {
    const offers = [products[0].offers ?? products[0].hasVariant?.[0]?.offers].flat().filter(Boolean);
    const offer = offers[0];
    if (offer) { price = num(offer.price ?? offer.lowPrice ?? offer.priceSpecification?.price); money = String(offer.priceCurrency ?? offer.priceSpecification?.priceCurrency ?? ''); }
    name = String(products[0].name ?? '');
  }
  if (amazon) {
    // The price to pay; the one with a line through it is .a-text-price
    for (const box of ['#corePrice_mobile_feature_div', '#corePriceDisplay_mobile_feature_div', '#corePriceDisplay_desktop_feature_div', '#corePrice_feature_div', '#apex_desktop', '#apex_mobile', '#newAccordionRow_0']) {
      if (price) break;
      const p = doc.querySelector(`${box} .a-price:not(.a-text-price)`);
      if (!p) continue;
      price = num(p.querySelector('.a-offscreen')?.textContent) || num(`${(p.querySelector('.a-price-whole')?.textContent ?? '').replace(/[.٫\s]/g, '')}.${p.querySelector('.a-price-fraction')?.textContent ?? '0'}`);
    }
    name ||= text('#productTitle') || text('#title');
  }
  if (noon && !price) price = num(text('[data-qa="div-price-now"]')) || num(text('[class*="priceNow"]'));
  if (!price && products.length < 2) {
    price = num(attr('meta[property="product:price:amount"]', 'content') || attr('meta[property="og:price:amount"]', 'content') || attr('[itemprop="price"]', 'content') || text('[itemprop="price"]'));
    money ||= attr('meta[property="product:price:currency"]', 'content') || attr('meta[property="og:price:currency"]', 'content') || attr('[itemprop="priceCurrency"]', 'content');
  }
  if (!price) return products.length > 1 ? wrong : { why: 'لم أجد سعراً في هذه الصفحة. افتح صفحة المنتج، أو ارجع واكتب السعر بيدك' };
  if (money && !/^SAR$|ر\.?\s?س|ريال/i.test(money)) return { why: `السعر هنا بعملة ${money}، غيّر بلد الموقع إلى السعودية` };
  const title = (name || text('h1') || attr('meta[property="og:title"]', 'content') || doc.title).replace(/\s+/g, ' ').trim().slice(0, 300);
  return { price, title, url: u.origin + (amazon ? `/dp/${/\/(?:dp|product|d)\/([A-Z0-9]{10})/.exec(u.pathname)?.[1] ?? ''}` : u.pathname) };
}

/** Null when he closed the page without taking anything. */
export async function openShop(url: string, other: string, byCode: boolean): Promise<Taken | null> {
  const r = await plugin!.open({ url, other, otherLabel: byCode ? 'ابحث بالاسم' : 'ابحث بالباركود', take: 'خذ السعر من هذه الصفحة', script: `(${readPage.toString()})()` });
  return r.price && r.url ? { price: r.price, title: r.title ?? '', url: r.url } : null;
}
