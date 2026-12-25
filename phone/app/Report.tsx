/** What the Excel report says about its maker and its reader, and what it keeps to itself. */
import { useEffect, useState } from 'react';
import type { ReportSet } from '../engine/projects';
import { toast } from '../toast';
import { api, buzz, digits, exportExcel, useLayer } from './bridge';
import { FileSpreadsheet, Loader2, X } from './icons';

export function ReportSheet({ stock, mine, onClose }: { stock: boolean; /** his own prices are in */ mine: boolean; onClose: () => void }) {
  useLayer(onClose);
  const [f, setF] = useState<(Omit<ReportSet, 'under' | 'margin'> & { under: string; margin: string }) | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => void api<ReportSet>('/api/report').then((r) => setF({ ...r, under: String(r.under), margin: String(r.margin) })).catch((e: Error) => toast(e.message)), []);
  const go = async (): Promise<void> => {
    const under = Number(digits(f!.under) || 0);
    const margin = Number(digits(f!.margin) || 0);
    if (!(under >= 0 && under <= 50)) return toast('النسبة تحت السوق من 0 إلى 50');
    if (!(margin >= 0 && margin <= 200)) return toast('أقل ربح من 0 إلى 200');
    setBusy(true);
    try {
      await api('/api/report', { ...f, under, margin });
      await exportExcel({ query: { stock: stock || undefined }, name: stock ? 'أصناف عندي رصيد منها' : undefined });
      onClose();
    } catch (e) { toast(`تعذر عمل التقرير: ${(e as Error).message}`); } finally { setBusy(false); }
  };
  return (
    <div className="sheet-wrap"><button type="button" className="dim" aria-label="إخفاء إعدادات التقرير" onClick={onClose} />
      <section className="sheet" role="dialog" aria-label="تقرير إكسيل">
        <header><h2>تقرير إكسيل</h2><button type="button" aria-label="إغلاق" onClick={onClose}><X size={20} /></button></header>
        {f && <div className="sheet-body form">
          <label><span>اسم العميل</span><input className="field" value={f.client} maxLength={60} placeholder="يظهر أعلى التقرير" onChange={(e) => setF({ ...f, client: e.target.value })} /></label>
          <label><span>اسمك أو اسم شركتك</span><input className="field" value={f.by} maxLength={60} placeholder="يظهر أعلى التقرير" onChange={(e) => setF({ ...f, by: e.target.value })} /></label>
          {mine && <>
            <button type="button" className="switch" role="switch" aria-checked={f.hide} onClick={() => { buzz(6); setF({ ...f, hide: !f.hide }); }}><span><b>أخفِ التكلفة والمورد</b><small>شغّله إذا كان التقرير سيخرج من عندك</small></span><i /></button>
            {!f.hide && <div className="two">
              <label><span>المقترح تحت السوق %</span><input className="field" inputMode="decimal" value={f.under} onChange={(e) => setF({ ...f, under: e.target.value })} /></label>
              <label><span>أقل ربح فوق التكلفة %</span><input className="field" inputMode="decimal" value={f.margin} onChange={(e) => setF({ ...f, margin: e.target.value })} /></label>
              <p className="note">عمود "السعر المقترح" يتحرك مع النسبتين، ويمكن تغييرهما داخل الملف.</p>
            </div>}</>}
        </div>}
        <footer><button type="button" className="main" disabled={!f || busy} onClick={() => void go()}>{busy ? <Loader2 size={18} className="spin" /> : <FileSpreadsheet size={18} />}{busy ? 'يُكتب التقرير...' : 'اعمل التقرير'}</button></footer>
      </section>
    </div>
  );
}
