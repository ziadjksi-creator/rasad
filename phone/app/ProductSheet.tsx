import { useCallback, useEffect, useState } from 'react';
import type { ProductItem, ProductPriceRecord } from '../../upstream/src/types';
import type { HistoryPoint, WatchEntry } from '../history';
import { toast } from '../toast';
import { api, buzz, sar, shareText, STORES, storeName, useLayer } from './bridge';
import { PriceHistory } from './Chart';
import { ExternalLink, RefreshCw, Share2, Star, X } from './icons';

export interface ProductView { product: ProductItem | null; record: ProductPriceRecord | null; history: HistoryPoint[]; watch: WatchEntry | null }

export function summaryText(v: ProductView): string {
  const name = v.product?.name || v.watch?.name || '';
  const lines = Object.keys(STORES).map((k) => {
    const s = v.record?.stores?.[k as keyof typeof v.record.stores];
    return `${storeName(k)}: ${s?.found && s.price ? `${sar(s.price)} ر.س${v.record?.lowestStore === k ? ' ✅ الأرخص' : ''}` : 'غير متوفر'}`;
  });
  return [name, v.product?.id || v.watch?.id, '', ...lines].join('\n');
}

export function ProductSheet({ id, onClose }: { id: string; onClose: () => void }) {
  useLayer(onClose);
  const [view, setView] = useState<ProductView | null>(null);
  const [target, setTarget] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api<ProductView>(`/api/phone/product?id=${encodeURIComponent(id)}`).then((v) => (setView(v), v)), [id]);
  useEffect(() => void load().then((v) => setTarget(v.watch?.target ? String(v.watch.target) : '')), [load]);

  const setWatch = async (body: { on?: boolean; target?: number | null }): Promise<void> => {
    try {
      setView(await api<ProductView>('/api/phone/watch', { id, ...body }));
      buzz();
      window.dispatchEvent(new Event('phone:changed'));
    } catch (e) {
      toast((e as Error).message);
    }
  };
  const saveTarget = async (): Promise<void> => {
    const n = Number(target.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace('٫', '.').replace(',', '.'));
    if (target.trim() && !(n > 0)) return toast('اكتب سعراً صحيحاً');
    await setWatch({ target: target.trim() ? n : null });
    toast(target.trim() ? `تم حفظ السعر المستهدف ${sar(n)} ر.س` : 'تم حذف السعر المستهدف');
  };
  const refresh = async (): Promise<void> => {
    setBusy(true);
    try {
      await api('/api/scrape/one', { productId: id });
      await load();
      window.dispatchEvent(new Event('phone:changed'));
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const low = view?.record?.lowestPrice ?? null;
  const watched = Boolean(view?.watch);
  const goal = view?.watch?.target ?? null;
  return (
    <div className="ph-sheet-wrap">
      <button type="button" className="ph-dim" aria-label="إخفاء اللوحة" onClick={onClose} />
      <section className="ph-sheet" role="dialog" aria-label="متابعة المنتج">
        <header>
          <h2>{view?.product?.name || view?.watch?.name || '...'}</h2>
          <button type="button" aria-label="إخفاء" onClick={onClose}><X size={20} /></button>
        </header>
        {view && (
          <div className="ph-sheet-body">
            <div className="ph-stores">
              {Object.keys(STORES).map((k) => {
                const s = view.record?.stores?.[k as keyof typeof view.record.stores];
                const ok = s?.found && s.price;
                return (
                  <div key={k} data-best={(ok && view.record?.lowestStore === k) || undefined}>
                    <span>{storeName(k)}</span>
                    <b>{ok ? sar(s.price!) : '—'}</b>
                    {ok && s.url ? <a href={s.url} target="_blank" rel="noreferrer" aria-label={`فتح ${storeName(k)}`}><ExternalLink size={15} /></a> : <i />}
                  </div>
                );
              })}
            </div>

            <label className="ph-field">
              <span>السعر المستهدف (ر.س)</span>
              <div>
                <input inputMode="decimal" value={target} placeholder={low ? sar(low * 0.9) : '0.00'} onChange={(e) => setTarget(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && void saveTarget()} />
                <button type="button" className="ph-primary" onClick={() => void saveTarget()}>حفظ</button>
              </div>
              {goal && low && <small data-hit={low <= goal || undefined}>{low <= goal ? `وصل للمستهدف: ${sar(low)} ر.س` : `باقي ${sar(low - goal)} ر.س على المستهدف`}</small>}
            </label>

            <h3>سجل السعر</h3>
            <PriceHistory points={view.history} target={goal} />
          </div>
        )}
        <footer>
          <button type="button" data-on={watched || undefined} disabled={!view} onClick={() => void setWatch({ on: !watched })}>
            <Star size={18} fill={watched ? 'currentColor' : 'none'} />{watched ? 'متابَع' : 'تابِع'}
          </button>
          <button type="button" disabled={busy || !view?.product} onClick={() => void refresh()}><RefreshCw size={18} className={busy ? 'ph-spin' : ''} />تحديث</button>
          <button type="button" disabled={!view} onClick={() => view && void shareText(summaryText(view))}><Share2 size={18} />مشاركة</button>
        </footer>
      </section>
    </div>
  );
}
