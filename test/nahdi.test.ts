import assert from 'node:assert/strict';
import test from 'node:test';
import { NahdiIndex, type NahdiItem } from '../phone/overlay/nahdi-match';
import { NAHDI } from './mock-stores';

const ix = NahdiIndex.build(NAHDI.map((x): NahdiItem => ({ ...x, original: null, img: null, inStock: true })));
const check = async (own: string | null, official: string[], verdict: string, sku?: string) => {
  const m = (await ix).match(own, official);
  assert.equal(`${m.verdict} ${m.best?.item.sku ?? ''}`.trim(), `${verdict} ${sku ?? ''}`.trim(), `${own} / ${official}`);
};
test('the official name of the barcode finds it', () => check(null, ['شامبو شعر ايلفيف جليكوليك جلوس لتلميع الشعر من لوريال - 400مل'], 'sure', '102'));
test('sizes and types stay apart', async () => {
  await check('شامبو لوريال جليكو جلوس 200 مل', [], 'sure', '103');
  await check('بلسم لوريال جليكو جلوس 360 مل', [], 'sure', '104');
  await check('شامبو لوريال جليكو جلوس 700 مل', [], 'none');
});
test('pure and moisture hyaluron are two products', () =>
  check('شامبو شعر لوريال بحمض الساليسيليك والهيالورنيك للترطيب 600مل', ['شامبو شعر ايلفيف هيالورون نقي 600 مل من لوريال'], 'sure', '105'));
test('a slightly different size is asked about, never assumed', () => check('شامبو لوريال جليكو جلوس 210 مل', [], 'doubt', '103'));
test('the exact size wins over the near one', () =>
  check('شامبو شعر كلير رياضي رجال 190مل', ['كلير للرجال شامبو المنثول المنعش 190 مل'], 'sure', '107'));
test('a range named without its parent brand scores in full', () =>
  check('شامبو لوريال باريس الفيف هيالورون بيور 600 مل', [], 'sure', '105'));
