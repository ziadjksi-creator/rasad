/** Bringing items in: a file of any size, pasted lines, or one barcode. Also the first screen of a new phone. */
import { type CSSProperties, type ReactNode, useRef, useState } from 'react';
import { checks } from '../bar-key';
import { toast } from '../toast';
import { api, type Brought, buzz, changed, digits, num, readFile, saveFile, useLayer } from './bridge';
import { BarChart3, ClipboardPaste, Download, FileSpreadsheet, Loader2, RotateCcw, ScanBarcode, Trash2, Upload } from './icons';

export type { Brought };
const said = (r: Brought): string => [`${num(r.total)} صنف في القائمة${r.added !== r.total ? ` (${num(r.added)} جديد)` : ''}`, r.own ? 'ومعها أسعارك' : '', r.stock ? 'والرصيد' : ''].filter(Boolean).join(' ')
  + (r.broken ? `. تركنا ${num(r.broken)} باركود ناقص الأرقام (مكتوب مثل 6.28E+12)، اجعل العمود نصاً في إكسيل وارفعه من جديد` : '')
  + (r.odd ? `. ${num(r.odd)} باركود رقمه الأخير غير صحيح، قد يكون كوداً داخلياً` : '');

/** A hidden file box and what happens to the file. Children get the state. */
export function FileBox({ mode, onDone, children }: { mode: 'merge' | 'replace'; onDone: () => void; children: (open: () => void, share: number | null) => ReactNode }) {
  const input = useRef<HTMLInputElement>(null);
  const [share, setShare] = useState<number | null>(null);
  const take = async (file: File | undefined): Promise<void> => {
    if (!file) return;
    setShare(0);
    try {
      toast(said(await readFile(file, mode, setShare)));
      changed();
      onDone();
    } catch (e) { toast((e as Error).message); } finally { setShare(null); }
  };
  return <><input ref={input} type="file" hidden aria-label="ملف الأصناف" onChange={(e) => { void take(e.target.files?.[0]); e.target.value = ''; }} />{children(() => input.current?.click(), share)}</>;
}
export function TypeCode({ onCode }: { onCode: (code: string) => void }) {
  const [code, setCode] = useState('');
  const [odd, setOdd] = useState('');
  return (
    <form className="type" onSubmit={(e) => {
      e.preventDefault();
      const clean = digits(code).replace(/\s+/g, '');
      if (!/^[\w-]{4,64}$/.test(clean)) return toast('اكتب باركوداً صحيحاً');
      // One digit mistyped is another product, or none: said once, and he may know better
      if (!checks(clean) && odd !== clean) return setOdd(clean);
      setOdd('');
      (document.activeElement as HTMLElement | null)?.blur();
      setCode('');
      onCode(clean);
    }}>
      <input value={code} inputMode="numeric" enterKeyHint="search" autoComplete="off" placeholder="اكتب الباركود" aria-label="اكتب الباركود" onChange={(e) => setCode(e.target.value)} />
      <button type="submit">بحث</button>
      {odd && <p role="alert">رقم من الباركود يبدو غلطاً. راجعه، أو اضغط "بحث" مرة ثانية للمتابعة.</p>}
    </form>
  );
}
function Paste({ mode, onDone }: { mode: 'merge' | 'replace'; onDone: () => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async (): Promise<void> => {
    setBusy(true);
    try { toast(said(await api<Brought>('/api/import', { text, mode }))); changed(); onDone(); } catch (e) { toast((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="paste">
      <textarea rows={5} value={text} aria-label="الصق الباركودات" placeholder={'باركود في كل سطر، ومعه الاسم إن وُجد\n3610340673801  شامبو لوريال 400 مل'} onChange={(e) => setText(e.target.value)} />
      <button type="button" className="main" disabled={busy || !text.trim()} onClick={() => void go()}>{busy ? <Loader2 size={18} className="spin" /> : <Upload size={18} />}أضف واجلب الأسعار</button>
    </div>
  );
}
async function template(): Promise<void> {
  const { Styles, writeWorkbook } = await import('../engine/xlsx-write');
  const st = new Styles();
  const head = st.of({ bold: true, color: 'FFFFFF', fill: '14213D', align: 'center' });
  const code = st.of({ format: '@', align: 'right' });
  const cell = st.of({ align: 'right' });
  const rows = [['3610340673801', 'شامبو لوريال باريس جليكو جلوس 400 مل', 22.5, 15], ['6281006438828', 'شامبو كلير 700 مل للرجال', 19.95, 13.2]] as const;
  await saveFile('rasad-template.xlsx', await writeWorkbook([{ name: 'الأصناف', tab: '14213D', widths: [20, 48, 14, 14, 26], rows: [
    { n: 1, height: 26, cells: ['الباركود', 'اسم المنتج', 'سعر البيع', 'التكلفة', 'المورد'].map((h) => [h, head]) },
    ...rows.map((r, i) => ({ n: i + 2, cells: r.map((v, k): [string | number, number] => [v, k ? cell : code]) })),
    ...Array.from({ length: 200 }, (_, i) => ({ n: i + 4, cells: [[null, code]] as [null, number][] })),
  ] }], st, []));
}

export function AddScreen({ onClose, onCode, total }: { onClose: () => void; onCode: (code: string) => void; total: number }) {
  useLayer(onClose);
  const [mode, setMode] = useState<'merge' | 'replace'>('merge');
  const [sure, setSure] = useState(false);
  return (
    <div className="screen" role="region" aria-label="إضافة أصناف">
      <div className="top">إضافة أصناف</div>
      <TypeCode onCode={onCode} />
      <div className="seg"><button type="button" data-on={mode === 'merge' || undefined} onClick={() => setMode('merge')}>أضف إلى قائمتي</button><button type="button" data-on={mode === 'replace' || undefined} onClick={() => setMode('replace')}>استبدل القائمة</button></div>
      <section className="card">
        <h3>ملف إكسيل</h3>
        <p>أي ملف فيه عمود باركود، حتى تقرير المخزون الكامل كما هو. لو فيه سعر البيع والتكلفة والمورد والرصيد يأخذها معه، وكلها تبقى على هاتفك.</p>
        <FileBox mode={mode} onDone={onClose}>{(open, share) => <button type="button" className="main" disabled={share !== null} onClick={open}>{share !== null ? <Loader2 size={18} className="spin" /> : <FileSpreadsheet size={18} />}{share !== null ? `قراءة الملف ${Math.round(share * 100)}%` : 'اختر الملف'}</button>}</FileBox>
        <button type="button" className="plain" onClick={() => void template()}><Download size={17} />نموذج جاهز</button>
      </section>
      <section className="card"><h3>لصق باركودات</h3><Paste mode={mode} onDone={onClose} /></section>
      <section className="card">
        <h3>القائمة الحالية: {num(total)} صنف</h3>
        <button type="button" className="plain" onClick={() => void api<Brought>('/api/restore', {}).then((r) => { toast(`رجعت آخر قائمة رفعتها: ${num(r.total)} صنف`); changed(); onClose(); }).catch((e: Error) => toast(e.message))}><RotateCcw size={17} />استعادة آخر قائمة رفعتها</button>
        {sure ? <div className="ask"><span>تُمسح القائمة من الهاتف. ملفاتك الأصلية لا تتأثر.</span><button type="button" onClick={() => { buzz(); void api('/api/clear', { history: true }).then(() => { toast('تم مسح القائمة'); changed(); onClose(); }).catch((e: Error) => toast(e.message)); }}>امسح</button><button type="button" onClick={() => setSure(false)}>رجوع</button></div>
          : <button type="button" className="plain bad" disabled={!total} onClick={() => setSure(true)}><Trash2 size={17} />مسح القائمة</button>}
      </section>
    </div>
  );
}

/** A phone reading a bottle's barcode, and three prices popping out. */
const StartArt = () => (
  <svg className="art" viewBox="0 0 210 168" aria-hidden="true">
    <circle cx="105" cy="84" r="78" fill="#dfe2f8" /><ellipse cx="105" cy="158" rx="66" ry="7" fill="#c9cdf0" />
    <rect x="42" y="62" width="40" height="92" rx="11" fill="#6d3df0" /><rect x="52" y="42" width="20" height="22" rx="5" fill="#1b1c3e" /><rect x="42" y="88" width="40" height="38" fill="#fff" />
    {[47, 52, 56, 62, 66, 71, 75].map((x, i) => <rect key={x} x={x} y="94" width={i % 3 ? 2 : 3.4} height="26" fill="#1b1c3e" />)}
    <rect x="98" y="34" width="62" height="118" rx="13" fill="#1b1c3e" /><rect x="103" y="41" width="52" height="104" rx="8" fill="#fff" />
    {[112, 118, 122, 129, 134, 140, 145].map((x, i) => <rect key={x} x={x} y="60" width={i % 3 ? 2 : 3.6} height="44" fill="#8f93c4" />)}
    <rect className="beam" x="107" y="59" width="44" height="3" rx="1.5" fill="#e0344a" /><rect x="112" y="118" width="34" height="13" rx="6.5" fill="#e0344a" />
    <g className="tag"><rect x="150" y="18" width="46" height="24" rx="9" fill="#e0344a" /><circle cx="160" cy="30" r="3.5" fill="#fff" /><rect x="168" y="27" width="20" height="6" rx="3" fill="#fff" /></g>
    <g className="tag t2"><rect x="8" y="30" width="42" height="22" rx="9" fill="#f08a1d" /><circle cx="17" cy="41" r="3.2" fill="#fff" /><rect x="24" y="38" width="18" height="6" rx="3" fill="#fff" /></g>
    <g className="tag t3"><rect x="164" y="96" width="42" height="22" rx="9" fill="#3f7bf2" /><circle cx="173" cy="107" r="3.2" fill="#fff" /><rect x="180" y="104" width="18" height="6" rx="3" fill="#fff" /></g>
  </svg>
);
export function Start({ onCode, onScan, onOwn, onPaste }: { onCode: (code: string) => void; onScan: () => void; onOwn: () => void; onPaste: () => void }) {
  return (
    <div className="start">
      <StartArt />
      <div className="panel">
        <h2>ابدأ بإضافة أصنافك</h2>
        <TypeCode onCode={onCode} />
        <button type="button" className="go" onClick={onScan}><ScanBarcode size={24} />امسح باركود</button>
        <div className="start-tiles">
          <FileBox mode="replace" onDone={() => undefined}>{(open, share) => <button type="button" style={{ '--k': '#6d3df0' } as CSSProperties} disabled={share !== null} onClick={open}>{share !== null ? <Loader2 size={24} className="spin" /> : <FileSpreadsheet size={24} />}<b>{share !== null ? `${Math.round(share * 100)}%` : 'ارفع ملف إكسيل'}</b></button>}</FileBox>
          <button type="button" style={{ '--k': '#3f7bf2' } as CSSProperties} onClick={onPaste}><ClipboardPaste size={24} /><b>الصق باركودات</b></button>
          <button type="button" style={{ '--k': '#f08a1d' } as CSSProperties} onClick={onOwn}><BarChart3 size={24} /><b>أسعاري والسوق</b></button>
        </div>
      </div>
    </div>
  );
}
