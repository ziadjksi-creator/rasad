/**
 * A plain zip file. Every part's size stands before it: LibreOffice, and some readers on phones, refuse a
 * workbook whose sizes only follow afterwards, which is how a streaming zip writes them.
 */
import { Deflate, strToU8 } from 'fflate';

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const STAMP = ((d: Date): number => ((d.getFullYear() - 1980) << 25) | ((d.getMonth() + 1) << 21) | (d.getDate() << 16) | (d.getHours() << 11) | (d.getMinutes() << 5))(new Date());

export class ZipFile {
  private parts: Uint8Array[] = [];
  private index: Uint8Array[] = [];
  private at = 0;
  private put(b: Uint8Array): void { this.parts.push(b); this.at += b.length; }
  /** One file inside, written piece by piece; the next begins only after `end`. */
  open(name: string): { push(text: string): void; end(): void } {
    const label = strToU8(name);
    const packed: Uint8Array[] = [];
    let crc = ~0;
    let size = 0;
    const z = new Deflate({ level: 6 }, (chunk) => { packed.push(chunk); });
    return {
      push: (text) => {
        const b = strToU8(text);
        for (let i = 0; i < b.length; i++) crc = CRC[(crc ^ b[i]) & 255] ^ (crc >>> 8);
        size += b.length;
        z.push(b);
      },
      end: () => {
        z.push(new Uint8Array(0), true);
        const small = packed.reduce((n, c) => n + c.length, 0);
        // version, flags (names in UTF-8), deflate, time, crc, both sizes, length of the name
        const facts = (v: DataView, o: number): void => { v.setUint16(o, 20, true); v.setUint16(o + 2, 0x800, true); v.setUint16(o + 4, 8, true); v.setUint32(o + 6, STAMP, true); v.setUint32(o + 10, ~crc >>> 0, true); v.setUint32(o + 14, small, true); v.setUint32(o + 18, size, true); v.setUint16(o + 22, label.length, true); };
        const head = new Uint8Array(30 + label.length);
        const h = new DataView(head.buffer);
        h.setUint32(0, 0x04034b50, true);
        facts(h, 4);
        head.set(label, 30);
        const entry = new Uint8Array(46 + label.length);
        const e = new DataView(entry.buffer);
        e.setUint32(0, 0x02014b50, true);
        e.setUint16(4, 20, true);
        facts(e, 6);
        e.setUint32(42, this.at, true);
        entry.set(label, 46);
        this.index.push(entry);
        this.put(head);
        for (const c of packed) this.put(c);
      },
    };
  }
  done(type: string): Blob {
    const from = this.at;
    for (const e of this.index) this.put(e);
    const tail = new DataView(new ArrayBuffer(22));
    tail.setUint32(0, 0x06054b50, true);
    tail.setUint16(8, this.index.length, true);
    tail.setUint16(10, this.index.length, true);
    tail.setUint32(12, this.at - from, true);
    tail.setUint32(16, from, true);
    this.put(new Uint8Array(tail.buffer));
    return new Blob(this.parts as BlobPart[], { type });
  }
}
