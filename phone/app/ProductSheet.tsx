import { useCallback, useEffect, useRef, useState } from 'react';
import type { ProductItem, ProductPriceRecord, StorePriceResult } from '../../upstream/src/types';
import type { HistoryPoint, WatchEntry } from '../history';
import { toast } from '../toast';
import { api, buzz, sar, shareText, storeLetter, STORES, storeName, useLayer } from './bridge';
import { PriceHistory } from './Chart';
import type { CompareRow } from '../own';
import { pctText } from './OwnScreen';
import { ExternalLink, Flag, Loader2, Pencil, RefreshCw, Share2, Star, X } from './icons';

export interface ProductView { product: ProductItem | null; record: ProductPriceRecord | null; history: HistoryPoint[]; watch: WatchEntry | null; rejected: string[] }

export function summaryText(v: ProductView): string {
  const name = v.product?.name || v.watch?.name || '';
  const lines = Object.keys(STORES).map((k) => {
    const s = v.record?.stores?.[k as keyof typeof v.record.stores];
    return `${storeName(k)}: ${s?.found && s.price ? `${sar(s.price)} ر.س${v.record?.lowestStore === k ? ' ✅ الأرخص' : ''}` : k === 'dawaa' ? 'لم يُكتب سعره' : 'غير متوفر'}`;
  });
  return [name, v.product?.id || v.watch?.id, '', ...lines].join('\n');
}

const toNumber = (t: string): number => Number(t.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace('٫', '.').replace(',', '.'));
const day = (iso: string): string => new Date(iso).toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', { day: 'numeric', month: 'long' });

/** Numbers run to their new value instead of jumping. */
function useCount(value: number | null): number | null {
  const [n, setN] = useState(value);
  const from = useRef(value ?? 0);
  useEffect(() => {
    if (value === null) return setN(null);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return setN(value);
    const a = from.current;
    const t0 = performance.now();
    let id = 0;
    const step = (t: number): void => {
      const k = Math.min(1, (t - t0) / 420);
      from.current = k < 1 ? a + (value - a) * (1 - (1 - k) ** 3) : value;
      setN(from.current);
      if (k < 1) id = requestAnimationFrame(step);
    };
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
  }, [value]);
  return n;
}
const Avatar = ({ store }: { store: string }) => <i className="lk-av" aria-hidden="true" style={{ background: STORES[store].color }}>{storeLetter(store)}</i>;

/** Cheapest on the right, dearest on the left, and where the user's own price stands between them. */
function Gauge({ prices, own }: { prices: [string, number][]; own: number | null }) {
  const values = prices.map(([, p]) => p);
  const min = Math.min(...values);
  const max = Math.max(...values);
  if (prices.length < 2 || max - min < 0.01) return null;
  const at = (p: number): string => `${Math.min(100, Math.max(0, ((p - min) / (max - min)) * 100))}%`;
  return (
    <div className="lk-gauge" role="img" aria-label={`الأسعار من ${sar(min)} إلى ${sar(max)}`}>
      <div>{prices.map(([k, p]) => <i key={k} style={{ right: at(p), background: STORES[k].color }} />)}{own !== null && <em style={{ right: at(own) }}>سعري</em>}</div>
      <p><span>الأرخص <b>{sar(min)}</b></span><span>الفرق <b>{sar(max - min)}</b></span><span>الأغلى <b>{sar(max)}</b></span></p>
    </div>
  );
}

interface LiveStatus { busy: boolean; stores?: Record<string, StorePriceResult | null> }

