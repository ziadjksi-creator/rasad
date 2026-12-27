/** The Excel report: what to decide, every item against every shop with live formulas, and what changed lately. */
import { BY_HAND, STORE_KEYS, STORES, type StoreKey } from '../types';
import { SURE } from '../catalog/match';
import { isOld, manualKeys, manualPrice } from '../manual';
import { book } from './book';
import { withVat } from './own';
import { reportSet } from './projects';
import { itemOf, LEFT, OUT } from './shelf';
import { changes } from './watch';
import { col, Styles, writeWorkbook, type Cell, type Sheet, type Style } from './xlsx-write';

const INK = '14213D', GOLD = 'FCA311', PAPER = 'FAF7F0', LINE = 'D9D9D9', GREY = '595959', ZEBRA = 'F2F2F2';
const MONEY = '#,##0.00;[Red]-#,##0.00;"-"', PCT = '0.0%;[Red]-0.0%;0.0%', INT = '#,##0;[Red]-#,##0;"-"';
export const STATUS = { above: '▲ أغلى من السوق', near: '● نفس السعر', below: '▼ أرخص من السوق', 'no-market': 'بدون سعر سوق', 'no-own': 'بدون سعري' } as const;
type Status = keyof typeof STATUS;
const SURE_PCT = Math.round(SURE * 100);
/** The day where he is, not in Greenwich. */
const dayOf = (iso: string): string => new Date(iso).toLocaleDateString('en-CA');
const H = 4; // the row of headings
const FIRST = H + 1;

interface Row { i: number; sale: number; cost: number; low: number; pct: number | null; status: Status; prices: number[]; notes: string }
/** Straight from the arrays: a record object for each of 80,000 items would take minutes. */
function rowOf(i: number, vat: number, shops: StoreKey[]): Row {
  const notes: string[] = [];
  let low = 0;
  const prices = shops.map((k) => {
    let p = 0;
    if (BY_HAND.includes(k)) {
      const t = manualPrice(k, book.ids[i]);
      if (t && isOld(t)) { notes.push(`${STORES[k].name} سعر قديم ${t.price.toFixed(2)}`); return 0; }
      p = Math.round((t?.price ?? 0) * 100);
    }
    else {
      const s = book.shelves[k];
      const a = book.links[k].at[i];
      if (a < 0 || s.flags[a] & LEFT || !s.price[a] || book.gone(k, a)) return 0;
      if (s.offers[a]) notes.push(`${STORES[k].name}: ${s.offers[a]}`);
      if (book.links[k].sure[i] < SURE_PCT) { notes.push(`${STORES[k].name} تقريبي ${(s.price[a] / 100).toFixed(2)}`); return 0; }
      if (s.flags[a] & OUT) { notes.push(`${STORES[k].name} نفد ${(s.price[a] / 100).toFixed(2)}`); return 0; }
      p = s.price[a];
    }
    if (p && (!low || p < low)) low = p;
    return p;
  });
  const sale = book.own?.sale[i] ?? 0;
  const cost = Math.round((book.own?.cost[i] ?? 0) * vat);
  const pct = sale && low ? (sale - low) / low : null;
  if (pct !== null && Math.abs(pct) > 0.5) notes.unshift('فرق كبير: راجع المطابقة');
  return { i, sale, cost, low, pct, prices, notes: notes.join('، '), status: !sale ? 'no-own' : pct === null ? 'no-market' : pct > 0.02 ? 'above' : pct < -0.02 ? 'below' : 'near' };
}

