import assert from 'node:assert/strict';
import test from 'node:test';
import * as XLSX from 'xlsx';
import { compare } from '../phone/own';
import { parseOwn } from '../phone/own-parse';

const sheet = (rows: unknown[][]): ArrayBuffer => {
  const b = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(b, XLSX.utils.aoa_to_sheet(rows), 's');
  return XLSX.write(b, { type: 'array', bookType: 'xlsx' });
};
const own = parseOwn(sheet([
  ['تقرير'], ['#', 'الرمز الخطي', 'اخر مورد', 'اخر سعر شراء', 'اخر تكلفة', 'سعر البيع الحالي', 'الرمز الخطي بوحدة التقارير'],
  [1, '0036103406738', 'شركة أ', 9, 12.26, 14.99, '999'], [2, 6281006438828, 'شركة ب', 9, 0, 20, ''], [3, '555555', '', 1, 1, 0, ''],
]), 'f.xlsx');
const store = (price: number, matchMethod = 'barcode', inStock: boolean | null = true) => ({ found: true, price, matchMethod, inStock });
const rec = (stores: object) => ({ stores }) as never;
const item = (id: string) => ({ id, name: id }) as never;

test('the purchase-limit sheet is read by its headers', () => {
  assert.deepEqual(own.rows, { '36103406738': [14.99, 12.26, 0], '6281006438828': [20, 0, 1] });
  assert.throws(() => parseOwn(sheet([['a', 'b'], [1, 2]]), 'x.xlsx'), /باركود/);
});
test('only sure, buyable prices decide', () => {
  const r = compare(item('36103406738'), rec({ nahdi: store(5, 'name_fuzzy'), niceone: store(6, 'barcode', false), careoutlet: store(12), daralamirat: store(13, 'name_exact') }), own, false);
  assert.deepEqual([r.low, r.lowStore, r.diff, r.status, r.underCost, r.notes.length], [12, 'careoutlet', 2.99, 'above', true, 2]);
});
test('statuses', () => {
  const s = (price: number) => compare(item('6281006438828'), rec({ nahdi: store(price) }), own, false).status;
  assert.deepEqual([s(20.2), s(25), s(15)], ['near', 'below', 'above']);
  assert.equal(compare(item('6281006438828'), null, own, false).status, 'no-market');
  assert.equal(compare(item('777777'), null, own, false).status, 'no-own');
  assert.equal(compare(item('36103406738'), rec({ nahdi: store(13) }), own, true).underCost, true, 'cost with VAT is 14.10');
});
