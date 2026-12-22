/** The user's prices against the market: who is above, who is below, and the Excel report. */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CompareRow, OwnStatus, Status } from '../own';
import { toast } from '../toast';
import { api, buzz, sar, storeName, useLayer } from './bridge';
import { BarChart3, FileSpreadsheet, Loader2, Upload } from './icons';

export type Comparison = OwnStatus & { rows: CompareRow[] };
type Tab = Status | 'under-cost';
const TABS: [Tab, string][] = [['above', 'أنا أغلى'], ['near', 'نفس السعر'], ['below', 'أنا أرخص'], ['under-cost', 'السوق تحت تكلفتي'], ['no-market', 'بدون سعر سوق'], ['no-own', 'بدون سعري']];
const inTab = (r: CompareRow, t: Tab): boolean => (t === 'under-cost' ? r.underCost : r.status === t);
export const pctText = (p: number): string => `${(Math.abs(p) * 100).toFixed(Math.abs(p) < 0.1 ? 1 : 0)}%`;

export function OwnScreen({ onClose, onOpen }: { onClose: () => void; onOpen: (id: string) => void }) {
  useLayer(onClose);
  const [d, setD] = useState<Comparison | null>(null);
  const [tab, setTab] = useState<Tab>('above');
  const [shown, setShown] = useState(100);
  const [busy, setBusy] = useState<'' | 'file' | 'report'>('');
  const input = useRef<HTMLInputElement>(null);
  const load = useCallback(() => api<Comparison>('/api/phone/own/compare').then(setD).catch((e: Error) => toast(e.message)), []);
  useEffect(() => {
    const again = (): void => void load();
    again();
    addEventListener('phone:changed', again);
    return () => removeEventListener('phone:changed', again);
  }, [load]);

  const read = (file: File | undefined): void => {
    if (!file) return;
    if (file.size > 12 * 1024 * 1024) return toast('الملف كبير على الموبايل. اترك أعمدة الباركود وسعر البيع والتكلفة والمورد فقط');
    setBusy('file');
    const w = new Worker(new URL('../own.worker.ts', import.meta.url), { type: 'module' });
    const done = (text: string): void => { w.terminate(); setBusy(''); toast(text); };
    w.onerror = () => done('تعذرت قراءة الملف');
    w.onmessage = async (e: MessageEvent<{ count?: number; error?: string }>) => {
      if (e.data.error) return done(e.data.error);
      await api('/api/phone/own', { reload: true }).catch(() => undefined);
      window.dispatchEvent(new Event('phone:own-file'));
      await load();
      done(`تم حفظ أسعار ${e.data.count!.toLocaleString('en')} صنف على الموبايل`);
    };
    w.postMessage(file);
  };
  const report = async (): Promise<void> => {
    setBusy('report');
    try {
      const { makeReport } = await import('./report');
      await makeReport(await api<Comparison>('/api/phone/own/compare'), await api('/api/phone/events'));
    } catch (e) {
      toast(`تعذر عمل التقرير: ${(e as Error).message}`);
    } finally {
      setBusy('');
    }
  };
  const vat = async (): Promise<void> => {
    buzz();
    await api('/api/phone/own', { vat: !d?.vat }).then(load).catch((e: Error) => toast(e.message));
  };

  const rows = (d?.rows || []).filter((r) => inTab(r, tab)).sort((a, b) => (tab === 'below' ? 1 : -1) * ((a.pct ?? 0) - (b.pct ?? 0)));
  return (
    <div className="ph-screen" role="region" aria-label="أسعاري والسوق">
      <div className="ph-bar">أسعاري والسوق</div>
      <input ref={input} type="file" hidden onChange={(e) => { read(e.target.files?.[0]); e.target.value = ''; }} />
      {d && !d.count && (
        <div className="ph-empty">
          <FileSpreadsheet size={34} /><b>ارفع ملف أسعارك</b>
          <p>ملف إكسيل فيه الباركود وسعر البيع، والتكلفة والمورد إن وجدا. يبقى على موبايلك فقط.</p>
          <button type="button" className="ph-cta" disabled={busy !== ''} onClick={() => input.current?.click()}>{busy === 'file' ? <Loader2 size={18} className="ph-spin" /> : <Upload size={18} />}اختر الملف</button>
        </div>
      )}
      {d && d.count > 0 && (
        <>
          <div className="ph-tiles">{TABS.slice(0, 4).map(([k, label]) => (
            <button key={k} type="button" data-kind={k} data-on={tab === k || undefined} onClick={() => { setTab(k); setShown(100); }}>
              <b>{d.rows.filter((r) => inTab(r, k)).length}</b>{label}
            </button>
          ))}</div>
          <button type="button" className="ph-cta" disabled={busy !== '' || d.rows.length === 0} onClick={() => void report()}>
            {busy === 'report' ? <Loader2 size={18} className="ph-spin" /> : <FileSpreadsheet size={18} />}تقرير إكسيل
          </button>
          <button type="button" className="ph-switch" role="switch" aria-checked={d.vat} onClick={() => void vat()}>
            <span><b>أضف 15% ضريبة على التكلفة</b><small>شغّله إذا كانت التكلفة في ملفك قبل الضريبة</small></span><i />
          </button>
          <div className="ph-chips">{TABS.slice(4).map(([k, label]) => (
            <button key={k} type="button" data-on={tab === k || undefined} onClick={() => { setTab(k); setShown(100); }}>{label} ({d.rows.filter((r) => inTab(r, k)).length})</button>
          ))}</div>
          {rows.length === 0 ? <div className="ph-empty"><BarChart3 size={34} /><b>لا توجد أصناف هنا</b></div> : (
            <ul className="ph-list">{rows.slice(0, shown).map((r) => (
              <li key={r.id}><button type="button" onClick={() => onOpen(r.id)}>
                <span className="t">{r.name}</span>
                <span className="p">{r.pct !== null ? <b data-dir={r.status === 'above' ? 'up' : r.status === 'below' ? 'down' : undefined}>{r.pct > 0 ? '+' : r.pct < 0 ? '−' : ''}{pctText(r.pct)}</b> : <b>—</b>}<small>{r.lowStore ? storeName(r.lowStore) : r.sale === null ? 'ليس في ملفك' : 'لا يوجد سعر'}</small></span>
                <span className="m">
                  {r.sale !== null && <em>سعري {sar(r.sale)}</em>}{r.low !== null && <em>السوق {sar(r.low)}</em>}
                  {r.suspect && <em data-warn="">راجع المطابقة</em>}
                  {r.underCost && <em data-dir="up">تكلفتي {sar(r.cost!)}</em>}
                </span>
              </button></li>
            ))}</ul>
          )}
          {rows.length > shown && <button type="button" className="ph-more" onClick={() => setShown(shown + 200)}>عرض المزيد ({rows.length - shown})</button>}
          <button type="button" className="ph-more" disabled={busy !== ''} onClick={() => input.current?.click()}>{busy === 'file' ? 'جارٍ القراءة...' : 'تحديث ملف الأسعار'}</button>
          <p className="ph-note">{d.count.toLocaleString('en')} صنف من <bdi>{d.file}</bdi>، بتاريخ {d.at?.slice(0, 10)}. المقارنة بأقل سعر مؤكد ومتوفر، والفرق حتى 2% يعتبر نفس السعر.</p>
        </>
      )}
    </div>
  );
}
