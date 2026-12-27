/** The first screen: search, how the prices stand, and the list itself, a page at a time from the engine. */
import { type CSSProperties, memo, useCallback, useEffect, useRef, useState } from 'react';
import type { Kpis, Query } from '../engine/book';
import type { Snapshot } from '../engine/api';
import { toast } from '../toast';
import { STORE_KEYS, STORES, type StoreKey } from '../types';
import { APP_VERSION } from '../updates';
import { api, buzz, changed, exportExcel, num, type Row, sar, useChanged, useLayer, when } from './bridge';
import { AlertTriangle, BarChart3, Check, FileSpreadsheet, ListChecks, Loader2, Package, RefreshCw, ScanBarcode, Search, SlidersHorizontal, Square, Trash2, X } from './icons';

export const Avatar = ({ store, small }: { store: StoreKey; small?: boolean }) => <i className="av" data-small={small || undefined} aria-hidden="true" style={{ background: STORES[store].color }}>{STORES[store].letter}</i>;

/** 0 to 1: names count for the last part. */
export function shareOf(s: Snapshot): number {
  const all = Object.values(s.stores);
  if (!all.length) return 0;
  const read = all.reduce((a, x) => a + (x!.state === 'failed' ? 1 : x!.share), 0) / all.length;
  const names = s.names ? s.names.done / Math.max(1, s.names.total) : s.phase === 'names' ? 1 : 0;
  return s.names ? read * 0.6 + names * 0.4 : read;
}

export function UpdateCard({ status, poke }: { status: Snapshot; poke: () => void }) {
  const [ending, setEnding] = useState(false);
  const first = STORE_KEYS.some((k) => status.stores[k] && status.shelves[k] && !status.shelves[k].asks) && Object.values(status.shelves).every((x) => !x.at);
  return (
    <section className="card up-card" aria-label="تقدم التحديث">
      <header>
        <b>{status.phase === 'names' ? 'البحث بالاسم في المتاجر التي بلا باركود' : first ? 'تجهيز المتاجر لأول مرة' : 'جارٍ تحديث الأسعار'}</b>
        <button type="button" disabled={ending} onClick={() => { buzz(); setEnding(true); void api('/api/update', { stop: true }).then(() => { toast('توقف التحديث، والأسعار التي وصلت محفوظة'); poke(); }).catch((e: Error) => { setEnding(false); toast(e.message); }); }}>{ending ? <Loader2 size={14} className="spin" /> : <Square size={13} fill="currentColor" />}{ending ? 'يتوقف' : 'إيقاف'}</button>
      </header>
      <div className="bar"><i style={{ width: `${Math.round(shareOf(status) * 100)}%` }} /></div>
      {status.names && <p>{num(status.names.done)} من {num(status.names.total)} صنف</p>}
      <ul>{STORE_KEYS.filter((k) => status.stores[k]).map((k) => {
        const s = status.stores[k]!;
        return (
          <li key={k} data-state={s.state}><Avatar store={k} small /><span>{STORES[k].name}</span>
            {s.state === 'done' ? <Check size={15} /> : s.state === 'failed' ? <AlertTriangle size={14} /> : s.state === 'reading' ? <em>{Math.round(s.share * 100)}%</em> : <em>…</em>}</li>
        );
      })}</ul>
      {first && <p>يقرأ التطبيق كل منتجات المتاجر مرة واحدة ويحفظها على هاتفك، وبعدها يظهر أي باركود فوراً.</p>}
    </section>
  );
}

/** Nothing read yet and nothing running: on mobile data the first reading waits for a word from him. */
export function FirstRead({ status, poke }: { status: Snapshot; poke: () => void }) {
  if (status.running || Object.values(status.shelves).some((x) => x.at)) return null;
  return (
    <section className="card first" aria-label="أول قراءة للمتاجر">
      <b>أسعار المتاجر لم تنزل على هاتفك بعد</b>
      <p>تنزل وحدها على الواي فاي. على بيانات الجوال اضغط الزر، وأول مرة قد تستهلك حتى 55 ميجا.</p>
      <button type="button" className="main" onClick={() => { buzz(); void api('/api/update', {}).then(poke).catch((e: Error) => toast(e.message)); }}><RefreshCw size={18} />نزّل الأسعار الآن</button>
    </section>
  );
}

