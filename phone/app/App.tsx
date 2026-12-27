/** Which screen is open, and the bar that moves between them. */
import { type CSSProperties, useCallback, useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { background, planJob } from '../job';
import { toast } from '../toast';
import { APP_VERSION } from '../updates';
import { AddScreen, type Brought, Start } from './Add';
import { api, buzz, changed, num, useChanged, useEngine, useLayer } from './bridge';
import { FirstRead, Home } from './Home';
import { BarChart3, Boxes, ChevronUp, FileSpreadsheet, Home as HomeIcon, ListPlus, Loader2, Menu, ScanBarcode, Star, Store, Trash2, Users } from './icons';
import { ListsScreen } from './Lists';
import { MarketScreen } from './Market';
import { OwnScreen } from './OwnScreen';
import { ProductSheet } from './ProductSheet';
import { Scanner, warmDecoder } from './Scanner';
import { StoresScreen } from './Stores';
import { WatchScreen } from './WatchScreen';

type Screen = 'home' | 'market' | 'watch' | 'own' | 'stores' | 'add' | 'lists';
const kept = (k: string): string => { try { return localStorage.getItem(k) || ''; } catch { return ''; } };
const keep = (k: string, v: string): void => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };

/** His whole data, gone after one question. */
function Wipe({ total, lists, onDone }: { total: number; lists: number; onDone: () => void }) {
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const wipe = async (): Promise<void> => {
    buzz([20, 40, 20]);
    setBusy(true);
    try {
      await api('/api/wipe', {});
      for (const k of ['rasad.stock', 'rasad.seen']) keep(k, '');
      toast('تم حذف كل بياناتك من الهاتف');
      changed();
      onDone();
    } catch (e) { toast((e as Error).message); setBusy(false); }
  };
  if (!sure) return <button type="button" className="plain bad" onClick={() => { buzz(8); setSure(true); }}><Trash2 size={17} />حذف كل البيانات</button>;
  return (
    <div className="ask wipe" role="alertdialog" aria-label="تأكيد حذف كل البيانات">
      <span><b>حذف كل بياناتك؟ لا يمكن الرجوع.</b>{lists > 1 ? `تُحذف القوائم كلها (${num(lists)})` : <>تُحذف القائمة{total > 0 && ` (${num(total)} صنف)`}</>} وأسعارك والتكلفة والرصيد، والمتابعة، والأسعار التي كتبتها، وسجل التغيرات. ملفاتك الأصلية ومنتجات المتاجر لا تتأثر.</span>
      <button type="button" disabled={busy} onClick={() => void wipe()}>{busy ? <Loader2 size={17} className="spin" /> : 'احذف الكل'}</button>
      <button type="button" disabled={busy} onClick={() => setSure(false)}>رجوع</button>
    </div>
  );
}

function More({ onClose, go, total, lists, byName, onByName, onWiped }: { byName: boolean; onByName: (on: boolean) => void; total: number; lists: number; onWiped: () => void; onClose: () => void; go: (s: Screen) => void }) {
  useLayer(onClose);
  const items: [Screen, string, string, string, typeof Boxes][] = [
    ['own', 'أسعاري والسوق', 'من أغلى ومن أرخص، وتقرير إكسيل', '#e0344a', BarChart3],
    ['add', 'إضافة أصناف', 'ملف إكسيل، لصق، أو باركود', '#6d3df0', ListPlus],
    ['lists', 'القوائم والعملاء', 'قائمة لكل عميل، ونسخة احتياطية', '#1f8f6a', Users],
    ['stores', 'المتاجر والتحديث', 'شغّل أو أوقف أي متجر، ومواعيد التحديث', '#3f7bf2', Store],
    ['market', 'تحليل السوق', 'من الأرخص، والماركات، وأكبر الفروق', '#f08a1d', FileSpreadsheet],
  ];
  return (
    <div className="sheet-wrap"><button type="button" className="dim" aria-label="إغلاق القائمة" onClick={onClose} />
      <section className="sheet menu" role="dialog" aria-label="المزيد">
        <ul>{items.map(([k, t, d, c, Icon]) => <li key={k}><button type="button" style={{ '--k': c } as CSSProperties} onClick={() => go(k)}><Icon size={24} /><b>{t}</b><span>{d}</span></button></li>)}</ul>
        <button type="button" className="switch" role="switch" aria-checked={byName} onClick={() => onByName(!byName)}><span><b>البحث بالاسم بعد الفحص</b><small>{byName ? 'يبحث في النهدي والمتحدة وليمون بعد كل باركود' : 'موقوف: الفحص أسرع، والمتاجر الثلاثة تبحث فيها بزر داخل الصنف'}</small></span><i /></button>
        <Wipe total={total} lists={lists} onDone={onWiped} />
        <p>رصد V2، إصدار <bdi>{APP_VERSION}</bdi></p>
      </section>
    </div>
  );
}

