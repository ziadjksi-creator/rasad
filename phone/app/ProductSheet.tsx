/** One item: every shop's price, the user's own between them, following it, and putting a wrong match right. */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CompareRow } from '../engine/own';
import { allowNotices } from '../job';
import { toast } from '../toast';
import { BY_HAND, STORE_KEYS, STORES, type HistoryPoint, type ProductItem, type ProductPriceRecord, type StoreKey, type StorePriceResult, type WatchEntry } from '../types';
import { ago, api, buzz, changed, day, digits, pct, sar, shareText, useLayer } from './bridge';
import { PriceHistory } from './Chart';
import { Avatar } from './Home';
import { canOpenShop, openShop } from '../shop-page';
import { Check, ExternalLink, Flag, Loader2, Pencil, RefreshCw, Search, Share2, Star, Trash2, X, Zap } from './icons';

export interface ProductView { product: ProductItem | null; record: ProductPriceRecord | null; history: HistoryPoint[]; watch: WatchEntry | null; rejected: StoreKey[]; off: StoreKey[]; /** not looked in by name: he turned that off for scans */ unsought: StoreKey[]; /** nobody knows what it is called */ nameless: boolean }

export function summaryText(v: ProductView): string {
  const lines = STORE_KEYS.flatMap((k) => {
    const s = v.record?.stores[k];
    return s?.found && s.price ? [`${STORES[k].name}: ${sar(s.price)} ر.س${v.record?.lowestStore === k ? ' ✅ الأرخص' : ''}${s.offer ? ` (${s.offer})` : ''}`] : [];
  });
  const at = STORE_KEYS.map((k) => v.record?.stores[k]).filter((s) => s?.found && s.scrapedAt).map((s) => s!.scrapedAt).sort()[0];
  return [v.product?.name || v.watch?.name || '', v.product?.id || v.watch?.id, '', ...(lines.length ? lines : ['لا يوجد سعر حالياً']), ...(lines.length && at ? ['', `الأسعار بتاريخ ${day(at)}`] : [])].join('\n');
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

interface Near { at: number; title: string; price: number; url: string; pic: string | null }
/** Shops whose products carry no barcode: "not found" there means the name was not certain, not that it is missing. */
const NAMED: StoreKey[] = ['nahdi', 'united', 'lemon'];
interface Live { busy: boolean; stores?: Partial<Record<StoreKey, StorePriceResult | null>> }

/** `scanned`: opened by the camera or a typed barcode, the lookup is on its way and prices appear as each shop answers. */
export function ProductSheet({ id, scanned = false, next, onClose }: { id: string; scanned?: boolean; /** the item after it in the list it was opened from */ next?: () => void; onClose: () => void }) {
  useLayer(onClose);
  const [view, setView] = useState<ProductView | null>(null);
  const [target, setTarget] = useState('');
  const [live, setLive] = useState<Live>({ busy: scanned });
  const [own, setOwn] = useState<CompareRow | null>(null);
  const [asking, setAsking] = useState<StoreKey | null>(null);
  const [hand, setHand] = useState('');
  const [page, setPage] = useState<{ url: string; title: string } | null>(null);
  const [name, setName] = useState<string | null>(null);
  const [gone, setGone] = useState(false);
  const [near, setNear] = useState<{ store: StoreKey; items: Near[] | null } | null>(null);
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
    if (target.trim()) allowNotices();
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
  const fromPage = async (store: StoreKey): Promise<void> => {
    const s = row(store);
    if (!s?.url) return;
    buzz();
    try {
      const got = await openShop(s.url, s.other ?? '', store === 'amazon' && !/\/dp\//.test(s.url) && s.url.includes(id));
      if (!got || !alive.current) return;
      setPage({ url: got.url, title: got.title });
      setHand(String(got.price));
      setAsking(store);
      buzz([20, 30, 20]);
    } catch (e) { toast((e as Error).message); }
  };
  const confirm = async (store: StoreKey): Promise<void> => {
    setAsking(null);
    buzz();
    try { show(await api<ProductView>('/api/confirm', { id, store })); toast('تمام، سعره يدخل في المقارنة من الآن'); changed(); } catch (e) { toast((e as Error).message); }
  };
  const closest = async (store: StoreKey): Promise<void> => {
    buzz(6);
    if (near?.store === store) return setNear(null);
    setNear({ store, items: null });
    try {
      const { items } = await api<{ items: Near[] }>(`/api/near?id=${encodeURIComponent(id)}&store=${store}`);
      if (alive.current) setNear((n) => (n?.store === store ? { store, items } : n));
    } catch (e) { setNear(null); toast((e as Error).message); }
  };
  const pick = async (store: StoreKey, x: Near): Promise<void> => {
    setNear(null);
    setFixing(store);
    buzz();
    try { show(await api<ProductView>('/api/pick', { id, store, at: x.at, url: x.url })); toast('تمام، حفظنا اختيارك وسعره يدخل في المقارنة'); changed(); } catch (e) { toast((e as Error).message); } finally { setFixing(null); }
  };
  const rename = async (): Promise<void> => {
    if (name!.trim() === view?.product?.name) return setName(null);
    setFixing('nahdi');
    try { show(await api<ProductView>('/api/rename', { id, name })); setName(null); toast('تم حفظ الاسم، والبحث بالاسم الجديد'); changed(); } catch (e) { toast((e as Error).message); } finally { setFixing(null); }
  };
  const remove = async (): Promise<void> => {
    try { await api('/api/remove', { ids: [id] }); toast('تم حذف الصنف من القائمة'); changed(); onClose(); } catch (e) { toast((e as Error).message); }
  };
  const saveHand = async (store: StoreKey): Promise<void> => {
    const n = hand.trim() ? Number(digits(hand)) : null;
    if (n !== null && !(n > 0)) return toast('اكتب سعراً صحيحاً');
    setAsking(null);
    setPage(null);
    try {
      show(await api<ProductView>('/api/manual', { id, store, price: n, ...(n === null ? {} : page ?? {}) }));
      toast(n === null ? `تم حذف سعر ${STORES[store].name}` : `تم حفظ سعر ${STORES[store].name} ${sar(n)} ر.س`);
      changed();
    } catch (e) { toast((e as Error).message); }
  };

  const row = (k: StoreKey): StorePriceResult | null | undefined => (live.busy ? live.stores?.[k] : null) ?? view?.record?.stores[k];
  const waiting = (k: StoreKey): boolean => live.busy && !BY_HAND.includes(k) && (!live.stores || live.stores[k] === null) && !row(k)?.found;
  const found = STORE_KEYS.filter((k) => row(k)?.found && row(k)!.price);
  // Only sure, buyable prices decide, unless there is nothing else
  const sure = found.filter((k) => row(k)!.matchMethod !== 'name_fuzzy' && row(k)!.inStock !== false && !row(k)!.old);
  const count = sure.length ? sure : found;
  const low = count.length ? Math.min(...count.map((k) => row(k)!.price!)) : null;
  const high = count.length ? Math.max(...count.map((k) => row(k)!.price!)) : null;
  const best = count.find((k) => row(k)!.price === low);
  const shown = useCount(low);
  const placeholder = !view?.product || /^منتج باركود/.test(view.product.name);
  const title = (placeholder && found.length ? row(found[0])!.title : null) || view?.product?.name || view?.watch?.name;
  const goal = view?.watch?.target ?? null;
  const order = STORE_KEYS.filter((k) => !view?.off.includes(k)).sort((a, b) => +BY_HAND.includes(a) - +BY_HAND.includes(b) || +!count.includes(a) - +!count.includes(b) || +!found.includes(a) - +!found.includes(b) || (row(a)?.price ?? 0) - (row(b)?.price ?? 0));
  const stamp = found.map((k) => row(k)!.scrapedAt).filter(Boolean).sort()[0];
  return (
    <div className="sheet-wrap">
      <button type="button" className="dim" aria-label="إخفاء اللوحة" onClick={onClose} />
      <section className="sheet product" role="dialog" aria-label="أسعار الصنف">
        <header>
          <div><h2>{title || <span dir="ltr">{id}</span>}</h2><small><button type="button" className="code" dir="ltr" aria-label={`نسخ الباركود ${id}`} onClick={() => void navigator.clipboard?.writeText(id).then(() => { buzz(6); toast('تم نسخ الباركود'); }).catch(() => undefined)}>{id}</button></small></div>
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
            const openHand = (): void => { setHand(ok ? String(s!.price) : ''); setPage(null); setAsking(asking === k ? null : k); };
            return (
              <div key={k} data-best={best === k || undefined} data-off={(!ok && !byHand) || undefined}>
                <Avatar store={k} />
                <span>{STORES[k].name}{ok && <small data-warn={s!.matchMethod === 'name_fuzzy' || s!.inStock === false || s!.old || undefined}>{byHand ? `${s!.old ? 'قديم، جدّده. ' : ''}أخذته ${day(s!.scrapedAt)}` : s!.matchMethod === 'name_fuzzy' ? 'تقريبي، راجعه' : s!.inStock === false ? 'نفدت الكمية' : s!.discountPct ? `خصم ${s!.discountPct}%` : s!.matchMethod === 'barcode' ? 'بالباركود' : 'بالاسم'}</small>}
                  {ok && s!.offer && <small className="offer"><Zap size={11} />{s!.offer}</small>}</span>
                {ok ? <b key={s!.scrapedAt + s!.price}>{sar(s!.price!)}</b> : waiting(k) ? <Loader2 size={17} className="spin" /> : byHand ? (view?.product && !live.busy ? <button type="button" className="typeit" onClick={() => (canOpenShop() ? void fromPage(k) : openHand())}>{canOpenShop() ? 'هات السعر' : 'اكتب السعر'}</button> : <i />) : NAMED.includes(k) && s && s.matchMethod !== 'error' && !live.busy && view?.product && !view.unsought.includes(k) ? <button type="button" className="typeit soft" aria-expanded={near?.store === k} aria-label={`أقرب منتجات ${STORES[k].name}`} onClick={() => void closest(k)}>غير مؤكد، اختر</button>
                  : <small>{s?.matchMethod === 'error' ? 'تعذر الاتصال' : !live.busy && view?.unsought.includes(k) ? 'لم نبحث بالاسم' : s ? 'لا يوجد بهذا الباركود' : view?.nameless && NAMED.includes(k) ? 'يحتاج اسم الصنف' : 'لم يُفحص'}</small>}
                {fixing === k ? <Loader2 size={16} className="spin" />
                  : byHand ? (ok && !live.busy ? <button type="button" aria-label={`تعديل سعر ${STORES[k].name}`} aria-expanded={asking === k} onClick={openHand}><Pencil size={16} /></button> : <i />)
                  : ok && !live.busy && view?.product ? <button type="button" aria-label={`راجع مطابقة ${STORES[k].name}`} aria-expanded={asking === k} onClick={() => setAsking(asking === k ? null : k)}><Flag size={16} /></button> : <i />}
                {(ok || byHand) && s?.url ? <a href={s.url} target="_blank" rel="noreferrer" aria-label={`فتح ${STORES[k].name}`}><ExternalLink size={15} /></a> : <i />}
                {near?.store === k && <div className="near">{near.items === null ? <Loader2 size={18} className="spin" /> : near.items.length ? <>
                  <p>لم نجد تطابقاً مؤكداً. إذا كان أحد هذه نفس الصنف اضغط عليه:</p>
                  {near.items.map((x) => <button key={x.at} type="button" onClick={() => void pick(k, x)}>{x.pic ? <img src={x.pic} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <i />}<span>{x.title}</span><b>{sar(x.price)}</b></button>)}</> : <p>لا يوجد منتج قريب من هذا الاسم.</p>}</div>}
                {asking === k && byHand && <p className="hand">{page ? <>من صفحتهم: <b>{page.title}</b><br />تأكد أنه نفس الصنف والحجم، ثم احفظ.</> : canOpenShop() ? <button type="button" className="again" onClick={() => void fromPage(k)}>افتح صفحتهم وخذ السعر الحالي</button> : 'افتح موقعهم من السهم، وشاهد السعر، واكتبه هنا.'}
                  {low !== null && Number(digits(hand)) > 0 && (Number(digits(hand)) > low * 2 || Number(digits(hand)) < low / 2) && <em data-warn="">بعيد عن باقي المتاجر ({sar(low)})، راجع الحجم أو عدد القطع.</em>}
                  <span><input inputMode="decimal" aria-label={`سعر ${STORES[k].name}`} value={hand} placeholder="0.00" onChange={(e) => setHand(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void saveHand(k)} /><button type="button" onClick={() => void saveHand(k)}>حفظ</button></span></p>}
                {ok && !byHand && !live.busy && fixing !== k && (asking === k || s!.matchMethod === 'name_fuzzy') && <p className="fix"><span>{s!.title}</span>{s!.matchMethod === 'name_fuzzy' && <button type="button" data-good="" onClick={() => void confirm(k)}><Check size={15} />المنتج صح</button>}<button type="button" onClick={() => void wrong(k, true)}>المنتج غلط، احذفه</button></p>}
                {!ok && fixing !== k && !live.busy && view?.rejected.includes(k) && <p className="fix"><span>حذفت منتجاً غير مطابق هنا</span><button type="button" onClick={() => void wrong(k, false)}>تراجع</button></p>}
              </div>
            );
          })}</div>
          {!live.busy && Boolean(view?.unsought.length) && view?.product && <button type="button" className="plain seek" onClick={() => { buzz(); void follow(api<ProductView>('/api/refresh', { id, stores: view.unsought })); }}><Search size={17} />ابحث بالاسم في {view.unsought.map((k) => STORES[k].name).join(' و')}</button>}
          {stamp && !live.busy && <p className="stamp">الأسعار مأخوذة {ago(stamp)}</p>}
          <label className="goal"><span>السعر المستهدف (ر.س)</span>
            <div><input inputMode="decimal" value={target} placeholder={low ? sar(low * 0.9) : '0.00'} onChange={(e) => setTarget(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void saveTarget()} /><button type="button" onClick={() => void saveTarget()}>حفظ</button></div>
            {goal && low && <small data-hit={low <= goal || undefined}>{low <= goal ? `وصل للمستهدف: ${sar(low)} ر.س` : `باقي ${sar(low - goal)} ر.س على المستهدف`}</small>}
          </label>
          <h3>سجل السعر</h3>
          <PriceHistory points={view?.history || []} target={goal} />
          {view?.product && !live.busy && <div className="item-tools">
            {name === null ? <button type="button" className="plain" onClick={() => setName(view.product!.name)}><Pencil size={16} />عدّل الاسم</button>
              : <form onSubmit={(e) => { e.preventDefault(); void rename(); }}><textarea className="field" rows={2} autoFocus aria-label="اسم الصنف" value={name} onChange={(e) => setName(e.target.value)} /><button type="submit" className="plain" disabled={fixing !== null}>{fixing ? <Loader2 size={16} className="spin" /> : 'حفظ الاسم'}</button></form>}
            {gone ? <div className="ask"><span>يُحذف الصنف من قائمتك.</span><button type="button" onClick={() => void remove()}>احذف</button><button type="button" onClick={() => setGone(false)}>رجوع</button></div>
              : <button type="button" className="plain bad" onClick={() => setGone(true)}><Trash2 size={16} />احذفه من القائمة</button>}
          </div>}
        </div>}
        <footer>
          <button type="button" data-on={view?.watch ? '' : undefined} disabled={!view?.product} onClick={() => void watch({ on: !view?.watch })}><Star size={18} fill={view?.watch ? 'currentColor' : 'none'} />{view?.watch ? 'متابَع' : 'تابِع'}</button>
          <button type="button" disabled={live.busy || !view?.product} onClick={() => void follow(api<ProductView>('/api/refresh', { id }))}><RefreshCw size={18} className={live.busy ? 'spin' : ''} />تحديث</button>
          <button type="button" disabled={!view || live.busy} onClick={() => view && void shareText(summaryText(view))}><Share2 size={18} />مشاركة</button>
          {next && <button type="button" className="next" onClick={() => { buzz(6); next(); }}>التالي</button>}
        </footer>
      </section>
    </div>
  );
}