const Thumb = memo(function Thumb({ src }: { src: string | null }) {
  const [bad, setBad] = useState(false);
  return src && !bad ? <img src={src} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setBad(true)} /> : <span className="noimg"><Package size={20} /></span>;
});
const Card = memo(function Card({ row, waiting, picked, onOpen }: { row: Row; waiting: boolean; picked: boolean | null; onOpen: (id: string) => void }) {
  const { product: p, record: r, own, qty } = row;
  const found = STORE_KEYS.filter((k) => r?.stores[k]?.found).sort((a, b) => r!.stores[a]!.price! - r!.stores[b]!.price!);
  const image = found.map((k) => r!.stores[k]!.imageUrl).find(Boolean) ?? null;
  const low = r?.lowestPrice ?? null;
  return (
    <li className="pc" data-picked={picked || undefined}>
      <button type="button" onClick={() => onOpen(p.id)}>
        <Thumb src={image} />
        <span className="t">{p.name}</span>
        <span className="b"><bdi>{p.id}</bdi>{own !== null && <em>سعري {sar(own)}</em>}{qty !== null && qty > 0 && <small>رصيد {num(qty)}</small>}</span>
        {low !== null ? (
          <span className="l"><b>{sar(low)}</b><small>{STORES[r!.lowestStore!].name}</small>{r!.spread! > 0 && <small className="d">فرق {sar(r!.spread!)}</small>}</span>
        ) : <span className="l none">{waiting || !r ? 'لم يُفحص بعد' : 'لا يوجد سعر'}</span>}
        {found.length > 0 && <span className="s">{found.map((k) => {
          const s = r!.stores[k]!;
          return <i key={k} data-low={k === r!.lowestStore || undefined} data-soft={s.matchMethod === 'name_fuzzy' || s.inStock === false || undefined}><u style={{ background: STORES[k].color }}>{STORES[k].letter}</u>{sar(s.price!)}</i>;
        })}</span>}
        {picked !== null && <span className="pick" aria-hidden="true">{picked && <Check size={15} />}</span>}
      </button>
    </li>
  );
});

type Status = NonNullable<Query['status']>;
const SORTS: [string, string][] = [['default', 'ترتيب القائمة'], ['spread_desc', 'أكبر فرق سعر'], ['lowest_asc', 'الأقل سعراً'], ['avail_desc', 'الأكثر توفراً'], ['name_asc', 'أبجدياً']];
interface Facets { brands: [number, string, number][]; categories: [string, number][] }

