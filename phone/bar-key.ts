/** Same barcode however a file wrote it: number, text, spaces, leading zeros. */
export const barKey = (v: unknown): string => String(v ?? '').replace(/[^0-9A-Za-z]/g, '').toUpperCase().replace(/^0+/, '');
