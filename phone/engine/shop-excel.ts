/** One shop's whole catalogue as an Excel file: every product it sells today, with barcode, price and its page. */
import { STORES, type StoreKey } from '../types';
import { Shop } from '../catalog/http';
import { SOURCES, type Item } from '../catalog/stores';
import { book } from './book';
import { itemOf, LEFT } from './shelf';
import { col, Styles, writeWorkbook, type Cell, type Sheet } from './xlsx-write';

const INK = '14213D', GOLD = 'FCA311', PAPER = 'FAF7F0', LINE = 'D9D9D9', GREY = '595959', ZEBRA = 'F2F2F2';
const MONEY = '#,##0.00;[Red]-#,##0.00;"-"', PCT = '0%;[Red]-0%;""';
const H = 5; // the row of headings
const FIRST = H + 1;

export interface Row { code: string; more: string; name: string; brand: string; price: number; was: number; out: boolean; offer: string; url: string }

/** What the phone already holds, when the whole shop was read; otherwise the shop is read now, from end to end. */
export async function shopRows(k: StoreKey, signal?: AbortSignal): Promise<{ rows: Row[]; at: string; live: boolean }> {
  const src = SOURCES[k];
  if (!src) throw new Error('المتجر ده بيتاخد سعره باليد، ومالوش كتالوج يتحمّل');
  const s = book.shelves[k];
  if (s?.n && s.at && !book.asksOnly(k)) {
    const codes = new Map<number, string[]>();
    for (let c = 0; c < s.codes.length; c++) {
      const at = s.codeOf[c];
      const v = String(s.codes[c]);
      const list = codes.get(at);
      if (list) list.push(v); else codes.set(at, [v]);
    }
    const rows: Row[] = [];
    for (let a = 0; a < s.n; a++) {
      if (s.flags[a] & LEFT) continue;
      const x = itemOf(s, a);
      const b = codes.get(a) ?? [];
      rows.push({ code: b[0] ?? '', more: b.slice(1).join(' / '), name: x.n, brand: x.g ?? '', price: x.p, was: x.o ?? 0, out: Boolean(x.x), offer: x.f ?? '', url: x.url ?? '' });
    }
    return { rows, at: s.at, live: false };
  }
  const items = new Map<string, Item>();
  const shop = new Shop(k, src.parallel, signal, 60, 30_000, 5);
  await src.read({ shop, since: null, take: (list) => list.forEach((x) => items.set(x.i, x)), known: () => true, alias: () => undefined, progress: () => undefined });
  const full = (base: string, v?: string): string => (!v ? '' : v.startsWith('https://') ? v : base + v);
  const rows = [...items.values()].map((x): Row => ({ code: x.b?.[0] ?? '', more: (x.b ?? []).slice(1).join(' / '), name: x.n, brand: x.g ?? '', price: x.p, was: x.o ?? 0, out: Boolean(x.x), offer: x.f ?? '', url: full(src.page, x.u) }));
  return { rows, at: new Date().toISOString(), live: true };
}