function Filters({ query, onChange, onClose, brandName }: { query: Query; onChange: (q: Query, brand?: string) => void; onClose: () => void; brandName: string }) {
  useLayer(onClose);
  const [f, setF] = useState<Facets | null>(null);
  const [q, setQ] = useState('');
  useEffect(() => void api<Facets>('/api/facets').then(setF).catch((e: Error) => toast(e.message)), []);
  const set = (p: Partial<Query>, brand?: string): void => onChange({ ...query, ...p }, brand);
  const brands = (f?.brands ?? []).filter((b) => !q || b[1].toLowerCase().includes(q.toLowerCase())).slice(0, 60);
  return (
    <div className="sheet-wrap"><button type="button" className="dim" aria-label="إغلاق الفلاتر" onClick={onClose} />
      <section className="sheet" role="dialog" aria-label="الفلاتر والترتيب">
        <header><h2>الفلاتر والترتيب</h2><button type="button" aria-label="إغلاق" onClick={onClose}><X size={20} /></button></header>
        <div className="sheet-body">
          <h3>الترتيب</h3>
          <div className="chips">{SORTS.map(([k, l]) => <button key={k} type="button" data-on={(query.sort || 'default') === k || undefined} onClick={() => set({ sort: k })}>{l}</button>)}</div>
          <h3>الأرخص عند</h3>
          <div className="chips"><button type="button" data-on={!query.winner || undefined} onClick={() => set({ winner: undefined })}>أي متجر</button>
            {STORE_KEYS.map((k) => <button key={k} type="button" data-on={query.winner === k || undefined} onClick={() => set({ winner: k })}>{STORES[k].name}</button>)}</div>
          <h3>الماركة</h3>
          <input className="field" type="search" value={q} placeholder="ابحث عن ماركة" aria-label="ابحث عن ماركة" onChange={(e) => setQ(e.target.value)} />
          <div className="chips tall"><button type="button" data-on={query.brand === undefined || undefined} onClick={() => set({ brand: undefined }, '')}>الكل</button>
            {query.brand !== undefined && !brands.some((b) => b[0] === query.brand) && <button type="button" data-on="">{brandName}</button>}
            {!f ? <Loader2 size={20} className="spin" /> : brands.map(([id, name, n]) => <button key={id} type="button" data-on={query.brand === id || undefined} onClick={() => set({ brand: id }, name)}>{name} <small>{num(n)}</small></button>)}</div>
          {(f?.categories.length ?? 0) > 1 && <>
            <h3>القسم</h3>
            <div className="chips tall"><button type="button" data-on={!query.category || undefined} onClick={() => set({ category: undefined })}>الكل</button>
              {f!.categories.slice(0, 60).map(([c, n]) => <button key={c} type="button" data-on={query.category === c || undefined} onClick={() => set({ category: c })}>{c} <small>{num(n)}</small></button>)}</div></>}
        </div>
        <footer><button type="button" onClick={() => onChange({ q: query.q, status: 'all', stock: query.stock }, '')}>مسح الكل</button><button type="button" className="main" onClick={onClose}>عرض النتائج</button></footer>
      </section>
    </div>
  );
}

