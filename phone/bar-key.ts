/** Same barcode however a file wrote it: number, text, spaces, leading zeros. */
export const barKey = (v: unknown): string => String(v ?? '').replace(/[^0-9A-Za-z]/g, '').toUpperCase().replace(/^0+/, '');
/** The last digit of a barcode is worked out from the others. */
export function checks(code: string): boolean {
  if (!/^(?:\d{8}|\d{12,14})$/.test(code)) return true; // not that kind of code
  const d = Array.from(code, Number).reverse();
  return d.reduce((a, x, i) => a + x * (i % 2 ? 3 : 1), 0) % 10 === 0;
}
