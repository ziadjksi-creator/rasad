/**
 * Writes a workbook as a stream: 80,000 rows never exist as objects, only as the few hundred being written.
 * Just what the reports need: styles, formulas with their results, frozen panes, filters, coloured statuses.
 */
import { ZipFile } from './zip';

export interface Style { size?: number; bold?: boolean; color?: string; fill?: string; format?: string; align?: 'right' | 'center' | 'left'; wrap?: boolean; top?: boolean; border?: { [side in 'left' | 'right' | 'top' | 'bottom']?: [string, string] }; link?: boolean }
/** [value, style] or [formula result, style, formula] */
export type Cell = [string | number | null, number, string?];

export const esc = (s: string): string => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const col = (n: number): string => (n > 26 ? col(Math.floor((n - 1) / 26)) : '') + String.fromCharCode(65 + ((n - 1) % 26));

export class Styles {
  private known = new Map<string, number>();
  private list: Style[] = [{}];
  constructor() { this.known.set('{}', 0); }
  of(s: Style): number {
    const k = JSON.stringify(s);
    let id = this.known.get(k);
    if (id === undefined) { id = this.list.length; this.known.set(k, id); this.list.push(s); }
    return id;
  }
  /** `marks`: fills for conditional formats, by order. */
  xml(marks: string[]): string {
    const table = <T>(pick: (s: Style) => T, first: T[]): { xml: T[]; at: number[] } => {
      const seen = new Map<string, number>(first.map((x, i) => [JSON.stringify(x), i]));
      const xml = [...first];
      const at = this.list.map((s) => { const v = pick(s); const k = JSON.stringify(v); let i = seen.get(k); if (i === undefined) { i = xml.length; seen.set(k, i); xml.push(v); } return i; });
      return { xml, at };
    };
    const fonts = table((s) => `<font>${s.bold ? '<b/>' : ''}${s.link ? '<u/>' : ''}<sz val="${s.size ?? 10}"/><color rgb="FF${s.color ?? '14213D'}"/><name val="Arial"/></font>`, []);
    const fills = table((s) => (s.fill ? `<fill><patternFill patternType="solid"><fgColor rgb="FF${s.fill}"/><bgColor indexed="64"/></patternFill></fill>` : '<fill><patternFill patternType="none"/></fill>'), ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>']);
    const borders = table((s) => `<border>${(['left', 'right', 'top', 'bottom'] as const).map((k) => (s.border?.[k] ? `<${k} style="${s.border[k]![0]}"><color rgb="FF${s.border[k]![1]}"/></${k}>` : `<${k}/>`)).join('')}<diagonal/></border>`, ['<border><left/><right/><top/><bottom/><diagonal/></border>']);
    const formats = [...new Set(this.list.map((s) => s.format).filter((f): f is string => Boolean(f) && f !== '@'))];
    const cell = (s: Style, i: number): string => {
      const f = !s.format ? 0 : s.format === '@' ? 49 : 164 + formats.indexOf(s.format);
      const a = s.align || s.wrap || s.top ? `<alignment${s.align ? ` horizontal="${s.align}"` : ''} vertical="${s.top ? 'top' : 'center'}"${s.wrap ? ' wrapText="1"' : ''} readingOrder="2"/>` : '<alignment vertical="center"/>';
      return `<xf numFmtId="${f}" fontId="${fonts.at[i]}" fillId="${fills.at[i]}" borderId="${borders.at[i]}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">${a}</xf>`;
    };
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">`
      + (formats.length ? `<numFmts count="${formats.length}">${formats.map((f, i) => `<numFmt numFmtId="${164 + i}" formatCode="${esc(f)}"/>`).join('')}</numFmts>` : '')
      + `<fonts count="${fonts.xml.length}">${fonts.xml.join('')}</fonts><fills count="${fills.xml.length}">${fills.xml.join('')}</fills><borders count="${borders.xml.length}">${borders.xml.join('')}</borders>`
      + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
      + `<cellXfs count="${this.list.length}">${this.list.map(cell).join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>`
      + `<dxfs count="${marks.length}">${marks.map((m) => `<dxf><fill><patternFill patternType="solid"><fgColor rgb="FF${m}"/><bgColor rgb="FF${m}"/></patternFill></fill></dxf>`).join('')}</dxfs></styleSheet>`;
  }
}

export interface Sheet {
  name: string; tab: string; widths: number[];
  freeze?: { x: number; y: number }; filter?: string; merges?: string[]; onePage?: boolean; titleRow?: number;
  /** text in column -> which mark */ marks?: { ref: string; column: string; first: number; when: [string, number][] };
  /** rows in rising order; a height of 0 leaves it to Excel */
  rows: Iterable<{ n: number; height?: number; cells: Map<number, Cell> | (Cell | null)[] }>;
}
const cellXml = (c: Cell, ref: string): string => {
  const [v, s, f] = c;
  const st = s ? ` s="${s}"` : '';
  if (f !== undefined) return typeof v === 'number' ? `<c r="${ref}"${st}><f>${esc(f)}</f><v>${v}</v></c>` : `<c r="${ref}"${st} t="str"><f>${esc(f)}</f><v>${esc(String(v ?? ''))}</v></c>`;
  if (v === null || v === '') return `<c r="${ref}"${st}/>`;
  if (typeof v === 'number') return `<c r="${ref}"${st}><v>${v}</v></c>`;
  return `<c r="${ref}"${st} t="inlineStr"><is><t${/^\s|\s$/.test(v) ? ' xml:space="preserve"' : ''}>${esc(v)}</t></is></c>`;
};

/** `styles` is read at the end, after every row has asked for its own. */
export async function writeWorkbook(sheets: Sheet[], styles: Styles, marks: string[], progress?: (rows: number) => void): Promise<Blob> {
  const zip = new ZipFile();
  const file = (name: string, text: string): void => {
    const z = zip.open(name);
    z.push(text);
    z.end();
  };
  const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  file('[Content_Types].xml', `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`);
  file('_rels/.rels', `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
  const quoted = (n: string): string => `'${n.replace(/'/g, "''")}'`;
  const names = sheets.flatMap((s, i) => [
    ...(s.filter ? [`<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">${esc(`${quoted(s.name)}!${s.filter.replace(/([A-Z]+)(\d+)/g, '$$$1$$$2')}`)}</definedName>`] : []),
    ...(s.titleRow ? [`<definedName name="_xlnm.Print_Titles" localSheetId="${i}">${esc(`${quoted(s.name)}!$${s.titleRow}:$${s.titleRow}`)}</definedName>`] : []),
  ]);
  file('xl/workbook.xml', `${XML}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${REL}"><bookViews><workbookView activeTab="0"/></bookViews><sheets>${sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>${names.length ? `<definedNames>${names.join('')}</definedNames>` : ''}<calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`);
  file('xl/_rels/workbook.xml.rels', `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>`);
  let total = 0;
  for (const [i, s] of sheets.entries()) {
    const z = zip.open(`xl/worksheets/sheet${i + 1}.xml`);
    const pane = s.freeze ? `<pane${s.freeze.x ? ` xSplit="${s.freeze.x}"` : ''} ySplit="${s.freeze.y}" topLeftCell="${col(s.freeze.x + 1)}${s.freeze.y + 1}" activePane="${s.freeze.x ? 'bottomLeft' : 'bottomLeft'}" state="frozen"/>`.replace('activePane="bottomLeft"', s.freeze.x ? 'activePane="bottomRight"' : 'activePane="bottomLeft"') : '';
    let out = `${XML}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr><tabColor rgb="FF${s.tab}"/><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView showGridLines="0" rightToLeft="1"${i === 0 ? ' tabSelected="1"' : ''} workbookViewId="0">${pane}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>${s.widths.map((w, k) => `<col min="${k + 1}" max="${k + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>`;
    for (const r of s.rows) {
      let cells = '';
      if (Array.isArray(r.cells)) r.cells.forEach((c, k) => { if (c) cells += cellXml(c, `${col(k + 1)}${r.n}`); });
      else for (const [k, c] of [...r.cells].sort((a, b) => a[0] - b[0])) cells += cellXml(c, `${col(k)}${r.n}`);
      out += `<row r="${r.n}"${r.height ? ` ht="${r.height}" customHeight="1"` : ''}>${cells}</row>`;
      if (out.length > 200_000) {
        z.push(out);
        out = '';
        progress?.(total);
        await new Promise((ok) => setTimeout(ok)); // the engine stays reachable meanwhile
      }
      total++;
    }
    out += '</sheetData>';
    if (s.filter) out += `<autoFilter ref="${s.filter}"/>`;
    if (s.merges?.length) out += `<mergeCells count="${s.merges.length}">${s.merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>`;
    if (s.marks) out += s.marks.when.map(([t, m], k) => `<conditionalFormatting sqref="${s.marks!.ref}"><cfRule type="expression" dxfId="${m}" priority="${k + 1}"><formula>${esc(`$${s.marks!.column}${s.marks!.first}="${t}"`)}</formula></cfRule></conditionalFormatting>`).join('');
    out += `<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="${s.onePage ? 1 : 0}"/></worksheet>`;
    z.push(out);
    z.end();
  }
  file('xl/styles.xml', styles.xml(marks));
  return zip.done('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
}
