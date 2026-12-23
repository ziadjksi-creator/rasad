/** One item: every shop's price, the user's own between them, following it, and putting a wrong match right. */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CompareRow } from '../engine/own';
import { toast } from '../toast';
import { BY_HAND, STORE_KEYS, STORES, type HistoryPoint, type ProductItem, type ProductPriceRecord, type StoreKey, type StorePriceResult, type WatchEntry } from '../types';
import { ago, api, buzz, changed, day, digits, pct, sar, shareText, useLayer } from './bridge';
import { PriceHistory } from './Chart';
import { Avatar } from './Home';
import { ExternalLink, Flag, Loader2, Pencil, RefreshCw, Share2, Star, X, Zap } from './icons';

export interface ProductView { product: ProductItem | null; record: ProductPriceRecord | null; history: HistoryPoint[]; watch: WatchEntry | null; rejected: StoreKey[] }

export function summaryText(v: ProductView): string {
  const lines = STORE_KEYS.flatMap((k) => {
    const s = v.record?.stores[k];
    return s?.found && s.price ? [`${STORES[k].name}: ${sar(s.price)} ر.س${v.record?.lowestStore === k ? ' ✅ الأرخص' : ''}${s.offer ? ` (${s.offer})` : ''}`] : [];
  });
  return [v.product?.name || v.watch?.name || '', v.product?.id || v.watch?.id, '', ...(lines.length ? lines : ['لا يوجد سعر حالياً'])].join('\n');
}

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

/** Cheapest on the right, dearest on the left, and where the user's own price stands between them. */
function Gauge({ prices, own }: { prices: [StoreKey, number][]; own: number | null }) {
  const values = prices.map(([, p]) => p);
  const min = Math.min(...values);
  const max = Math.max(...values);
  if (prices.length < 2 || max - min < 0.01) return null;
  const at = (p: number): string => `${Math.min(100, Math.max(0, ((p - min) / (max - min)) * 100))}%`;
  return (
    <div className="gauge" role="img" aria-label={`الأسعار من ${sar(min)} إلى ${sar(max)}`}>
      <div>{prices.map(([k, p]) => <i key={k} style={{ right: at(p), background: STORES[k].color }} />)}{own !== null && <em style={{ right: at(own) }}>سعري</em>}</div>
      <p><span>الأرخص <b>{sar(min)}</b></span><span>الفرق <b>{sar(max - min)}</b></span><span>الأغلى <b>{sar(max)}</b></span></p>
    </div>
  );
}

interface Live { busy: boolean; stores?: Partial<Record<StoreKey, StorePriceResult | null>> }