/** `scanned`: opened by the camera, a lookup is on its way and prices appear as each store answers. */
export function ProductSheet({ id, scanned: fromScan = false, onClose }: { id: string; scanned?: boolean; onClose: () => void }) {
  useLayer(onClose);
  const [scanned] = useState(fromScan);
  const [view, setView] = useState<ProductView | null>(null);
  const [target, setTarget] = useState('');
  const [busy, setBusy] = useState(false);
  const [live, setLive] = useState<LiveStatus>({ busy: scanned });
  const answered = useRef(0);
  const [own, setOwn] = useState<CompareRow | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [hand, setHand] = useState('');
  const [fixing, setFixing] = useState<string | null>(null);
  const load = useCallback(() => {
    void api<{ row: CompareRow | null }>(`/api/phone/own/item?id=${encodeURIComponent(id)}`).then((o) => setOwn(o.row)).catch(() => undefined);
    return api<ProductView>(`/api/phone/product?id=${encodeURIComponent(id)}`).then((v) => (setView(v), v));
  }, [id]);
  useEffect(() => void load().then((v) => setTarget(v.watch?.target ? String(v.watch.target) : '')), [load]);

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
    const n = toNumber(target);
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

  /** Wrong product: drop it for good, and let that one store look for its next candidate. */
  const setWrong = async (store: string, on: boolean): Promise<void> => {
    setAsking(null);
    setFixing(store);
    buzz();
    try {
      await api('/api/phone/reject', { id, store, on });
      await api('/api/scrape/one', { productId: id, stores: [store] });
      const v = await load();
      const next = v.record?.stores?.[store as keyof typeof v.record.stores];
      toast(on ? (next?.found ? `تم حذفه، ووجدنا بديلاً في ${storeName(store)}. راجعه` : 'تم حذف السعر ولن يظهر مرة أخرى') : 'رجعت المطابقة');
      window.dispatchEvent(new Event('phone:changed'));
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setFixing(null);
    }
  };

  /** Al-Dawaa: the user reads the price on its own page and types it here. */
  const saveHand = async (): Promise<void> => {
    const n = hand.trim() ? toNumber(hand) : null;
    if (n !== null && !(n > 0)) return toast('اكتب سعراً صحيحاً');
    setAsking(null);
    setFixing('dawaa');
    try {
      await api('/api/phone/manual', { id, price: n });
      await api('/api/scrape/one', { productId: id, stores: ['dawaa'] });
      await load();
      toast(n === null ? 'تم حذف سعر الدواء' : `تم حفظ سعر الدواء ${sar(n)} ر.س`);
      window.dispatchEvent(new Event('phone:changed'));
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setFixing(null);
    }
  };

  // The last known price stays on screen, dimmed, until its store answers
  const row = (k: string): StorePriceResult | null | undefined =>
    (live.busy ? live.stores?.[k] : null) ?? view?.record?.stores?.[k as keyof typeof view.record.stores];
  const waiting = (k: string): boolean => live.busy && (!live.stores || live.stores[k] === null);
  const found = Object.keys(STORES).filter((k) => row(k)?.found && row(k)?.price);
  const low = found.length ? Math.min(...found.map((k) => row(k)!.price!)) : null;
  const best = found.find((k) => row(k)!.price === low);
  const high = found.length ? Math.max(...found.map((k) => row(k)!.price!)) : null;
  const shown = useCount(low);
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
        <div className="ph-hero">
          {best && shown !== null ? (
            <>
              <Avatar store={best} />
              <b>{sar(shown)}<i>ر.س</i></b>
              <small>الأرخص: {storeName(best)}{found.length > 1 && high! - low! >= 0.01 ? `، أوفر ${sar(high! - low!)}` : ''}</small>
              {row(best)?.url && <a href={row(best)!.url!} target="_blank" rel="noreferrer">افتح</a>}
            </>
          ) : <p>{live.busy ? 'جارٍ البحث في المتاجر...' : view ? 'لا يوجد سعر حتى الآن' : ''}</p>}
        </div>
        {(view || scanned) && (
          <div className="ph-sheet-body">
            {own?.sale != null && (
              <div className="ph-own" data-kind={live.busy ? undefined : own.status}>
                <div><span>سعري</span><b>{sar(own.sale)}</b><i>ر.س</i></div>
                {own.cost !== null && <small>تكلفتي {sar(own.cost)}</small>}
                {!live.busy && <strong>{own.pct === null ? 'لا يوجد سعر سوق مؤكد للمقارنة'
                  : own.status === 'near' ? 'نفس سعر السوق تقريباً'
                  : `أنا ${own.status === 'above' ? 'أغلى' : 'أرخص'} من أقل سعر بـ ${sar(Math.abs(own.diff!))} ر.س (${pctText(own.pct)})`}</strong>}
                {!live.busy && own.underCost && <strong data-warn="">سعر السوق أقل من تكلفتي</strong>}
              </div>
            )}
            <Gauge prices={found.map((k) => [k, row(k)!.price!])} own={own?.sale ?? null} />
            <div className="ph-stores">
              {Object.keys(STORES).map((k) => {
                const s = row(k);
                const ok = s?.found && s.price;
                const byHand = k === 'dawaa';
                const openHand = (): void => { setHand(ok && s ? String(s.price) : ''); setAsking(asking === k ? null : k); };
                return (
                  <div key={k} data-best={best === k || undefined}>
                    <Avatar store={k} />
                    <span>{storeName(k)}{ok && (s!.engine === 'manual' ? <small>كتبته {day(s!.scrapedAt)}</small> : s!.matchMethod === 'name_fuzzy' ? <small data-warn="">تقريبي، راجعه</small> : s!.inStock === false ? <small data-warn="">نفدت الكمية</small> : s!.discountPct ? <small>خصم {s!.discountPct}%</small> : null)}</span>
                    {ok ? <b className="ph-pop" key={s!.scrapedAt} data-old={waiting(k) || undefined}>{sar(s!.price!)}</b> : waiting(k) ? <Loader2 size={17} className="ph-spin" /> : byHand ? (view?.product && !live.busy ? <button type="button" className="ph-typeit" onClick={openHand}>اكتب السعر</button> : <i />) : <small>{s?.matchMethod === 'error' ? 'تعذر الجلب' : 'غير متوفر'}</small>}
                    {fixing === k ? <Loader2 size={16} className="ph-spin" />
                      : byHand ? (ok && !live.busy && view?.product ? <button type="button" aria-label="تعديل سعر الدواء" aria-expanded={asking === k} onClick={openHand}><Pencil size={16} /></button> : <i />)
                      : ok && !live.busy && view?.product ? <button type="button" aria-label={`المطابقة غلط: ${storeName(k)}`} aria-expanded={asking === k} onClick={() => setAsking(asking === k ? null : k)}><Flag size={16} /></button> : <i />}
                    {(ok || byHand) && s?.url ? <a href={s.url} target="_blank" rel="noreferrer" aria-label={`فتح ${storeName(k)}`}><ExternalLink size={15} /></a> : <i />}
                    {asking === k && byHand && (
                      <p className="ph-hand">
                        افتح موقعهم من السهم، وشوف السعر، واكتبه هنا.{ok && s ? ` آخر سعر مكتوب يوم ${day(s.scrapedAt)}.` : ''}
                        <span>
                          <input inputMode="decimal" aria-label="سعر الدواء" value={hand} placeholder="0.00" onChange={(e) => setHand(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void saveHand()} />
                          <button type="button" onClick={() => void saveHand()}>حفظ</button>
                        </span>
                      </p>
                    )}
                    {asking === k && ok && !byHand && (
                      <p className="ph-wrong"><span>{s!.title}</span><button type="button" onClick={() => void setWrong(k, true)}>المنتج غلط، احذفه</button></p>
                    )}
                    {!ok && fixing !== k && !live.busy && view?.rejected?.includes(k) && (
                      <p className="ph-wrong"><span>حذفت منتجاً غير مطابق هنا</span><button type="button" onClick={() => void setWrong(k, false)}>تراجع</button></p>
                    )}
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