export function App() {
  const [stock, setStockState] = useState(() => kept('rasad.stock') === '1');
  const { status, kpis, poke, error } = useEngine(stock);
  const [screen, setScreen] = useState<Screen>('home');
  const [more, setMore] = useState(false);
  const [scan, setScan] = useState(false);
  const [sheet, setSheet] = useState<{ id: string; scanned: boolean; /** the list it was opened from, as it stood then */ among?: string[] } | null>(null);
  const [latest, setLatest] = useState<string | null>(null);
  const [far, setFar] = useState(false);
  const setStock = useCallback((on: boolean) => { keep('rasad.stock', on ? '1' : ''); setStockState(on); }, []);
  const onStock = stock && Boolean(status?.hasStock);

  const summary = useCallback(() => void api<{ latest: string | null }>('/api/summary').then((s) => setLatest(s.latest)).catch(() => undefined), []);
  useEffect(summary, [summary]);
  useChanged(summary);
  const fresh = Boolean(latest && latest > kept('rasad.seen'));
  useEffect(() => {
    const t = setTimeout(warmDecoder, 1500); // so the first scan is as fast as the tenth
    const f = (): void => setFar(scrollY > 1200);
    // The keyboard takes half the screen: the bar steps aside for it
    // and comes back a moment later, not under the finger that is on its way to a button
    let back: ReturnType<typeof setTimeout> | undefined;
    const typing = (e: FocusEvent): void => {
      clearTimeout(back);
      const on = e.type === 'focusin' && /^(?:INPUT|TEXTAREA)$/.test((e.target as Element).tagName);
      if (on) document.documentElement.setAttribute('data-typing', '');
      else back = setTimeout(() => document.documentElement.removeAttribute('data-typing'), 350);
    };
    addEventListener('scroll', f, { passive: true });
    addEventListener('focusin', typing);
    addEventListener('focusout', typing);
    return () => { clearTimeout(t); removeEventListener('scroll', f); removeEventListener('focusin', typing); removeEventListener('focusout', typing); };
  }, []);
  // The phone's own clock is told whenever the hour of the daily update changes
  const auto = status?.auto;
  useEffect(() => { if (auto) void planJob(auto); }, [auto?.every, auto?.at, auto?.wifi]);

  // The end of an update is news
  const done = status?.done?.t;
  const [said, setSaid] = useState<string | undefined>();
  useEffect(() => {
    if (!done || done === said || status?.running) return;
    if (said !== undefined || Date.now() - Date.parse(done) < 600_000) {
      const d = status!.done!;
      const down = d.failed.length;
      if (down && !d.prices) toast('تعذر الوصول للمتاجر، والأسعار المعروضة من آخر تحديث. راجع الإنترنت وحاول مرة أخرى');
      else toast(`اكتمل التحديث${down ? ` ما عدا ${num(down)} من المتاجر` : ''}: ${num(d.prices)} سعر خلال ${d.seconds < 90 ? `${Math.max(1, d.seconds)} ثانية` : `${Math.round(d.seconds / 60)} دقائق`}${d.down + d.up ? `، ${num(d.down)} نزل و${num(d.up)} زاد` : ''}`);
    }
    setSaid(done);
  }, [done, said, status]);

  const open = useCallback((id: string, among?: string[]) => setSheet({ id, scanned: false, among }), []);
  const after = sheet?.among?.[sheet.among.indexOf(sheet.id) + 1];
  const lookup = useCallback((id: string) => { setScan(false); setSheet({ id, scanned: true }); }, []);
  const go = (s: Screen): void => {
    buzz(8);
    setMore(false);
    if (s === 'watch' && latest) keep('rasad.seen', latest);
    if (s === 'home' && screen === 'home') scrollTo({ top: 0, behavior: 'smooth' });
    setScreen(s);
  };
  const many = (codes: string[]): void => {
    setScan(false);
    if (codes.length === 1) return lookup(codes[0]);
    void api<Brought>('/api/import', { text: codes.join('\n'), mode: 'merge' }).then((r) => { toast(`أُضيف ${num(r.added)} صنف، وجارٍ جلب أسعارها`); changed(); poke(); }).catch((e: Error) => toast(e.message));
  };
  if (!status || !kpis) return <div id="boot">{error ? <p>{error}</p> : <Loader2 size={34} className="spin" />}</div>;
  const home = (): void => setScreen('home');
  return (
    <div id="app">
      {status.total === 0 ? <><header className="hd small"><div className="hd-top"><div><h1>رصد V2</h1><small>إصدار {APP_VERSION}</small></div></div></header><div className="first-wrap"><FirstRead status={status} poke={poke} /></div><Start onCode={lookup} onScan={() => setScan(true)} onOwn={() => go('own')} onPaste={() => go('add')} /></>
        : <main><Home status={status} kpis={kpis} poke={poke} stock={onStock} setStock={setStock} onOpen={open} onScan={() => setScan(true)} onOwn={() => go('own')} /></main>}
      {screen === 'market' && <MarketScreen onClose={home} onOpen={open} />}
      {screen === 'watch' && <WatchScreen onClose={home} onOpen={open} />}
      {screen === 'own' && <OwnScreen stock={onStock} setStock={setStock} hasStock={status.hasStock} onClose={home} onOpen={open} />}
      {screen === 'stores' && <StoresScreen status={status} kpis={kpis} poke={poke} onClose={home} background={Capacitor.isNativePlatform() && background()} />}
      {screen === 'lists' && <ListsScreen onClose={home} onSwitched={() => { setLatest(null); poke(); scrollTo(0, 0); }} />}
      {screen === 'add' && <AddScreen total={status.total} onClose={home} onCode={lookup} />}
      {far && screen === 'home' && !sheet && <button type="button" className="up" aria-label="إلى الأعلى" onClick={() => scrollTo({ top: 0, behavior: 'smooth' })}><ChevronUp size={22} /></button>}
      <nav className="nav" aria-label="التنقل الرئيسي">
        <button type="button" data-on={screen === 'home' || undefined} onClick={() => go('home')}><HomeIcon size={22} />الأسعار</button>
        <button type="button" data-on={screen === 'own' || undefined} onClick={() => go('own')}><BarChart3 size={22} />أسعاري</button>
        <button type="button" className="fab" aria-label="مسح باركود" onClick={() => { buzz(); setScan(true); }}><ScanBarcode size={28} /></button>
        <button type="button" data-on={screen === 'watch' || undefined} data-dot={(fresh && screen !== 'watch') || undefined} onClick={() => go('watch')}><Star size={22} />المتابعة</button>
        <button type="button" data-on={more || ['stores', 'add', 'market', 'lists'].includes(screen) || undefined} onClick={() => { buzz(8); setMore(true); }}><Menu size={22} />المزيد</button>
      </nav>
      {more && <More onClose={() => setMore(false)} go={go} total={status.total} lists={status.lists} byName={status.byNameToo} onByName={(on) => { buzz(6); void api('/api/scan-names', { on }).then(poke).catch((e: Error) => toast(e.message)); }} onWiped={() => { setMore(false); setScreen('home'); setStockState(false); setLatest(null); poke(); scrollTo(0, 0); }} />}
      {sheet && <ProductSheet key={`${sheet.id}${sheet.scanned}`} id={sheet.id} scanned={sheet.scanned} next={after ? () => open(after, sheet.among) : undefined} onClose={() => setSheet(null)} />}
      {scan && <Scanner onClose={() => setScan(false)} onCode={lookup} onMany={many} />}
    </div>
  );
}
