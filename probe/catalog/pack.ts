/**
 * Many short texts as one block of bytes with their offsets. 200,000 product names kept as ordinary strings
 * would fill the memory a phone gives a page; this way they are one array, saved and loaded in one piece.
 */
export interface Pack { at: Uint32Array; bytes: Uint8Array }

const enc = new TextEncoder();
const dec = new TextDecoder();

export class PackWriter {
  private bytes = new Uint8Array(1 << 14);
  private at: Uint32Array = new Uint32Array(1 << 10);
  private used = 0;
  n = 0;
  add(s: string | undefined): void {
    if (this.n + 2 > this.at.length) {
      const next = new Uint32Array(this.at.length * 2);
      next.set(this.at);
      this.at = next;
    }
    if (s) {
      const need = this.used + s.length * 3;
      if (need > this.bytes.length) this.grow(need);
      this.used += enc.encodeInto(s, this.bytes.subarray(this.used)).written;
    }
    this.at[++this.n] = this.used;
  }
  /** Copies text `i` of another pack without decoding it. */
  copy(p: Pack, i: number): void {
    const from = p.at[i];
    const len = p.at[i + 1] - from;
    if (this.used + len > this.bytes.length) this.grow(this.used + len);
    this.bytes.set(p.bytes.subarray(from, from + len), this.used);
    this.used += len;
    if (this.n + 2 > this.at.length) {
      const next = new Uint32Array(this.at.length * 2);
      next.set(this.at);
      this.at = next;
    }
    this.at[++this.n] = this.used;
  }
  private grow(need: number): void {
    const next = new Uint8Array(Math.max(need, this.bytes.length * 2));
    next.set(this.bytes.subarray(0, this.used));
    this.bytes = next;
  }
  done(): Pack {
    return { at: this.at.slice(0, this.n + 1), bytes: this.bytes.slice(0, this.used) };
  }
}
export const packOf = (list: Iterable<string | undefined>): Pack => {
  const w = new PackWriter();
  for (const s of list) w.add(s);
  return w.done();
};
export const emptyPack = (): Pack => ({ at: new Uint32Array(1), bytes: new Uint8Array(0) });
export const textAt = (p: Pack, i: number): string => (p.at[i + 1] > p.at[i] ? dec.decode(p.bytes.subarray(p.at[i], p.at[i + 1])) : '');
export const packSize = (p: Pack): number => p.at.length - 1;

/** A growing list of whole numbers. */
export class Ints {
  private a = new Int32Array(1 << 10);
  n = 0;
  push(v: number): void {
    if (this.n === this.a.length) {
      const next = new Int32Array(this.a.length * 2);
      next.set(this.a);
      this.a = next;
    }
    this.a[this.n++] = v;
  }
  done(): Int32Array { return this.a.slice(0, this.n); }
}
