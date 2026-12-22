import { useCallback, useEffect, useRef, useState } from 'react';
import type { ProductItem, ProductPriceRecord, StorePriceResult } from '../../upstream/src/types';
import type { HistoryPoint, WatchEntry } from '../history';
import { toast } from '../toast';
import { api, buzz, sar, shareText, STORES, storeName, useLayer } from './bridge';
import { PriceHistory } from './Chart';
import { ExternalLink, Loader2, RefreshCw, Share2, Star, X } from './icons';

export interface ProductView { product: ProductItem | null; record: ProductPriceRecord | null; history: HistoryPoint[]; watch: WatchEntry | null }

export function summaryText(v: ProductView): string {
  const name = v.product?.name || v.watch?.name || '';
  const lines = Object.keys(STORES).map((k) => {
    const s = v.record?.stores?.[k as keyof typeof v.record.stores];
    return `${storeName(k)}: ${s?.found && s.price ? `${sar(s.price)} ر.س${v.record?.lowestStore === k ? ' ✅ الأرخص' : ''}` : 'غير متوفر'}`;
  });
  return [name, v.product?.id || v.watch?.id, '', ...lines].join('\n');
}

interface LiveStatus { busy: boolean; stores?: Record<string, StorePriceResult | null> }

/** `scanned`: opened by the camera, a lookup is on its way and prices appear as each store answers. */
export function ProductSheet({ id, scanned: fromScan = false, onClose, onNahdi }: { id: string; scanned?: boolean; onClose: () => void; onNahdi: (id: string) => void }) {
  useLayer(onClose);
  const [scanned] = useState(fromScan);
  const [view, setView] = useState<ProductView | null>(null);
  const [target, setTarget] = useState('');
  const [busy, setBusy] = useState(false);
  const [live, setLive] = useState<LiveStatus>({ busy: scanned });
  const answered = useRef(0);
  const load = useCallback(() => api<ProductView>(`/api/phone/product?id=${encodeURIComponent(id)}`).then((v) => (setView(v), v)), [id]);
  useEffect(() => void load().then((v) => setTarget(v.watch?.target ? String(v.watch.target) : '')), [load]);

  const [smart, setSmart] = useState(false);
  useEffect(() => void api<{ enabled: boolean }>('/api/phone/nahdi').then((s) => setSmart(s.enabled)).catch(() => undefined), []);
  // A choice made for Nahdi changes the price shown here
  useEffect(() => {
    const again = (): void => void load().catch(() => undefined);
    addEventListener('phone:changed', again);
    return () => removeEventListener('phone:changed', again);
  }, [load]);

  // Follow the lookup: poll fast while it runs, then show the stored result
  const following = scanned || busy;
  useEffect(() => {
    if (!following) return;
    let on = true;
    let started = false;
    const t0 = Date.now();
    const tick = async (): Promise<void> => {
      const s = await api<LiveStatus>(`/api/phone/live?id=${encodeURIComponent(id)}`).catch(() => null);
      if (!on) return;
      if (s?.busy) {
        started = true;
        setLive(s);
        const n = Object.values(s.stores || {}).filter((x) => x?.found).length;
        if (n > answered.current) buzz(8);
        answered.current = n;
      } else if (started || Date.now() - t0 > 4000) {
        await load().catch(() => undefined);
        if (on) setLive({ busy: false });
        return;
      }
      setTimeout(() => void tick(), 120);
    };
    void tick();
    return () => { on = false; };
  }, [following, id, load]);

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

  // The last known price stays on screen, dimmed, until its store answers
  const row = (k: string): StorePriceResult | null | undefined =>
    (live.busy ? live.stores?.[k] : null) ?? view?.record?.stores?.[k as keyof typeof view.record.stores];
  const waiting = (k: string): boolean => live.busy && (!live.stores || live.stores[k] === null);
  const found = Object.keys(STORES).filter((k) => row(k)?.found && row(k)?.price);
  const low = found.length ? Math.min(...found.map((k) => row(k)!.price!)) : null;
  const best = found.find((k) => row(k)!.price === low);
  const placeholder = !view?.product || /^منتج باركود/.test(view.product.name);
  const title = (placeholder && found.length ? row(found[0])!.title : null) || view?.product?.name || view?.watch?.name;
  const watched = Boolean(view?.watch);
  const goal = view?.watch?.target ?? null;
  return (
    <div className="ph-sheet-wrap">
      <button type="button" className="ph-dim" aria-label="إخفاء اللوحة" onClick={onClose} />
      <section className="ph-sheet" role="dialog" aria-label="متابعة المنتج">
        <header>
          <h2>{title || <span dir="ltr">{id}</span>}</h2>
          <button type="button" aria-label="إخفاء" onClick={onClose}><X size={20} /></button>
        </header>
        {(view || scanned) && (
          <div className="ph-sheet-body">
            <div className="ph-stores">
              {Object.keys(STORES).map((k) => {
                const s = row(k);
                const ok = s?.found && s.price;
                return (
                  <div key={k} data-best={best === k || undefined}>
                    <span>{storeName(k)}</span>
                    {ok ? <b className="ph-pop" key={s!.scrapedAt} data-old={waiting(k) || undefined}>{sar(s!.price!)}</b> : waiting(k) ? <Loader2 size={17} className="ph-spin" /> : <small>{s?.matchMethod === 'error' ? 'تعذر الجلب' : 'غير متوفر'}</small>}
                    {ok && s?.url ? <a href={s.url} target="_blank" rel="noreferrer" aria-label={`فتح ${storeName(k)}`}><ExternalLink size={15} /></a> : <i />}
                  </div>
                );
              })}
            </div>

            {smart && !live.busy && view?.product && (() => {
              const n = view.record?.stores?.nahdi;
              const unsure = n?.found && n.matchMethod === 'name_fuzzy';
              return (
                <button type="button" className="ph-link" data-warn={unsure || undefined} onClick={() => onNahdi(id)}>
                  {unsure ? 'سعر النهدي تقريبي: تأكد من المنتج' : n?.found ? 'منتج النهدي غير صحيح؟ غيّره' : 'ابحث عن المنتج في النهدي'}
                </button>
              );
            })()}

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
            <PriceHistory points={view?.history || []} target={goal} />
          </div>
        )}
        <footer>
          <button type="button" data-on={watched || undefined} disabled={!view?.product} onClick={() => void setWatch({ on: !watched })}>
            <Star size={18} fill={watched ? 'currentColor' : 'none'} />{watched ? 'متابَع' : 'تابِع'}
          </button>
          <button type="button" disabled={busy || live.busy || !view?.product} onClick={() => void refresh()}><RefreshCw size={18} className={busy ? 'ph-spin' : ''} />تحديث</button>
          <button type="button" disabled={!view || live.busy} onClick={() => view && void shareText(summaryText(view))}><Share2 size={18} />مشاركة</button>
        </footer>
      </section>
    </div>
  );
}
