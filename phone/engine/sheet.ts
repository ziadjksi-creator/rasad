/**
 * Reads a workbook row by row without ever holding it whole: his full stock report is 117 MB of XML, more than
 * a phone page may have in memory. The zip is unpacked as it streams, and only the wanted columns are kept.
 */
import { Unzip, UnzipInflate } from 'fflate';

export type Cell = string | number | null;
/** Return false to stop reading. */
export type OnRow = (cells: Cell[], row: number) => boolean | void;

const entity: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const text = (s: string): string => (s.includes('&') ? s.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (_, h, d, n) => (h ? String.fromCodePoint(parseInt(h, 16)) : d ? String.fromCodePoint(Number(d)) : entity[n] ?? '')) : s);
const plainText = (xml: string): string => {
  let out = '';
  for (const m of xml.replace(/<rPh[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)) out += m[1];
  return text(out);
};
const column = (ref: string): number => {
  let n = 0;
  for (let i = 0; i < ref.length; i++) {
    const c = ref.charCodeAt(i);
    if (c < 65) break;
    n = n * 26 + c - 64;
  }
  return n - 1;
};

/** Streams the named files of a zip through `take`, a piece of text at a time. */
async function unzip(file: Blob, want: (name: string) => ((piece: string, last: boolean) => boolean | void) | null, progress?: (share: number) => void): Promise<void> {
  let stop = false;
  let failed: Error | null = null;
  const z = new Unzip((f) => {
    const take = want(f.name);
    if (!take) return;
    const dec = new TextDecoder();
    f.ondata = (err, data, final) => {
      if (err) { failed = err; stop = true; return; }
      if (stop) return;
      if (take(dec.decode(data, { stream: !final }), final) === false) stop = true;
    };
    f.start();
  });
  z.register(UnzipInflate);
  const STEP = 1 << 18;
  for (let at = 0; at < file.size && !stop; at += STEP) {
    const part = new Uint8Array(await file.slice(at, at + STEP).arrayBuffer());
    z.push(part, at + STEP >= file.size);
    progress?.(Math.min(1, (at + STEP) / file.size));
  }
  if (failed) throw failed;
}

export interface Workbook { sheets: { name: string; file: string }[]; read(sheet: number, onRow: OnRow, progress?: (share: number) => void): Promise<void> }
export async function openWorkbook(file: Blob): Promise<Workbook> {
  let book = '';
  let rels = '';
  const shared: string[] = [];
  let rest = '';
  const strings = (piece: string): void => {
    rest += piece;
    const end = rest.lastIndexOf('</si>');
    if (end < 0) return;
    for (const m of rest.slice(0, end + 5).matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)) {
      const one = /^<t(?:\s[^>]*)?>([^<]*)<\/t>$/.exec(m[1] ?? '');
      shared.push(one ? text(one[1]) : plainText(m[1] ?? ''));
    }
    rest = rest.slice(end + 5);
  };
  await unzip(file, (n) => (n === 'xl/workbook.xml' ? (s) => void (book += s) : n === 'xl/_rels/workbook.xml.rels' ? (s) => void (rels += s) : n === 'xl/sharedStrings.xml' ? strings : null));
  const attr = (xml: string, name: string): string => new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(xml)?.[1] ?? '';
  const target = new Map([...rels.matchAll(/<Relationship\s([^>]*)>/g)].map((m) => [attr(m[1], 'Id'), attr(m[1], 'Target').replace(/^\/?(?:xl\/)?/, 'xl/')]));
  const sheets = [...book.matchAll(/<sheet\s([^>]*)>/g)].map((m) => ({ name: text(attr(m[1], 'name')), file: target.get(attr(m[1], 'r:id')) ?? '' })).filter((s) => s.file);
  if (!sheets.length) throw new Error('الملف ليس ملف إكسيل صالحاً');
  return {
    sheets,
    async read(sheet, onRow, progress) {
      let buf = '';
      let n = 0;
      const CELL = /<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
      const rows = (piece: string): boolean | void => {
        buf += piece;
        const end = buf.lastIndexOf('</row>');
        if (end < 0) return;
        const done = buf.slice(0, end);
        buf = buf.slice(end + 6);
        for (const xml of done.split('</row>')) {
          const from = xml.indexOf('<row');
          if (from < 0) continue;
          const cells: Cell[] = [];
          for (const m of xml.slice(from).matchAll(CELL)) {
            const at = column(attr(m[1], 'r'));
            const t = attr(m[1], 't');
            const v = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(m[2] ?? '')?.[1];
            const x: Cell = t === 's' ? shared[Number(v)] ?? null : t === 'inlineStr' ? plainText(m[2]) : v === undefined ? null : t === 'str' || t === 'e' ? text(v) : t === 'b' ? v : Number(v);
            cells[at < 0 ? cells.length : at] = x;
          }
          if (onRow(cells, n++) === false) return false;
        }
      };
      await unzip(file, (name) => (name === sheets[sheet].file ? rows : null), progress);
    },
  };
}