export async function workbook(items: number[], name = 'كل الأصناف', progress?: (rows: number) => void): Promise<Blob> {
  const own = await book.loadOwn();
  const vat = (await withVat()) ? 1.15 : 1;
  const set = await reportSet();
  const mine = Boolean(own);
  /** cost, supplier and what is worked out from them */ const inside = mine && !set.hide;
  // A shop he left out, or one read by hand with nothing in it, takes no column
  const shops = STORE_KEYS.filter((k) => !book.off.has(k) && (!BY_HAND.includes(k) || manualKeys(k).length > 0));
  const stock = Boolean(book.qty);
  const st = new Styles();
  const day = dayOf(new Date().toISOString());
  const newest = STORE_KEYS.map((k) => book.shelves[k]?.priced || '').sort().pop();
  const updated = newest ? dayOf(newest) : day;
  const basis = `الأساس / Basis: أقل سعر مؤكد ومتوفر من ${shops.length} متاجر، والفرق حتى 2% نفس السعر${vat > 1 && inside ? '، والتكلفة مضاف لها 15%' : ''}. الأسعار التقريبية والنافدة في الملاحظات ولا تدخل في الحساب  |  تاريخ البيانات / Data date: ${updated}  |  ${name}${own && !set.hide ? `  |  ملف أسعاري: ${own.file}` : ''}`;
  const who = [set.client && `العميل: ${set.client}`, set.by && `إعداد: ${set.by}`].filter(Boolean).join('  |  ');

  // --- order: what needs a decision first
  const rank: Record<Status, number> = { above: 0, near: 1, below: 2, 'no-market': 3, 'no-own': mine ? 4 : 0 };
  const light = items.map((i) => { const r = rowOf(i, vat, shops); return { i, s: rank[r.status], far: +(r.pct !== null && Math.abs(r.pct) > 0.5), k: mine ? -(r.pct ?? 0) : -(book.high[i] - book.low[i]), status: r.status, under: Boolean(r.cost && r.low && r.low < r.cost), low: r.low, shops: r.prices.filter(Boolean).length }; });
  light.sort((a, b) => a.s - b.s || (a.s ? 0 : a.far - b.far) || a.k - b.k || a.i - b.i);
  const count = (s: Status): number => light.reduce((c, x) => c + +(x.status === s), 0);
  const end = H + Math.max(1, light.length);

  // --- columns of the big page
  type Key = 'code' | 'name' | 'sale' | 'cost' | 'qty' | 'low' | 'store' | 'high' | 'shops' | 'diff' | 'pct' | 'margin' | 'advice' | 'status' | 'supplier' | 'notes' | 'page' | StoreKey;
  const heads: [Key, string, number][] = [['code', 'الباركود / Barcode', 17], ['name', 'المنتج / Product', 46],
    ...(mine ? [['sale', 'سعري / My price', 11], ...(inside ? [['cost', 'التكلفة / Cost', 11]] : [])] as [Key, string, number][] : []), ...(stock ? [['qty', 'الرصيد / Stock', 10]] as [Key, string, number][] : []),
    ...shops.map((k): [Key, string, number] => [k, STORES[k].name, 12]),
    ['low', 'أقل سعر / Lowest', 12], ['store', 'المتجر / Store', 15], ['high', 'أعلى سعر / Highest', 12], ['shops', 'عدد المتاجر / Shops', 10],
    ...(mine ? [['diff', 'الفرق / Diff', 11], ['pct', 'الفرق % / Diff %', 11], ...(inside ? [['margin', 'هامشي بسعر السوق / Margin at market', 15], ['advice', 'السعر المقترح / Suggested', 13]] : []), ['status', 'الحالة / Status', 19], ...(inside ? [['supplier', 'المورد / Supplier', 34]] : [])] as [Key, string, number][] : []),
    ['notes', 'ملاحظات / Notes', 34], ['page', 'صفحة أرخص متجر / Cheapest page', 40]];
  const L = Object.fromEntries(heads.map(([k], n) => [k, col(n + 2)])) as Record<Key, string>;
  const lastCol = heads.length + 1;
  const from = L[shops[0]];
  const to = L[shops[shops.length - 1]];

  // --- styles
  const thin = { bottom: ['thin', LINE] as [string, string] };
  const cell = (z: number, s: Style = {}): number => st.of({ ...s, border: thin, ...(z % 2 ? { fill: ZEBRA } : {}) });
  const pair = (s: Style): [number, number] => [cell(0, s), cell(1, s)];
  const S = { code: pair({ format: '@', align: 'right' }), text: pair({ align: 'right', wrap: true }), money: pair({ format: MONEY, align: 'right' }), bold: pair({ format: MONEY, align: 'right', bold: true }), int: pair({ format: INT, align: 'right' }), pct: pair({ format: PCT, align: 'right' }), mid: pair({ align: 'center' }), link: pair({ align: 'left', color: '2A5DB0' }) };
  const head = st.of({ bold: true, color: 'FFFFFF', fill: INK, align: 'center', wrap: true, border: { bottom: ['medium', GOLD] } });
  const note = st.of({ size: 9, color: GREY, align: 'right', wrap: true, top: true });
  const band = st.of({ size: 20, bold: true, color: 'FFFFFF', fill: INK, align: 'right', border: { bottom: ['thick', GOLD] } });
  const title = (text: string, english: string, cols: number): { n: number; height: number; cells: Map<number, Cell> } =>
    ({ n: 2, height: 36, cells: new Map(Array.from({ length: cols }, (_, k): [number, Cell] => [k + 2, [k ? null : `${text}   |   ${english}`, band]])) });
  const headings = (n: number, list: string[]) => ({ n, height: 32, cells: [null, ...list.map((h): Cell => [h, head])] });

  // Where the two assumptions stand on the first page
  const topN = Math.min(10, light.filter((x) => (mine ? x.status === 'above' : x.low)).length);
  const a = 13 + Math.max(topN, 1);
  const UNDER = `'الملخص'!$C$${a + 3}`;
  const MARGIN = `'الملخص'!$C$${a + 4}`;

  // --- every item
  function* body(): Sheet['rows'] {
    yield title('مقارنة كل الأصناف', 'Full comparison', heads.length);
    yield headings(H, heads.map((h) => h[1]));
    for (let r = 0; r < light.length; r++) {
      const n = FIRST + r;
      const z = r % 2;
      const x = rowOf(light[r].i, vat, shops);
      const sar = (h: number): number | null => (h ? h / 100 : null);
      const best = x.low ? shops[x.prices.indexOf(x.low)] : null;
      const high = Math.max(...x.prices);
      const f: Partial<Record<Key, Cell>> = {
        code: [book.ids[x.i], S.code[z]], name: [book.names[x.i], S.text[z]],
        low: [x.low ? x.low / 100 : '', S.bold[z], `IF(COUNT(${from}${n}:${to}${n})=0,"",MIN(${from}${n}:${to}${n}))`],
        store: [best ? STORES[best].name : '', S.mid[z], `IF(${L.low}${n}="","",INDEX($${from}$${H}:$${to}$${H},MATCH(${L.low}${n},${from}${n}:${to}${n},0)))`],
        high: [high ? high / 100 : '', S.money[z], `IF(${L.low}${n}="","",MAX(${from}${n}:${to}${n}))`],
        shops: [x.prices.filter(Boolean).length, S.int[z], `COUNT(${from}${n}:${to}${n})`],
        notes: [x.notes || null, S.text[z]],
        page: [best && !BY_HAND.includes(best) ? itemOf(book.shelves[best], book.links[best].at[x.i]).url : null, S.link[z]],
      };
      shops.forEach((k, s) => { f[k] = [sar(x.prices[s]), S.money[z]]; });
      if (stock) f.qty = [book.qty![x.i] || null, S.int[z]];
      if (mine) {
        const d = x.sale && x.low ? Math.round(x.sale - x.low) / 100 : null;
        f.sale = [sar(x.sale), S.bold[z]];
        f.cost = [sar(x.cost), S.money[z]];
        f.diff = [d ?? '', S.money[z], `IF(OR(${L.sale}${n}="",${L.low}${n}=""),"",ROUND(${L.sale}${n}-${L.low}${n},2))`];
        f.pct = [d === null ? '' : d / (x.low / 100), S.pct[z], `IF(${L.diff}${n}="","",${L.diff}${n}/${L.low}${n})`];
        f.margin = [x.cost && x.low ? (x.low - x.cost) / x.low : '', S.pct[z], `IF(OR(${L.cost}${n}="",${L.low}${n}=""),"",(${L.low}${n}-${L.cost}${n})/${L.low}${n})`];
        if (inside) f.advice = [x.sale && x.low && Math.abs(x.pct!) <= 0.5 ? Math.round(Math.max(x.low * (100 - set.under), x.cost * (100 + set.margin)) / 100 + 1e-6) / 100 : '', S.bold[z], `IF(OR(${L.sale}${n}="",${L.low}${n}="",N(${L.pct}${n})>0.5,N(${L.pct}${n})<-0.5),"",ROUND(MAX(${L.low}${n}*(1-${UNDER}),N(${L.cost}${n})*(1+${MARGIN})),2))`];
        f.status = [STATUS[x.status], S.mid[z], `IF(${L.sale}${n}="","${STATUS['no-own']}",IF(${L.low}${n}="","${STATUS['no-market']}",IF(${L.pct}${n}>0.02,"${STATUS.above}",IF(${L.pct}${n}<-0.02,"${STATUS.below}","${STATUS.near}"))))`];
        f.supplier = [own!.supplier[x.i] >= 0 ? own!.suppliers[own!.supplier[x.i]] || null : null, S.text[z]];
      }
      yield { n, height: 26, cells: [null, ...heads.map(([k]) => f[k] ?? null)] };
    }
    yield { n: end + 2, height: 28, cells: new Map([[2, [basis, note]]]) };
  }

  // --- the decision page
  const BIG = "'المقارنة'!";
  const range = (k: Key): string => `${BIG}$${L[k]}$${FIRST}:$${L[k]}$${end}`;
  const line = (n: number, text: string, extra?: [number, Cell]): { n: number; cells: Map<number, Cell> } => {
    const s = st.of({ size: 14, bold: true, align: 'right', border: { bottom: ['thin', GOLD] } });
    const cells = new Map<number, Cell>(Array.from({ length: 6 }, (_, k): [number, Cell] => [k + 2, [k ? null : text, s]]));
    if (extra) cells.set(...extra);
    return { n, cells };
  };
  const above = count('above');
  const near = count('near');
  const below = count('below');
  const under = light.filter((x) => x.under).length;
  const far = light.filter((x) => x.far).length;
  const priced = light.filter((x) => x.low).length;
  const two = light.filter((x) => x.shops > 1).length;
  const compared = above + near + below;
  const kpis: [string, number, string, string][] = mine ? [
    ['▲ أغلى من السوق', above, INT, `COUNTIF(${range('status')},"${STATUS.above}")`], ['● نفس السعر', near, INT, `COUNTIF(${range('status')},"${STATUS.near}")`],
    ['▼ أرخص من السوق', below, INT, `COUNTIF(${range('status')},"${STATUS.below}")`], inside ? ['السوق تحت تكلفتي', under, INT, `COUNTIF(${range('margin')},"<0")`] : ['في متجرين أو أكثر', two, INT, `COUNTIF(${range('shops')},">1")`],
    ['أصناف لها مقارنة', compared, INT, `COUNT(${range('pct')})`], ['نسبة الأغلى', compared ? above / compared : 0, PCT, 'IFERROR(B8/F8,0)'],
  ] : [
    ['كل الأصناف', light.length, INT, `COUNTA(${range('code')})`], ['لها سعر في السوق', priced, INT, `COUNT(${range('low')})`], ['بدون سعر', light.length - priced, INT, 'B8-C8'],
    ['في متجرين أو أكثر', two, INT, `COUNTIF(${range('shops')},">1")`], ['في 5 متاجر أو أكثر', light.filter((x) => x.shops > 4).length, INT, `COUNTIF(${range('shops')},">4")`], ['نسبة التغطية', light.length ? priced / light.length : 0, PCT, 'IFERROR(C8/B8,0)'],
  ];
  function* summary(): Sheet['rows'] {
    yield title(mine ? 'أسعاري والسوق' : 'أسعار السوق', mine ? 'My prices vs market' : 'Market prices', 6);
    if (who) yield { n: 3, height: 22, cells: new Map([[2, [who, st.of({ size: 11, bold: true, align: 'right' })]]]) };
    const good = !far;
    const chip = st.of({ bold: true, color: good ? '15803D' : 'B91C1C', align: 'center', border: { bottom: ['thin', GOLD] } });
    yield line(4, 'القرار / Decision', mine ? [7, [good ? '✔ البيانات سليمة' : `✖ ${far} مطابقة للمراجعة`, chip, `IF(COUNTIF(${range('notes')},"*فرق كبير*")=0,"✔ البيانات سليمة","✖ "&COUNTIF(${range('notes')},"*فرق كبير*")&" مطابقة للمراجعة")`]] : undefined);
    yield { n: 5, height: 24, cells: new Map([[2, ['لمسؤول التسعير والمشتريات: أي الأصناف ينزل سعرها' + (inside ? '، وأيها نتفاوض عليه مع المورد.' : '، وأيها يبقى كما هو.'), st.of({ size: 11, align: 'right' })]]]) };
    yield { n: 7, height: 20, cells: [null, ...kpis.map(([t]): Cell => [t, st.of({ size: 9, color: GREY, fill: PAPER, align: 'center' })])] };
    yield { n: 8, height: 34, cells: [null, ...kpis.map(([, v, format, f]): Cell => [v, st.of({ size: 20, bold: true, fill: PAPER, align: 'center', format }), f])] };
    yield line(10, mine ? 'أهم الاستثناءات / Top exceptions: الأعلى عن السوق' : 'أهم الاستثناءات / Top exceptions: أكبر فرق بين المتاجر');
    yield headings(11, mine ? ['المنتج / Product', 'سعري / My price', 'السوق / Market', 'الفرق % / Diff %', 'المتجر / Store', inside ? 'المورد / Supplier' : 'الباركود / Barcode'] : ['المنتج / Product', 'أقل سعر / Lowest', 'أعلى سعر / Highest', 'عدد المتاجر / Shops', 'المتجر / Store', 'الباركود / Barcode']);
    const top = topN;
    for (let r = 0; r < Math.max(1, top); r++) {
      const z = r % 2;
      if (!top) { yield { n: 12, cells: new Map([[2, [mine ? 'لا يوجد صنف أغلى من السوق' : 'لا توجد أسعار بعد', st.of({ size: 11, align: 'right' })]]]) }; break; }
      // The big page is in the same order, so its first rows are these
      const x = rowOf(light[r].i, vat, shops);
      const best = x.low ? STORES[shops[x.prices.indexOf(x.low)]].name : '';
      const at = (k: Key, v: string | number, s: number): Cell => [v, s, `${BIG}${L[k]}${FIRST + r}`];
      yield { n: 12 + r, height: 30, cells: [null, at('name', book.names[x.i], S.text[z]), ...(mine
        ? [at('sale', x.sale / 100, S.money[z]), at('low', x.low / 100, S.money[z]), at('pct', x.pct ?? 0, S.pct[z]), at('store', best, S.mid[z]), inside ? at('supplier', own!.supplier[x.i] >= 0 ? own!.suppliers[own!.supplier[x.i]] || '' : '', S.text[z]) : at('code', book.ids[x.i], S.code[z])]
        : [at('low', x.low / 100, S.money[z]), at('high', Math.max(...x.prices) / 100, S.money[z]), at('shops', x.prices.filter(Boolean).length, S.int[z]), at('store', best, S.mid[z]), at('code', book.ids[x.i], S.code[z])])] };
    }
    yield line(a, 'الإجراء المقترح / Next action');
    const gold = ['medium', GOLD] as [string, string];
    const act = st.of({ size: 12, bold: true, fill: PAPER, align: 'right', wrap: true, border: { top: gold, bottom: gold, left: gold, right: gold } });
    const say = mine && !inside ? [`راجع أول 10 أصناف أغلى من السوق، وعددها كلها ${above} صنف، قبل أي تعديل في الأسعار.`, '"راجع أول 10 أصناف أغلى من السوق، وعددها كلها "&B8&" صنف، قبل أي تعديل في الأسعار."'] : mine ? [`راجع أول 10 أصناف أغلى من السوق قبل أي تعديل، وابدأ بالتفاوض على ${under} صنف سعر السوق فيها أقل من تكلفتك.`, '"راجع أول 10 أصناف أغلى من السوق قبل أي تعديل، وابدأ بالتفاوض على "&E8&" صنف سعر السوق فيها أقل من تكلفتك."']
      : [`ارفع ملف أسعارك في التطبيق ليظهر موقف كل صنف من السوق، وراجع ${light.length - priced} صنف بدون سعر.`, '"ارفع ملف أسعارك في التطبيق ليظهر موقف كل صنف من السوق، وراجع "&D8&" صنف بدون سعر."'];
    yield { n: a + 1, height: 40, cells: new Map(Array.from({ length: 6 }, (_, k): [number, Cell] => [k + 2, k ? [null, act] : [say[0], act, say[1]]])) };
    if (inside) {
      // What the suggested price rests on: change these two and the whole column follows
      const label = st.of({ size: 11, align: 'right', fill: PAPER });
      const input = st.of({ size: 11, bold: true, color: '1D4ED8', align: 'center', fill: 'FFF7E0', format: PCT, border: { bottom: gold } });
      yield { n: a + 3, height: 24, cells: new Map<number, Cell>([[2, ['السعر المقترح: أقل من السوق بنسبة / Under market', label]], [3, [set.under / 100, input]]]) };
      yield { n: a + 4, height: 24, cells: new Map<number, Cell>([[2, ['وأقل ربح فوق التكلفة / Minimum over cost', label]], [3, [set.margin / 100, input]]]) };
    }
    yield { n: a + 6, height: 42, cells: new Map([[2, [basis, note]]]) };
  }
  // --- lately
  const moved = changes('all', '', 0, 1000).rows.filter((e) => !book.off.has(e.store));
  function* lately(): Sheet['rows'] {
    yield title('تغيرات أسعار المتاجر', 'Price changes', 7);
    yield headings(H, ['التاريخ / Date', 'الباركود / Barcode', 'المنتج / Product', 'المتجر / Store', 'قبل / Before', 'بعد / After', 'التغير % / Change %']);
    for (let r = 0; r < moved.length; r++) {
      const e = moved[r];
      const n = FIRST + r;
      const z = r % 2;
      yield { n, height: 26, cells: [null, [dayOf(e.t), S.mid[z]], [e.id, S.code[z]], [e.name, S.text[z]], [STORES[e.store].name, S.mid[z]], [e.from, S.money[z]], [e.to, S.money[z]], [e.to / e.from - 1, S.pct[z], `IFERROR(G${n}/F${n}-1,"")`]] };
    }
    if (!moved.length) yield { n: FIRST, cells: new Map([[4, ['لم يتغير أي سعر بين التحديثات حتى الآن', st.of({ size: 11, align: 'right' })]]]) };
    yield { n: H + 2 + Math.max(moved.length, 1), height: 28, cells: new Map([[2, [basis, note]]]) };
  }
  const foot = H + 2 + Math.max(moved.length, 1);
  return writeWorkbook([
    { name: 'الملخص', tab: '1E3A5F', widths: [3, 42, 16, 16, 17, 19, 26], onePage: true, merges: ['B2:G2', 'B5:G5', `B${a + 1}:G${a + 1}`, `B${a + 6}:G${a + 6}`, ...(who ? ['B3:G3'] : [])], rows: summary() },
    { name: 'المقارنة', tab: '00A1E2', widths: [3, ...heads.map((h) => h[2])], freeze: { x: 3, y: H }, titleRow: H, filter: `B${H}:${col(lastCol)}${end}`, merges: [`B2:${col(Math.min(lastCol, 9))}2`, `B${end + 2}:${col(Math.min(lastCol, 14))}${end + 2}`],
      ...(mine ? { marks: { ref: `${L.status}${FIRST}:${L.status}${end}`, column: L.status, first: FIRST, when: [[STATUS.above, 0], [STATUS.near, 1], [STATUS.below, 2]] as [string, number][] } } : {}), rows: body() },
    { name: 'تغيرات الأسعار', tab: '7F7F7F', widths: [3, 13, 17, 46, 17, 12, 12, 14], freeze: { x: 0, y: H }, titleRow: H, merges: ['B2:H2', `B${foot}:H${foot}`], rows: lately() },
  ], st, ['F2DCDB', 'E2E8F0', 'EBF1DE'], progress);
}