const SIZE = 40;
export function Home({ status, kpis, poke, stock, setStock, onOpen, onScan, onOwn }: {
  status: Snapshot; kpis: Kpis; poke: () => void; stock: boolean; setStock: (on: boolean) => void; onOpen: (id: string, among?: string[]) => void; onScan: () => void; onOwn: () => void;
}) {
  const [text, setText] = useState('');
  const [query, setQuery] = useState<Query>({ status: 'all' });
  const [brandName, setBrandName] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [filters, setFilters] = useState(false);
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const [busy, setBusy] = useState(false);
  const [drop, setDrop] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const loading = useRef(false);
  const asked = useRef(0);
  const full: Query = { ...query, stock: stock || undefined };
  const key = JSON.stringify(full);

  const load = useCallback(async (from: number, size: number, again = false): Promise<void> => {
    const mine = ++asked.current;
    loading.current = true;
    try {
      const r = await api<{ total: number; rows: Row[] }>('/api/list', { query: JSON.parse(key), from, size });
      if (mine !== asked.current) return;
      setTotal(r.total);
      // Rows that did not change stay the same object, and are not drawn again
      setRows((old) => {
        const next = r.rows.map((x, i) => { const o = old[from + i]; return o && o.product.id === x.product.id && JSON.stringify(o) === JSON.stringify(x) ? o : x; });
        const rest = again ? old.slice(next.length, r.total) : [];
        return [...old.slice(0, from), ...next, ...rest];
      });
    } catch (e) { toast((e as Error).message); } finally { if (mine === asked.current) loading.current = false; }
  }, [key]);
  useEffect(() => { void load(0, SIZE); }, [load]);
  // Prices moved: what is on the screen is asked again, where it stands
  const shown = useRef(0);
  shown.current = rows.length;
  useChanged(() => { if (!loading.current) void load(0, Math.max(SIZE, Math.min(120, shown.current)), true); });
  useEffect(() => { const t = setTimeout(() => setQuery((q) => ((q.q ?? '') === text.trim() ? q : { ...q, q: text.trim() })), 260); return () => clearTimeout(t); }, [text]);
  useEffect(() => {
    const io = new IntersectionObserver((e) => { if (e[0].isIntersecting && !loading.current && total !== null && shown.current < total) void load(shown.current, SIZE); }, { rootMargin: '900px' });
    if (end.current) io.observe(end.current);
    return () => io.disconnect();
  }, [load, total, rows.length]);
  useLayer(() => setPicked(null), picked !== null);
  useEffect(() => { if (!picked?.size) setDrop(false); }, [picked]);
  const remove = async (): Promise<void> => {
    setBusy(true);
    try { const r = await api<{ removed: number }>('/api/remove', { ids: [...picked!] }); toast(`تم حذف ${num(r.removed)} صنف من القائمة`); setPicked(null); changed(); poke(); } catch (e) { toast((e as Error).message); } finally { setBusy(false); }
  };

  const update = (body: object, text: string): void => { buzz(); void api('/api/update', body).then(() => { toast(text); poke(); }).catch((e: Error) => toast(e.message)); };
  const excel = async (body: { ids?: string[]; query?: Query; name?: string }): Promise<void> => {
    setBusy(true);
    try { await exportExcel(body); } catch (e) { toast((e as Error).message); } finally { setBusy(false); }
  };
  const ids = useRef<string[]>([]);
  ids.current = rows.map((r) => r.product.id);
  const tap = useCallback((id: string) => {
    if (!picked) return onOpen(id, ids.current);
    buzz(6);
    setPicked((old) => { const next = new Set(old); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  }, [picked, onOpen]);
  const active = [query.brand !== undefined, query.category, query.winner, query.sort && query.sort !== 'default'].filter(Boolean).length;
  const tiles: [Status, string, number, string][] = [['found', 'لها سعر', kpis.found, '#e0344a'], ['gaps', 'فرق 3 ريال أو أكثر', kpis.gaps, '#6d3df0'], ['review', 'تحتاج مراجعة', kpis.review, '#3f7bf2'], ['none', 'بدون سعر', kpis.none + kpis.waiting, '#ff9f2e']];
  const last = status.last;
  const share = Math.round(shareOf(status) * 100);
  return (
    <>
      <header className="hd">
        <div className="hd-top">
          <div><h1>رصد V2</h1><small>{status.lists > 1 && <>{status.project}، </>}إصدار {APP_VERSION}</small></div>
          <button type="button" className="hd-sync" aria-label="تحديث كل الأسعار" disabled={status.running} onClick={() => update({}, 'بدأ تحديث كل الأسعار')} style={{ '--p': `${share}%` } as CSSProperties} data-on={status.running || undefined}>
            {status.running ? <b>{share}%</b> : <><RefreshCw size={19} />تحديث الأسعار</>}
          </button>
        </div>
        <div className="hd-search"><Search size={19} />
          <input type="search" value={text} enterKeyHint="search" placeholder="ابحث بالاسم أو الباركود" aria-label="بحث في القائمة" onChange={(e) => setText(e.target.value)} />
          <button type="button" aria-label="مسح باركود" onClick={onScan}><ScanBarcode size={22} /></button></div>
        <p className="hd-last">{status.running ? 'التحديث يعمل الآن، والأسعار تتجدد أمامك' : last ? <>آخر تحديث {when(last.t)}: {num(last.prices)} سعر{last.down + last.up > 0 && <>، <i data-dir="down">{num(last.down)} نزل</i> و<i data-dir="up">{num(last.up)} زاد</i></>}</> : 'لم يتم أي تحديث بعد'}</p>
      </header>

      {status.running && <UpdateCard status={status} poke={poke} />}
      <FirstRead status={status} poke={poke} />
      {!status.running && status.expired.length > 0 && <p className="warn"><AlertTriangle size={16} />أسعار {status.expired.map((k) => STORES[k].name).join(' و')} مر عليها يومان، فلا تُعرض حتى تتحدث.<button type="button" onClick={() => update({}, 'بدأ التحديث')}>حدّث</button></p>}
      {!status.running && !status.expired.length && Boolean(last?.failed.length) && <p className="warn"><AlertTriangle size={16} />تعذر تحديث {last!.failed.map((k) => STORES[k].name).join(' و')}. الأسعار المعروضة لها قديمة.<button type="button" onClick={() => update({}, 'بدأ التحديث')}>إعادة</button></p>}

      <div className="tiles">{tiles.map(([k, label, n, color]) => (
        <button key={k} type="button" aria-pressed={query.status === k} style={{ '--k': color } as CSSProperties} onClick={() => { buzz(6); setQuery((q) => ({ ...q, status: q.status === k ? 'all' : k })); }}><b>{num(n)}</b>{label}</button>
      ))}</div>
      <button type="button" className="own-cta" onClick={onOwn}><BarChart3 size={20} />قارن أسعاري بالسوق</button>

      <div className="tools">
        <button type="button" data-on={active > 0 || undefined} onClick={() => setFilters(true)}><SlidersHorizontal size={17} />فلاتر{active > 0 && ` (${active})`}</button>
        {status.hasStock && <button type="button" data-on={stock || undefined} aria-pressed={stock} onClick={() => { buzz(6); setStock(!stock); }}><Package size={17} />عندي رصيد</button>}
        <button type="button" data-on={picked !== null || undefined} onClick={() => setPicked(picked ? null : new Set())}><ListChecks size={17} />تحديد</button>
        <button type="button" disabled={busy || !total} onClick={() => void excel({ query: full, name: [query.q, brandName].filter(Boolean).join(' ') || undefined })}>{busy ? <Loader2 size={17} className="spin" /> : <FileSpreadsheet size={17} />}إكسيل</button>
      </div>
      <p className="count">{total === null ? '' : `${num(total)} صنف`}{query.status && query.status !== 'all' && <button type="button" onClick={() => setQuery((q) => ({ ...q, status: 'all' }))}>{tiles.find((t) => t[0] === query.status)?.[1]}<X size={14} /></button>}</p>

      <ul className="pcs">{rows.map((r) => <Card key={r.product.id} row={r} waiting={status.running} picked={picked ? picked.has(r.product.id) : null} onOpen={tap} />)}</ul>
      {total === 0 && <div className="empty"><Search size={34} /><b>لا توجد أصناف هنا</b><p>غيّر البحث أو امسح الفلاتر.</p><button type="button" className="main" onClick={() => { buzz(6); setText(''); setBrandName(''); setStock(false); setQuery({ status: 'all' }); }}>اعرض كل القائمة</button></div>}
      <div ref={end} className="end">{total !== null && rows.length < total && <Loader2 size={22} className="spin" />}</div>

      {picked && drop && <div className="pickbar sure" role="alertdialog" aria-label="تأكيد الحذف"><b>حذف {num(picked.size)} صنف من القائمة؟</b>
        <button type="button" data-bad="" disabled={busy} onClick={() => void remove()}>{busy ? <Loader2 size={17} className="spin" /> : 'احذف'}</button><button type="button" disabled={busy} onClick={() => setDrop(false)}>رجوع</button></div>}
      {picked && !drop && <div className="pickbar"><b>{num(picked.size)} محدد</b>
        <button type="button" disabled={!picked.size || status.running} onClick={() => { update({ ids: [...picked] }, `بدأ تحديث ${num(picked.size)} صنف`); setPicked(null); }}><RefreshCw size={17} />تحديث</button>
        <button type="button" disabled={!picked.size || busy} onClick={() => void excel({ ids: [...picked], name: `${num(picked.size)} صنف محدد` })}>{busy ? <Loader2 size={17} className="spin" /> : <FileSpreadsheet size={17} />}إكسيل</button>
        <button type="button" aria-label="حذف المحدد من القائمة" disabled={!picked.size || busy} onClick={() => { buzz(); setDrop(true); }}><Trash2 size={17} /></button>
        <button type="button" aria-label="إلغاء التحديد" onClick={() => setPicked(null)}><X size={18} /></button></div>}
      {filters && <Filters query={query} brandName={brandName} onClose={() => setFilters(false)} onChange={(q, b) => { setQuery(q); if (b !== undefined) setBrandName(b); }} />}
    </>
  );
}
