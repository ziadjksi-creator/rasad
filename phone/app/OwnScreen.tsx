/** The user's prices against the market: who is above, who is below, and the Excel report. */
import { useCallback, useEffect, useState } from 'react';
import type { OwnPage, Tab } from '../engine/own';
import { toast } from '../toast';
import { STORES } from '../types';
import { FileBox } from './Add';
import { api, buzz, day, exportExcel, num, pct, sar, useChanged, useLayer } from './bridge';
import { BarChart3, FileSpreadsheet, Loader2, Package, Upload } from './icons';

const TABS: [Tab, string][] = [['above', 'أنا أغلى'], ['under-cost', 'السوق تحت تكلفتي'], ['below', 'أنا أرخص'], ['near', 'نفس السعر'], ['suspect', 'فرق كبير، راجعه'], ['no-market', 'بدون سعر سوق'], ['no-own', 'بدون سعري']];
const SIZE = 60;
export function OwnScreen({ stock, setStock, hasStock, onClose, onOpen }: { stock: boolean; setStock: (on: boolean) => void; hasStock: boolean; onClose: () => void; onOpen: (id: string) => void }) {
  useLayer(onClose);
  const [d, setD] = useState<OwnPage | null>(null);
  const [tab, setTab] = useState<Tab>('above');
  const [shown, setShown] = useState(SIZE);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => void api<OwnPage>(`/api/own?tab=${tab}&size=${shown}${stock ? '&stock=1' : ''}`).then(setD).catch((e: Error) => toast(e.message)), [tab, shown, stock]);
  useEffect(load, [load]);
  useChanged(load);
  const go = (t: Tab): void => { buzz(6); setTab(t); setShown(SIZE); };
  const report = async (): Promise<void> => {
    setBusy(true);
    try { await exportExcel({ query: { stock: stock || undefined }, name: stock ? 'أصناف عندي رصيد منها' : undefined }); } catch (e) { toast(`تعذر عمل التقرير: ${(e as Error).message}`); } finally { setBusy(false); }
  };
  return (
    <div className="screen" role="region" aria-label="أسعاري والسوق">
      <div className="top">أسعاري والسوق</div>
      {d && !d.count && <div className="empty"><FileSpreadsheet size={34} /><b>ارفع ملف أسعارك</b>
        <p>ملف إكسيل فيه الباركود وسعر البيع، والتكلفة والمورد والرصيد إن وُجدت. تقرير المخزون الكامل يعمل كما هو، ويبقى على هاتفك فقط.</p>
        <FileBox mode="merge" onDone={load}>{(open, share) => <button type="button" className="main" disabled={share !== null} onClick={open}>{share !== null ? <Loader2 size={18} className="spin" /> : <Upload size={18} />}{share !== null ? `قراءة الملف ${Math.round(share * 100)}%` : 'اختر الملف'}</button>}</FileBox></div>}
      {d && d.count > 0 && <>
        <div className="tiles own-tiles">{TABS.slice(0, 4).map(([k, label]) => <button key={k} type="button" data-kind={k} aria-pressed={tab === k} onClick={() => go(k)}><b>{num(d.counts[k])}</b>{label}</button>)}</div>
        <button type="button" className="main" disabled={busy} onClick={() => void report()}>{busy ? <Loader2 size={18} className="spin" /> : <FileSpreadsheet size={18} />}{busy ? 'يُكتب التقرير...' : 'تقرير إكسيل كامل'}</button>
        {hasStock && <button type="button" className="switch" role="switch" aria-checked={stock} onClick={() => { buzz(6); setStock(!stock); }}><span><b><Package size={16} /> الأصناف التي عندي رصيد منها فقط</b></span><i /></button>}
        <button type="button" className="switch" role="switch" aria-checked={d.vat} onClick={() => { buzz(6); void api('/api/own', { vat: !d.vat }).then(load).catch((e: Error) => toast(e.message)); }}><span><b>أضف 15% ضريبة على التكلفة</b><small>شغّله إذا كانت التكلفة في ملفك قبل الضريبة</small></span><i /></button>
        <div className="chips">{TABS.slice(4).map(([k, label]) => <button key={k} type="button" data-on={tab === k || undefined} onClick={() => go(k)}>{label} <small>{num(d.counts[k])}</small></button>)}</div>
        {d.rows.length === 0 ? <div className="empty"><BarChart3 size={34} /><b>لا توجد أصناف هنا</b></div> : <ul className="list">{d.rows.map((r) => (
          <li key={r.id}><button type="button" onClick={() => onOpen(r.id)}>
            <span className="t">{r.name}</span>
            <span className="p">{r.pct !== null ? <b data-dir={r.status === 'above' ? 'up' : r.status === 'below' ? 'down' : undefined}><bdi dir="ltr">{r.pct > 0 ? '+' : r.pct < 0 ? '−' : ''}{pct(r.pct)}</bdi></b> : <b>—</b>}<small>{r.lowStore ? STORES[r.lowStore].name : r.sale === null ? 'ليس في ملفك' : 'لا يوجد سعر'}</small></span>
            <span className="m">{r.sale !== null && <em>سعري {sar(r.sale)}</em>}{r.low !== null && <em>السوق {sar(r.low)}</em>}{r.suspect && <em data-warn="">راجع المطابقة</em>}{r.underCost && <em data-dir="up">تكلفتي {sar(r.cost!)}</em>}</span>
          </button></li>
        ))}</ul>}
        {d.total > d.rows.length && <button type="button" className="more" onClick={() => setShown(Math.min(200, shown + 140))} disabled={shown >= 200}>{shown >= 200 ? `باقي ${num(d.total - d.rows.length)} صنف في تقرير الإكسيل` : `عرض المزيد (${num(d.total - d.rows.length)})`}</button>}
        <FileBox mode="merge" onDone={load}>{(open, share) => <button type="button" className="more" disabled={share !== null} onClick={open}>{share !== null ? `قراءة الملف ${Math.round(share * 100)}%` : 'تحديث ملف الأسعار'}</button>}</FileBox>
        <p className="note">{num(d.count)} سعر من <bdi>{d.file}</bdi>، بتاريخ {d.at ? day(d.at) : ''}. المقارنة بأقل سعر مؤكد ومتوفر، والفرق حتى 2% يعتبر نفس السعر.</p>
      </>}
    </div>
  );
}
