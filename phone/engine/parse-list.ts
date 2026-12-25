/** Finds the barcodes, names, prices and stock in whatever file the user has. */
import type { ProductItem } from '../types';
import { barKey, checks } from '../bar-key';
import type { OwnData } from './own';
import { openWorkbook, type Cell } from './sheet';

export interface Parsed { file: string; items: ProductItem[]; /** in stock, by place in `items`; null when the file does not say */ qty: number[] | null; own: OwnData | null; rows: number; /** barcodes Excel had already cut short (6.28E+12): nothing can bring the digits back */ broken: number; /** the last digit does not fit the others: mistyped, or the user's own code */ odd: number }

const latin = (s: string): string => s.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
const money = (v: Cell | undefined): number => {
  const n = typeof v === 'number' ? v : Number(latin(String(v ?? '')).replace('٫', '.').replace(/[^\d.]/g, ''));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0;
};
/** 6.28E+12 as text has lost its last digits; 6.281006438828E+12 has not. */
const isCut = (s: string): boolean => { const m = /^(\d+)(?:\.(\d+))?e\+(\d+)$/i.exec(s); return Boolean(m && Number(m[3]) >= 7 && (m[2]?.length ?? 0) < Number(m[3])); };
/** Written as a number, as text, or as 3.61034E+12. */
export const codeOf = (v: Cell | undefined): string => {
  if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? v.toFixed(0) : '';
  const s = latin(String(v ?? '')).trim().replace(/^["']|["']$/g, '').trim();
  if (/^\d+(?:\.\d+)?e\+\d+$/i.test(s)) return isCut(s) ? '' : Number(s).toFixed(0);
  return s.replace(/\.0+$/, '');
};
const good = (id: string): boolean => id.length >= 4 && id.length <= 64 && /^[\w-]+$/.test(id) && /\d/.test(id);

type Field = 'code' | 'name' | 'brand' | 'category' | 'size' | 'sale' | 'cost' | 'supplier' | 'qty';
const COLUMNS: Record<Field, RegExp[]> = {
  code: [/^الرمز الخطي$/, /باركود|barcode|\bean\b|\bgtin\b|my id/i, /^(?:رمز|كود|رقم) ?(?:ال)?(?:صنف|منتج|ماده|مادة)$|^(?:id|sku|code|الرمز|الكود|كود)$/i],
  name: [/^(?:المادة - الاسم|اسم (?:ال)?(?:صنف|منتج|مادة|ماده))/, /product name|item name|description|my product/i, /الاسم|اسم|المنتج|الصنف|وصف|product|title|name/i],
  brand: [/ماركة|ماركه|علامة|براند|brand/i],
  category: [/^(?:ال)?قسم$|فئة|فئه|تصنيف|category|department/i],
  size: [/^(?:ال)?حجم$|^size$/i],
  sale: [/سعر البيع الحالي/, /سعر البيع|sale price|selling price/i, /سعر المستهلك|سعر الوحدة|retail price|unit price|\brsp\b|\brrp\b/i, /^(?:ال)?سعر(?:ي)?$|^price$/i],
  cost: [/[اآ]خر تكلفة/, /تكلفة|تكلفه|cost/i, /سعر الشراء|purchase price|buying price/i],
  supplier: [/مورد|supplier|vendor/i],
  qty: [/^الكمية المتوفرة$|^الكمية المتاحة$/, /رصيد|مخزون|stock|qty|quantity|الكمية|الكميه/i],
};
type Map9 = Partial<Record<Field, number>>;
export function columnsOf(head: string[]): Map9 {
  const out: Map9 = {};
  const used = new Set<number>();
  for (const f of Object.keys(COLUMNS) as Field[]) {
    for (const re of COLUMNS[f]) {
      const i = head.findIndex((h, k) => !used.has(k) && re.test(h));
      if (i >= 0) { out[f] = i; used.add(i); break; }
    }
  }
  return out;
}

/** Collects rows until told to finish; the first rows are looked at for headings. */
export function collector(file: string): { row(cells: Cell[]): void; done(): Parsed } {
  let cols: Map9 | null = null;
  const early: Cell[][] = [];
  const items: ProductItem[] = [];
  const qty: number[] = [];
  const seen = new Map<string, number>();
  const rows: OwnData['rows'] = {};
  const suppliers = new Map<string, number>();
  let count = 0;
  let broken = 0;
  const cell = (c: Cell[], f: Field): Cell | undefined => (cols![f] === undefined ? undefined : c[cols![f]!]);
  const take = (c: Cell[]): void => {
    const raw = cell(c, 'code');
    const id = codeOf(raw);
    if (!good(id)) { if (!id && raw && isCut(latin(String(raw)).trim())) broken++; return; }
    count++;
    const stock = Math.round(Number(cell(c, 'qty')) || 0);
    const sale = money(cell(c, 'sale'));
    const at = seen.get(id);
    // The same barcode twice: the line that is in stock speaks for it
    if (at !== undefined && !(stock > (qty[at] ?? 0))) return;
    const name = String(cell(c, 'name') ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
    const word = (f: Field): string => String(cell(c, f) ?? '').trim().slice(0, 80);
    const item = { id, name: name || `منتج باركود ${id}`, brand: word('brand'), category: word('category'), size: word('size') };
    if (at === undefined) { seen.set(id, items.length); items.push(item); qty.push(stock); } else { items[at] = item; qty[at] = stock; }
    if (sale) {
      const who = word('supplier');
      if (who && !suppliers.has(who)) suppliers.set(who, suppliers.size);
      rows[barKey(id)] = [sale, money(cell(c, 'cost')), who ? suppliers.get(who)! : -1];
    }
  };
  /** No headings at all: the column whose cells look like barcodes, and the one with words. */
  const guess = (): Map9 => {
    const width = Math.max(0, ...early.map((r) => r.length));
    const share = (k: number, test: (c: Cell) => boolean): number => early.filter((r) => r[k] != null && test(r[k])).length;
    const best = (test: (c: Cell) => boolean): number | undefined => {
      const at = Array.from({ length: width }, (_, k) => k).sort((a, b) => share(b, test) - share(a, test))[0];
      return at !== undefined && share(at, test) > 0 ? at : undefined;
    };
    return { code: best((c) => /^\d{8,14}$/.test(codeOf(c))) ?? best((c) => good(codeOf(c))), name: best((c) => typeof c === 'string' && /[\p{L}]{3}/u.test(c)) };
  };
  const settle = (): void => {
    for (let h = 0; h < early.length; h++) {
      const found = columnsOf(Array.from(early[h], (c) => String(c ?? '').trim()));
      if (found.code !== undefined && (found.name !== undefined || found.sale !== undefined || early[h].filter((c) => c != null && c !== '').length <= 2)) {
        cols = found;
        early.splice(0, h + 1);
        break;
      }
    }
    cols ??= guess();
    for (const c of early) take(c);
    early.length = 0;
  };
  return {
    row(cells) {
      if (cols) return take(cells);
      early.push(cells);
      if (early.length >= 20) settle();
    },
    done() {
      if (!cols) settle();
      const own = Object.keys(rows).length ? { file, at: new Date().toISOString(), rows, suppliers: [...suppliers.keys()] } : null;
      return { file, items, qty: cols!.qty === undefined ? null : qty, own, rows: count, broken, odd: items.reduce((a, x) => a + +!checks(x.id), 0) };
    },
  };
}

/** Text files and pasted lines: tab, semicolon or comma between the columns, quotes allowed. */
export function parseText(raw: string, file = ''): Parsed {
  const c = collector(file);
  const lines = raw.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
  const mark = ['\t', ';', ','].find((m) => lines.slice(0, 20).filter((l) => l.includes(m)).length > lines.slice(0, 20).length / 2);
  // Nothing but barcodes, on one line or many
  if (!mark || lines.every((l) => l.split(/[\s,;،]+/).every((t) => !t || /^\d{6,14}$/.test(latin(t))))) {
    if (lines.every((l) => l.split(/[\s,;،]+/).filter(Boolean).every((t) => good(latin(t))))) {
      for (const t of lines.flatMap((l) => l.split(/[\s,;،]+/)).filter(Boolean)) c.row([latin(t)]);
      return c.done();
    }
  }
  // A line of its own shape: its barcode wherever it stands, and the rest is the name
  const loose = (l: string): string[] => {
    const w = l.trim().split(/\s+/);
    const at = Math.max(0, w.findIndex((x) => /^\d{8,14}$/.test(latin(x))));
    return [w[at], w.filter((_, i) => i !== at).join(' ')];
  };
  for (const l of lines) c.row(mark && (l.includes(mark) || lines.length < 2) ? cut(l, mark) : loose(l));
  return c.done();
}
function cut(line: string, mark: string): string[] {
  if (!line.includes('"')) return line.split(mark);
  const out: string[] = [];
  let field = '';
  let inside = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') { if (inside && line[i + 1] === '"') { field += '"'; i++; } else inside = !inside; } else if (ch === mark && !inside) { out.push(field); field = ''; } else field += ch;
  }
  out.push(field);
  return out;
}

export async function parseFile(file: File, progress?: (share: number) => void): Promise<Parsed> {
  const head = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  if (head[0] === 0x50 && head[1] === 0x4b) {
    const book = await openWorkbook(file);
    // The first sheet that has barcodes in it
    for (let s = 0; s < book.sheets.length; s++) {
      const c = collector(file.name);
      let n = 0;
      let any = 0;
      await book.read(s, (cells) => {
        c.row(cells);
        if (cells.some((x) => /^\d{8,14}$/.test(codeOf(x)))) any++;
        return !(++n === 60 && !any);
      }, (p) => progress?.(p));
      const out = c.done();
      if (out.items.length) return out;
    }
    throw new Error('لم أجد باركودات في الملف');
  }
  if (head[0] === 0xd0 && head[1] === 0xcf) { // the old .xls
    const XLSX = await import('xlsx');
    const wb = XLSX.read(await file.arrayBuffer(), { dense: true, cellFormula: false, cellHTML: false, cellText: false });
    for (const name of wb.SheetNames) {
      const c = collector(file.name);
      for (const r of XLSX.utils.sheet_to_json<Cell[]>(wb.Sheets[name], { header: 1, raw: true, blankrows: false })) c.row(r);
      const out = c.done();
      if (out.items.length) return out;
    }
    throw new Error('لم أجد باركودات في الملف');
  }
  const out = parseText(await file.text(), file.name);
  if (!out.items.length) throw new Error('لم أجد باركودات في الملف');
  return out;
}
