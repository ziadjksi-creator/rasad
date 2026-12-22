/** Reads the user's price list out of any workbook whose header names a barcode and a sale price. */
import * as XLSX from 'xlsx';
import { barKey } from './bar-key';
import type { OwnData } from './own';

const num = (v: unknown): number => {
  const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/[^\d.]/g, ''));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0;
};
const COLUMNS: Record<'code' | 'sale' | 'cost' | 'supplier', RegExp[]> = {
  code: [/^الرمز الخطي$/, /باركود|barcode|\bean\b|my id/i],
  sale: [/سعر البيع الحالي/, /سعر البيع|sale price|selling price/i, /^(?:ال)?سعر(?:ي)?$|^price$/i],
  cost: [/[اآ]خر تكلفة/, /تكلفة|تكلفه|cost/i],
  supplier: [/مورد|supplier|vendor/i],
};
const pick = (head: string[], res: RegExp[]): number => {
  for (const re of res) {
    const i = head.findIndex((h) => re.test(h));
    if (i >= 0) return i;
  }
  return -1;
};

export function parseOwn(buf: ArrayBuffer, file: string): OwnData {
  const book = XLSX.read(buf, { dense: true, cellFormula: false, cellHTML: false, cellText: false, cellStyles: false });
  for (const name of book.SheetNames) {
    const rows = XLSX.utils.sheet_to_json<unknown[]>(book.Sheets[name], { header: 1, raw: true, blankrows: false });
    for (let h = 0; h < Math.min(rows.length, 15); h++) {
      const head = Array.from(rows[h] || [], (c) => String(c ?? '').trim());
      const code = pick(head, COLUMNS.code);
      const sale = pick(head, COLUMNS.sale);
      if (code < 0 || sale < 0) continue;
      const cost = pick(head, COLUMNS.cost);
      const supplier = pick(head, COLUMNS.supplier);
      const names = new Map<string, number>();
      const out: OwnData['rows'] = {};
      for (const r of rows.slice(h + 1)) {
        const key = barKey(r[code]);
        const price = num(r[sale]);
        if (key.length < 4 || !price || out[key]) continue;
        const who = supplier < 0 ? '' : String(r[supplier] ?? '').trim();
        if (who && !names.has(who)) names.set(who, names.size);
        out[key] = [price, cost < 0 ? 0 : num(r[cost]), who ? names.get(who)! : -1];
      }
      if (Object.keys(out).length) return { file, at: new Date().toISOString(), rows: out, suppliers: [...names.keys()] };
    }
  }
  throw new Error('لم أجد عمود باركود وعمود سعر بيع في الملف');
}