export async function shopWorkbook(k: StoreKey, given?: { rows: Row[]; at: string }): Promise<Blob> {
  const { rows, at } = given ?? await shopRows(k);
  if (!rows.length) throw new Error(`مفيش أصناف من ${STORES[k].name} لسه`);
  // Brand, then name: the way a buyer looks through a catalogue
  rows.sort((a, b) => a.brand.localeCompare(b.brand, 'ar') || a.name.localeCompare(b.name, 'ar'));
  const more = rows.some((r) => r.more);
  const offers = rows.some((r) => r.offer);
  const st = new Styles();
  const thin = { bottom: ['thin', LINE] as [string, string] };
  const pair = (s: Parameters<Styles['of']>[0]): [number, number] => [st.of({ ...s, border: thin }), st.of({ ...s, border: thin, fill: ZEBRA })];
  const S = { code: pair({ format: '@', align: 'right' }), text: pair({ align: 'right', wrap: true }), money: pair({ format: MONEY, align: 'right' }), bold: pair({ format: MONEY, align: 'right', bold: true }), pct: pair({ format: PCT, align: 'center' }), mid: pair({ align: 'center' }), out: pair({ align: 'center', color: 'B91C1C', bold: true }), link: pair({ align: 'left', color: '2A5DB0', link: true }) };
  const heads: [string, number][] = [['الباركود / Barcode', 17], ...(more ? [['باركود آخر / Other barcodes', 20] as [string, number]] : []), ['المنتج / Product', 52], ['الماركة / Brand', 22], ['السعر / Price', 12], ['قبل الخصم / Before', 12], ['الخصم / Off', 9], ['متوفر / In stock', 11], ...(offers ? [['عرض / Offer', 22] as [string, number]] : []), ['رابط المنتج / Product page', 46]];
  const last = heads.length + 1;
  let c = 2;
  const C = { code: col(c++), more: more ? col(c++) : '', name: col(c++), brand: col(c++), price: col(c++), was: col(c++), off: col(c++), stock: col(c++), offer: offers ? col(c++) : '', url: col(c++) };
  const end = H + rows.length;
  const band = st.of({ size: 18, bold: true, color: 'FFFFFF', fill: INK, align: 'right', border: { bottom: ['thick', GOLD] } });
  const head = st.of({ bold: true, color: 'FFFFFF', fill: INK, align: 'center', wrap: true, border: { bottom: ['medium', GOLD] } });
  const kLabel = st.of({ size: 9, color: GREY, fill: PAPER, align: 'center' });
  const kValue = st.of({ size: 16, bold: true, fill: PAPER, align: 'center', format: '#,##0' });
  const note = st.of({ size: 9, color: GREY, align: 'right', wrap: true });
  const day = new Date(at).toLocaleDateString('en-CA');
  const out = rows.filter((r) => r.out).length;
  const off = rows.filter((r) => r.was > r.price).length;
  const coded = rows.filter((r) => r.code).length;
  function* body(): Sheet['rows'] {
    yield { n: 2, height: 34, cells: new Map(Array.from({ length: last - 1 }, (_, c): [number, Cell] => [c + 2, [c ? null : `كتالوج ${STORES[k].name}   |   ${STORES[k].site}`, band]])) };
    const kpis: [string, number, string][] = [['كل الأصناف / Products', rows.length, `COUNTA(${C.name}${FIRST}:${C.name}${end})`], ['بالباركود / With barcode', coded, `COUNTIF(${C.code}${FIRST}:${C.code}${end},"?*")`],
      ['عليها خصم / Discounted', off, `COUNT(${C.off}${FIRST}:${C.off}${end})`], ['غير متوفر / Out of stock', out, `COUNTIF(${C.stock}${FIRST}:${C.stock}${end},"لا")`]];
    yield { n: 3, height: 18, cells: [null, ...kpis.map(([t]): Cell => [t, kLabel])] };
    yield { n: 4, height: 28, cells: [null, ...kpis.map(([, v, f]): Cell => [v, kValue, f])] };
    yield { n: H, height: 32, cells: [null, ...heads.map(([h]): Cell => [h, head])] };
    for (let r = 0; r < rows.length; r++) {
      const x = rows[r];
      const n = FIRST + r;
      const z = r % 2;
      const cells: (Cell | null)[] = [null, [x.code || null, S.code[z]], ...(more ? [[x.more || null, S.code[z]] as Cell] : []), [x.name, S.text[z]], [x.brand || null, S.text[z]],
        [x.price, S.bold[z]], [x.was > x.price ? x.was : null, S.money[z]], [x.was > x.price ? 1 - x.price / x.was : '', S.pct[z], `IF(N(${C.was}${n})>${C.price}${n},1-${C.price}${n}/${C.was}${n},"")`],
        [x.out ? 'لا' : 'نعم', x.out ? S.out[z] : S.mid[z]], ...(offers ? [[x.offer || null, S.text[z]] as Cell] : []), [x.url || null, S.link[z]]];
      yield { n, height: 22, cells };
    }
    yield { n: end + 2, height: 30, cells: new Map([[2, [`المصدر / Source: ${STORES[k].site}، الأسعار شاملة الضريبة كما يعرضها المتجر  |  تاريخ القراءة / Read on: ${day}  |  رصد V2`, note]]]) };
  }
  return writeWorkbook([{ name: STORES[k].name.slice(0, 31), tab: STORES[k].color.slice(1), widths: [3, ...heads.map((h) => h[1])], freeze: { x: 0, y: H }, titleRow: H, filter: `B${H}:${col(last)}${end}`, merges: [`B2:${col(last)}2`, `B${end + 2}:${col(last)}${end + 2}`], rows: body() }], st, []);
}
