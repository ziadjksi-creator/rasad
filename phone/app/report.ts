/** Excel report: decision page, full comparison with live formulas, and the price changes. Loaded only when asked for. */
import ExcelJS from 'exceljs';
import type { StoreKey } from '../../upstream/src/types';
import type { PriceEvent } from '../history';
import { STORES, storeName } from './bridge';
import type { Comparison } from './OwnScreen';

const INK = 'FF14213D', GOLD = 'FFFCA311', PAPER = 'FFFAF7F0', LINE = 'FFD9D9D9', GREY = 'FF595959';
const MONEY = '#,##0.00;[Red]-#,##0.00;"-"', PCT = '0.0%;[Red]-0.0%;0.0%', INT = '#,##0;[Red]-#,##0;"-"';
const fill = (argb: string): ExcelJS.Fill => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
const font = (size: number, bold = false, argb = INK): Partial<ExcelJS.Font> => ({ name: 'Arial', size, bold, color: { argb } });
const STATUS = { above: '▲ أغلى من السوق', near: '● نفس السعر', below: '▼ أرخص من السوق', 'no-market': 'بدون سعر سوق', 'no-own': 'بدون سعري' } as const;
const COLORS: Record<string, string> = { above: 'FFF2DCDB', near: 'FFE2E8F0', below: 'FFEBF1DE' };