/** `scanned`: opened by the camera or a typed barcode, the lookup is on its way and prices appear as each shop answers. */
export function ProductSheet({ id, scanned = false, onClose }: { id: string; scanned?: boolean; onClose: () => void }) {
  useLayer(onClose);
  const [view, setView] = useState<ProductView | null>(null);
  const [target, setTarget] = useState('');
  const [live, setLive] = useState<Live>({ busy: scanned });
  const [own, setOwn] = useState<CompareRow | null>(null);
  const [asking, setAsking] = useState<StoreKey | null>(null);
  const [hand, setHand] = useState('');
  const [fixing, setFixing] = useState<StoreKey | null>(null);
  const answered = useRef(0);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const show = useCallback((v: ProductView) => {
    if (!alive.current) return;
    setView(v);
    void api<{ row: CompareRow | null }>(`/api/own/item?id=${encodeURIComponent(id)}`).then((o) => alive.current && setOwn(o.row)).catch(() => undefined);
  }, [id]);
  const load = useCallback(() => api<ProductView>(`/api/product?id=${encodeURIComponent(id)}`).then((v) => { show(v); return v; }), [id, show]);

  /** Runs a question that takes a while, showing each shop's answer the moment it comes. */
  const follow = useCallback(async (job: Promise<ProductView>): Promise<void> => {
    setLive({ busy: true });
    answered.current = 0;
    let on = true;
    const tick = async (): Promise<void> => {
      const s = await api<Live>(`/api/live?id=${encodeURIComponent(id)}`).catch(() => null);
      if (!on || !alive.current) return;
      if (s?.busy) {
        setLive(s);
        const n = Object.values(s.stores || {}).filter((x) => x?.found).length;
        if (n > answered.current) buzz(8);
        answered.current = n;
      }
      setTimeout(() => void tick(), 120);
    };
    void tick();
    try { show(await job); } catch (e) { toast((e as Error).message); } finally {
      on = false;
      if (alive.current) setLive({ busy: false });
      changed();
    }
  }, [id, show]);
  useEffect(() => {
    void load().then((v) => setTarget(v.watch?.target ? String(v.watch.target) : '')).catch(() => undefined);
    if (scanned) void follow(api<ProductView>('/api/lookup', { barcode: id }));
  }, [id, scanned, load, follow]);

  const watch = async (body: { on?: boolean; target?: number | null }): Promise<void> => {
    try { setView(await api<ProductView>('/api/watch', { id, ...body })); buzz(); changed(); } catch (e) { toast((e as Error).message); }
  };
  const saveTarget = async (): Promise<void> => {
    const n = Number(digits(target));
    if (target.trim() && !(n > 0)) return toast('اكتب سعراً صحيحاً');
    await watch({ target: target.trim() ? n : null });
    toast(target.trim() ? `تم حفظ السعر المستهدف ${sar(n)} ر.س` : 'تم حذف السعر المستهدف');
  };
  /** Wrong product: drop it for good, and let that one shop look for its next candidate. */
  const wrong = async (store: StoreKey, on: boolean): Promise<void> => {
    setAsking(null);
    setFixing(store);
    buzz();
    try {
      const v = await api<ProductView>('/api/reject', { id, store, on });
      show(v);
      toast(on ? (v.record?.stores[store]?.found ? `تم حذفه، ووجدنا بديلاً في ${STORES[store].name}. راجعه` : 'تم حذف السعر ولن يظهر مرة أخرى') : 'رجعت المطابقة');
      changed();
    } catch (e) { toast((e as Error).message); } finally { setFixing(null); }
  };
  /** Shops that let no program in: the user reads the price on their page and types it here. */
  const saveHand = async (store: StoreKey): Promise<void> => {
    const n = hand.trim() ? Number(digits(hand)) : null;
    if (n !== null && !(n > 0)) return toast('اكتب سعراً صحيحاً');
    setAsking(null);
    try {
      show(await api<ProductView>('/api/manual', { id, store, price: n }));
      toast(n === null ? `تم حذف سعر ${STORES[store].name}` : `تم حفظ سعر ${STORES[store].name} ${sar(n)} ر.س`);
      changed();
    } catch (e) { toast((e as Error).message); }
  };

  const row = (k: StoreKey): StorePriceResult | null | undefined => (live.busy ? live.stores?.[k] : null) ?? view?.record?.stores[k];
  const waiting = (k: StoreKey): boolean => live.busy && !BY_HAND.includes(k) && (!live.stores || live.stores[k] === null) && !row(k)?.found;
  const found = STORE_KEYS.filter((k) => row(k)?.found && row(k)!.price);
  // Only sure, buyable prices decide, unless there is nothing else
  const sure = found.filter((k) => row(k)!.matchMethod !== 'name_fuzzy' && row(k)!.inStock !== false);
  const count = sure.length ? sure : found;
  const low = count.length ? Math.min(...count.map((k) => row(k)!.price!)) : null;
  const high = count.length ? Math.max(...count.map((k) => row(k)!.price!)) : null;
  const best = count.find((k) => row(k)!.price === low);
  const shown = useCount(low);
  const placeholder = !view?.product || /^منتج باركود/.test(view.product.name);
  const title = (placeholder && found.length ? row(found[0])!.title : null) || view?.product?.name || view?.watch?.name;
  const goal = view?.watch?.target ?? null;
  const order = [...STORE_KEYS].sort((a, b) => +BY_HAND.includes(a) - +BY_HAND.includes(b) || +!count.includes(a) - +!count.includes(b) || +!found.includes(a) - +!found.includes(b) || (row(a)?.price ?? 0) - (row(b)?.price ?? 0));
  const stamp = found.map((k) => row(k)!.scrapedAt).filter(Boolean).sort()[0];
  return (
    <div className="sheet-wrap">
      <button type="button" className="dim" aria-label="إخفاء اللوحة" onClick={onClose} />
      <section className="sheet product" role="dialog" aria-label="أسعار الصنف">
        <header>
          <div><h2>{title || <span dir="ltr">{id}</span>}</h2><small dir="ltr">{id}</small></div>
          <button type="button" aria-label="إخفاء" onClick={onClose}><X size={20} /></button>
        </header>
        <div className="hero">
          {best && shown !== null ? <>
            <Avatar store={best} />
            <b>{sar(shown)}<i>ر.س</i></b>
            <small>{sure.length ? 'الأرخص' : 'تقريبي'}: {STORES[best].name}{count.length > 1 && high! - low! >= 0.01 ? `، أوفر ${sar(high! - low!)}` : ''}</small>
            {row(best)?.url && <a href={row(best)!.url!} target="_blank" rel="noreferrer">افتح</a>}
          </> : <p>{live.busy ? 'جارٍ البحث في المتاجر...' : view ? 'لا يوجد سعر حتى الآن' : ''}</p>}
        </div>
        {(view || scanned) && <div className="sheet-body">
          {own?.sale != null && <div className="mine" data-kind={live.busy ? undefined : own.status}>
            <div><span>سعري</span><b>{sar(own.sale)}</b><i>ر.س</i></div>
            {own.cost !== null && <small>تكلفتي {sar(own.cost)}</small>}
            {!live.busy && <strong>{own.pct === null ? 'لا يوجد سعر سوق مؤكد للمقارنة' : own.status === 'near' ? 'نفس سعر السوق تقريباً' : `أنا ${own.status === 'above' ? 'أغلى' : 'أرخص'} من أقل سعر بـ ${sar(Math.abs(own.diff!))} ر.س (${pct(own.pct)})`}</strong>}
            {!live.busy && own.underCost && <strong data-warn="">سعر السوق أقل من تكلفتي</strong>}
          </div>}
          <Gauge prices={count.map((k) => [k, row(k)!.price!])} own={own?.sale ?? null} />
          <div className="shops">{order.map((k) => {
            const s = row(k);
            const ok = Boolean(s?.found && s.price);
            const byHand = BY_HAND.includes(k);
            const openHand = (): void => { setHand(ok ? String(s!.price) : ''); setAsking(asking === k ? null : k); };
            return (
              <div key={k} data-best={best === k || undefined} data-off={(!ok && !byHand) || undefined}>
                <Avatar store={k} />
                <span>{STORES[k].name}{ok && <small data-warn={s!.matchMethod === 'name_fuzzy' || s!.inStock === false || undefined}>{byHand ? `كتبته ${day(s!.scrapedAt)}` : s!.matchMethod === 'name_fuzzy' ? 'تقريبي، راجعه' : s!.inStock === false ? 'نفدت الكمية' : s!.discountPct ? `خصم ${s!.discountPct}%` : s!.matchMethod === 'barcode' ? 'بالباركود' : 'بالاسم'}</small>}
                  {ok && s!.offer && <small className="offer"><Zap size={11} />{s!.offer}</small>}</span>
                {ok ? <b key={s!.scrapedAt + s!.price}>{sar(s!.price!)}</b> : waiting(k) ? <Loader2 size={17} className="spin" /> : byHand ? (view?.product && !live.busy ? <button type="button" className="typeit" onClick={openHand}>اكتب السعر</button> : <i />) : <small>{s?.matchMethod === 'error' ? 'تعذر الاتصال' : s ? 'غير متوفر' : 'لم يُفحص'}</small>}
                {fixing === k ? <Loader2 size={16} className="spin" />
                  : byHand ? (ok && !live.busy ? <button type="button" aria-label={`تعديل سعر ${STORES[k].name}`} aria-expanded={asking === k} onClick={openHand}><Pencil size={16} /></button> : <i />)
                  : ok && !live.busy && view?.product ? <button type="button" aria-label={`المطابقة غلط: ${STORES[k].name}`} aria-expanded={asking === k} onClick={() => setAsking(asking === k ? null : k)}><Flag size={16} /></button> : <i />}
                {(ok || byHand) && s?.url ? <a href={s.url} target="_blank" rel="noreferrer" aria-label={`فتح ${STORES[k].name}`}><ExternalLink size={15} /></a> : <i />}
                {asking === k && byHand && <p className="hand">افتح موقعهم من السهم، وشوف السعر، واكتبه هنا.
                  <span><input inputMode="decimal" aria-label={`سعر ${STORES[k].name}`} value={hand} placeholder="0.00" onChange={(e) => setHand(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void saveHand(k)} /><button type="button" onClick={() => void saveHand(k)}>حفظ</button></span></p>}
                {asking === k && ok && !byHand && <p className="fix"><span>{s!.title}</span><button type="button" onClick={() => void wrong(k, true)}>المنتج غلط، احذفه</button></p>}
                {!ok && fixing !== k && !live.busy && view?.rejected.includes(k) && <p className="fix"><span>حذفت منتجاً غير مطابق هنا</span><button type="button" onClick={() => void wrong(k, false)}>تراجع</button></p>}
              </div>
            );
          })}</div>
          {stamp && !live.busy && <p className="stamp">الأسعار مأخوذة {ago(stamp)}</p>}
          <label className="goal"><span>السعر المستهدف (ر.س)</span>
            <div><input inputMode="decimal" value={target} placeholder={low ? sar(low * 0.9) : '0.00'} onChange={(e) => setTarget(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void saveTarget()} /><button type="button" onClick={() => void saveTarget()}>حفظ</button></div>
            {goal && low && <small data-hit={low <= goal || undefined}>{low <= goal ? `وصل للمستهدف: ${sar(low)} ر.س` : `باقي ${sar(low - goal)} ر.س على المستهدف`}</small>}
          </label>
          <h3>سجل السعر</h3>
          <PriceHistory points={view?.history || []} target={goal} />
        </div>}
        <footer>
          <button type="button" data-on={view?.watch ? '' : undefined} disabled={!view?.product} onClick={() => void watch({ on: !view?.watch })}><Star size={18} fill={view?.watch ? 'currentColor' : 'none'} />{view?.watch ? 'متابَع' : 'تابِع'}</button>
          <button type="button" disabled={live.busy || !view?.product} onClick={() => void follow(api<ProductView>('/api/refresh', { id }))}><RefreshCw size={18} className={live.busy ? 'spin' : ''} />تحديث</button>
          <button type="button" disabled={!view || live.busy} onClick={() => view && void shareText(summaryText(view))}><Share2 size={18} />مشاركة</button>
        </footer>
      </section>
    </div>
  );
}