function page(book: ExcelJS.Workbook, name: string, title: string, english: string, widths: number[], tab = 'FF1E3A5F'): ExcelJS.Worksheet {
  const ws = book.addWorksheet(name, { views: [{ rightToLeft: true, showGridLines: false }], properties: { tabColor: { argb: tab } }, pageSetup: { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  ws.columns = [3, ...widths].map((width) => ({ width }));
  const last = widths.length + 1;
  for (let c = 2; c <= last; c++) {
    ws.getCell(2, c).fill = fill(INK);
    ws.getCell(2, c).border = { bottom: { style: 'thick', color: { argb: GOLD } } };
  }
  ws.getRow(2).height = 36;
  const t = ws.getCell(2, 2);
  t.value = { richText: [{ text: title, font: font(20, true, 'FFFFFFFF') }, { text: `   ${english}`, font: font(10, false, 'FFE2E8F0') }] };
  t.alignment = { vertical: 'middle', horizontal: 'right', readingOrder: 'rtl' };
  return ws;
}
function table(ws: ExcelJS.Worksheet, row: number, heads: string[]): void {
  ws.getRow(row).height = 32;
  heads.forEach((h, i) => {
    const c = ws.getCell(row, i + 2);
    c.value = h;
    c.font = font(10, true, 'FFFFFFFF');
    c.fill = fill(INK);
    c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    c.border = { bottom: { style: 'medium', color: { argb: GOLD } } };
  });
}
function body(c: ExcelJS.Cell, i: number, format?: string): void {
  c.font = font(10);
  c.border = { bottom: { style: 'thin', color: { argb: LINE } } };
  if (i % 2) c.fill = fill('FFF2F2F2');
  if (format) c.numFmt = format;
  c.alignment = { vertical: 'middle', horizontal: format ? 'right' : undefined, wrapText: !format };
}

export async function buildReport(d: Comparison, events: PriceEvent[], today = new Date()): Promise<ExcelJS.Buffer> {
  const book = new ExcelJS.Workbook();
  book.calcProperties.fullCalcOnLoad = true;
  const day = today.toISOString().slice(0, 10);
  const stores = Object.keys(STORES) as StoreKey[];
  const basis = `الأساس / Basis: أقل سعر مؤكد ومتوفر من 7 متاجر، والفرق حتى 2% نفس السعر${d.vat ? '، والتكلفة مضاف لها 15%' : ''}  |  تاريخ البيانات / Data date: ${day}  |  ملف أسعاري: ${d.file ?? '-'}`;

  const sum = page(book, 'الملخص', 'أسعاري والسوق', 'My prices vs market', [40, 15, 15, 15, 18, 22]);
  const cmp = page(book, 'المقارنة', 'مقارنة كل الأصناف', 'Full comparison', [17, 44, 11, 11, 12, 12, 12, 13, 12, 12, 12, 12, 15, 11, 11, 15, 19, 34, 30], 'FF00A1E2');
  const chg = page(book, 'تغيرات الأسعار', 'تغيرات أسعار المتاجر', 'Price changes', [14, 17, 46, 17, 13, 13, 12]);

  // --- comparison: the prices are inputs, everything after them is a formula
  const H = 4;
  table(cmp, H, ['الباركود / Barcode', 'المنتج / Product', 'سعري / My price', 'التكلفة / Cost', ...stores.map((s) => `${storeName(s)}`), 'أقل سعر / Lowest', 'المتجر / Store', 'الفرق / Diff', 'الفرق % / Diff %', 'هامشي بسعر السوق / Margin at market', 'الحالة / Status', 'المورد / Supplier', 'ملاحظات / Notes']);
  const order = { above: 0, near: 1, below: 2, 'no-market': 3, 'no-own': 4 };
  const rows = [...d.rows].sort((a, b) => order[a.status] - order[b.status] || (b.pct ?? 0) - (a.pct ?? 0));
  const end = H + Math.max(rows.length, 1);
  rows.forEach((r, i) => {
    const n = H + 1 + i;
    const f = (formula: string, result: unknown) => ({ formula, result: result as string | number });
    const values: [unknown, string?][] = [
      [r.id], [r.name], [r.sale, MONEY], [r.cost, MONEY],
      ...stores.map((s): [unknown, string] => [r.prices[s] ?? null, MONEY]),
      [f(`IF(COUNT(F${n}:L${n})=0,"",MIN(F${n}:L${n}))`, r.low ?? ''), MONEY],
      [f(`IF(M${n}="","",INDEX($F$${H}:$L$${H},MATCH(M${n},F${n}:L${n},0)))`, r.lowStore ? storeName(r.lowStore) : '')],
      [f(`IF(OR(D${n}="",M${n}=""),"",ROUND(D${n}-M${n},2))`, r.diff ?? ''), MONEY],
      [f(`IF(O${n}="","",O${n}/M${n})`, r.pct ?? ''), PCT],
      [f(`IF(OR(E${n}="",M${n}=""),"",(M${n}-E${n})/M${n})`, r.cost !== null && r.low !== null ? (r.low - r.cost) / r.low : ''), PCT],
      [f(`IF(D${n}="","${STATUS['no-own']}",IF(M${n}="","${STATUS['no-market']}",IF(P${n}>0.02,"${STATUS.above}",IF(P${n}<-0.02,"${STATUS.below}","${STATUS.near}"))))`, STATUS[r.status])],
      [r.supplier], [r.notes.join('، ')],
    ];
    values.forEach(([v, format], c) => {
      const cell = cmp.getCell(n, c + 2);
      cell.value = v as ExcelJS.CellValue;
      body(cell, i, format);
    });
    cmp.getCell(n, 2).numFmt = '@';
    cmp.getRow(n).height = 28;
  });
  cmp.views = [{ rightToLeft: true, showGridLines: false, state: 'frozen', xSplit: 3, ySplit: H }];
  cmp.autoFilter = { from: { row: H, column: 2 }, to: { row: end, column: 20 } };
  cmp.pageSetup.printTitlesRow = `${H}:${H}`;
  for (const k of ['above', 'near', 'below'] as const) {
    cmp.addConditionalFormatting({ ref: `R${H + 1}:R${end}`, rules: [{ type: 'expression', priority: 1, formulae: [`$R${H + 1}="${STATUS[k]}"`], style: { fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: COLORS[k] } } } }] });
  }

  // --- decision page
  const col = (c: string) => `'المقارنة'!$${c}$${H + 1}:$${c}$${end}`;
  const headline = (row: number, text: string): void => {
    const c = sum.getCell(row, 2);
    c.value = text;
    c.font = font(14, true);
    for (let i = 2; i <= 7; i++) sum.getCell(row, i).border = { bottom: { style: 'thin', color: { argb: GOLD } } };
  };
  const above = d.rows.filter((r) => r.status === 'above');
  const count = (s: keyof typeof STATUS): number => d.rows.filter((r) => r.status === s).length;
  const under = d.rows.filter((r) => r.underCost).length;
  headline(4, 'القرار / Decision');
  const suspects = d.rows.filter((r) => r.suspect).length;
  const chip = sum.getCell('G4');
  chip.value = { formula: `IF(COUNTIF(${col('T')},"*فرق كبير*")=0,"✔ البيانات سليمة","✖ "&COUNTIF(${col('T')},"*فرق كبير*")&" مطابقة للمراجعة")`, result: suspects ? `✖ ${suspects} مطابقة للمراجعة` : '✔ البيانات سليمة' };
  chip.font = font(10, true, suspects ? 'FFB91C1C' : 'FF15803D');
  chip.alignment = { horizontal: 'center', vertical: 'middle', readingOrder: 'rtl' };
  sum.pageSetup.fitToHeight = 1;
  sum.mergeCells('B5:G5');
  sum.getCell('B5').value = 'لمسؤول التسعير والمشتريات: أي الأصناف ينزل سعرها، وأيها نتفاوض عليه مع المورد.';
  sum.getCell('B5').font = font(11);
  sum.getCell('B5').alignment = { horizontal: 'right', readingOrder: 'rtl' };
  const compared = count('above') + count('near') + count('below');
  const kpis: [string, string, number, string][] = [
    ['▲ أغلى من السوق', `COUNTIF(${col('R')},"${STATUS.above}")`, count('above'), INT],
    ['● نفس السعر', `COUNTIF(${col('R')},"${STATUS.near}")`, count('near'), INT],
    ['▼ أرخص من السوق', `COUNTIF(${col('R')},"${STATUS.below}")`, count('below'), INT],
    ['السوق تحت تكلفتي', `COUNTIF(${col('Q')},"<0")`, under, INT],
    ['أصناف لها مقارنة', `COUNT(${col('P')})`, compared, INT],
    ['نسبة الأغلى', 'IFERROR(B8/F8,0)', compared ? count('above') / compared : 0, PCT],
  ];
  sum.getRow(7).height = 20;
  sum.getRow(8).height = 34;
  kpis.forEach(([label, formula, result, format], i) => {
    const a = sum.getCell(7, i + 2);
    const b = sum.getCell(8, i + 2);
    a.value = label;
    a.font = font(9, false, GREY);
    b.value = { formula, result };
    b.font = font(20, true);
    b.numFmt = format;
    for (const c of [a, b]) { c.fill = fill(PAPER); c.alignment = { horizontal: 'center', vertical: 'middle' }; }
  });
  headline(10, 'أهم الاستثناءات / Top exceptions: الأعلى عن السوق');
  table(sum, 11, ['المنتج / Product', 'سعري / My price', 'السوق / Market', 'الفرق % / Diff %', 'المتجر / Store', 'المورد / Supplier']);
  const top = above.sort((a, b) => b.pct! - a.pct!).slice(0, 10);
  // The comparison is sorted by the same rule, so the first rows there are these
  top.forEach((r, i) => {
    const src = (c: string, result: unknown) => ({ formula: `'المقارنة'!${c}${H + 1 + i}`, result: result as string | number });
    const cells: [unknown, string?][] = [[src('C', r.name)], [src('D', r.sale), MONEY], [src('M', r.low), MONEY], [src('P', r.pct), PCT], [src('N', r.lowStore ? storeName(r.lowStore) : '')], [src('S', r.supplier)]];
    cells.forEach(([v, format], c) => {
      const cell = sum.getCell(12 + i, c + 2);
      cell.value = v as ExcelJS.CellValue;
      body(cell, i, format);
    });
    sum.getRow(12 + i).height = 30;
  });
  if (!top.length) { sum.getCell('B12').value = 'لا يوجد صنف أغلى من السوق'; sum.getCell('B12').font = font(11); }
  const a = 13 + Math.max(top.length, 1);
  headline(a, 'الإجراء المقترح / Next action');
  sum.mergeCells(a + 1, 2, a + 1, 7);
  const act = sum.getCell(a + 1, 2);
  act.value = {
    formula: `"راجع أول 10 أصناف أغلى من السوق قبل أي تعديل، وابدأ بالتفاوض على "&E8&" صنف سعر السوق فيها أقل من تكلفتك."`,
    result: `راجع أول 10 أصناف أغلى من السوق قبل أي تعديل، وابدأ بالتفاوض على ${under} صنف سعر السوق فيها أقل من تكلفتك.`,
  };
  act.font = font(12, true);
  act.fill = fill(PAPER);
  act.alignment = { vertical: 'middle', horizontal: 'right', wrapText: true, readingOrder: 'rtl' };
  const gold = { style: 'medium', color: { argb: GOLD } } as const;
  act.border = { top: gold, bottom: gold, left: gold, right: gold };
  sum.getRow(a + 1).height = 38;
  const foot = (ws: ExcelJS.Worksheet, row: number, to: number): void => {
    ws.mergeCells(row, 2, row, to);
    const c = ws.getCell(row, 2);
    c.value = basis;
    c.font = font(9, false, GREY);
    c.alignment = { horizontal: 'right', wrapText: true, readingOrder: 'rtl', vertical: 'top' };
    ws.getRow(row).height = 28;
  };
  foot(sum, a + 3, 7);
  foot(cmp, end + 2, 20);

  // --- changes
  table(chg, 4, ['التاريخ / Date', 'الباركود / Barcode', 'المنتج / Product', 'المتجر / Store', 'قبل / Before', 'بعد / After', 'التغير % / Change %']);
  events.forEach((e, i) => {
    const n = 5 + i;
    const cells: [unknown, string?][] = [[e.t.slice(0, 10)], [e.id], [e.name], [storeName(e.store)], [e.from, MONEY], [e.to, MONEY], [{ formula: `IFERROR(G${n}/F${n}-1,"")`, result: e.to / e.from - 1 }, PCT]];
    cells.forEach(([v, format], c) => {
      const cell = chg.getCell(n, c + 2);
      cell.value = v as ExcelJS.CellValue;
      body(cell, i, format);
    });
    chg.getRow(n).height = 28;
  });
  if (!events.length) { chg.getCell('D5').value = 'لم يتغير أي سعر بين الفحوصات حتى الآن'; chg.getCell('D5').font = font(11); }
  chg.views = [{ rightToLeft: true, showGridLines: false, state: 'frozen', ySplit: 4 }];
  foot(chg, 6 + Math.max(events.length, 1), 8);
  return book.xlsx.writeBuffer();
}

export async function makeReport(d: Comparison, events: PriceEvent[]): Promise<void> {
  const url = URL.createObjectURL(new Blob([await buildReport(d, events)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `rasad-report-${new Date().toISOString().slice(0, 10)}.xlsx`;
  document.body.append(link);
  link.click(); // on the phone this opens the share sheet (ui.ts)
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
