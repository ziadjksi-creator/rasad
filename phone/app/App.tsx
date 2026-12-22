/** Phone-only screens living next to the AI Studio UI: bottom bar, scanner, watch list, price history. */
import { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { activeTab, api, buzz, closeDrawer, lookup, drawerOpen, drawerProductId, navButtons, pasteCodes, pickExcel } from './bridge';
import { BarChart3, BellRing, Boxes, ChevronUp, ClipboardPaste, FileSpreadsheet, Home, LineChart, Menu, ScanBarcode, Star } from './icons';
import { OwnScreen } from './OwnScreen';
import { ProductSheet } from './ProductSheet';
import { Scanner, warmDecoder } from './Scanner';
import { toast } from '../toast';
import { WatchScreen } from './WatchScreen';

const SEEN = 'rasad.seenEvent';
const seen = (): string => { try { return localStorage.getItem(SEEN) || ''; } catch { return ''; } };
interface Summary { watch: string[]; latestEvent: string | null }

/** Typing one barcode by hand, from the start screen. */
function TypeCode({ onCode }: { onCode: (code: string) => void }) {
  const [code, setCode] = useState('');
  const clean = code.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).trim();
  return (
    <form className="ph-type" onSubmit={(e) => {
      e.preventDefault();
      if (!/^[\w-]{4,64}$/.test(clean)) return toast('اكتب باركوداً صحيحاً');
      (document.activeElement as HTMLElement | null)?.blur();
      onCode(clean);
    }}>
      <input value={code} inputMode="numeric" enterKeyHint="search" autoComplete="off" placeholder="اكتب الباركود" aria-label="اكتب الباركود" onChange={(e) => setCode(e.target.value)} />
      <button type="submit">بحث</button>
    </form>
  );
}

function PhoneApp() {
  const [ui, setUi] = useState({ tab: 0, tabs: 0, drawer: null as string | null, empty: false, manual: false, scrolled: false });
  const [scan, setScan] = useState(false);
  const [watchOpen, setWatchOpen] = useState(false);
  const [ownOpen, setOwnOpen] = useState(false);
  const [sheet, setSheet] = useState<string | null>(null);
  const [scanned, setScanned] = useState<string | null>(null);
  const [sum, setSum] = useState<Summary>({ watch: [], latestEvent: null });
  const [fresh, setFresh] = useState(false);

  // Follow the AI Studio UI
  useEffect(() => {
    let queued = false;
    const read = (): void => {
      queued = false;
      const next = {
        tab: activeTab(), tabs: navButtons().length, drawer: drawerOpen() ? drawerProductId() : null,
        empty: document.documentElement.hasAttribute('data-empty'), manual: document.documentElement.hasAttribute('data-manual'), scrolled: scrollY > 900,
      };
      setUi((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next));
    };
    const queue = (): void => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(read);
    };
    const mo = new MutationObserver(queue);
    mo.observe(document.getElementById('root')!, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-empty', 'data-manual'] });
    addEventListener('scroll', queue, { passive: true });
    queue();
    return () => { mo.disconnect(); removeEventListener('scroll', queue); };
  }, []);

  const refresh = useCallback(() => void api<Summary>('/api/phone/summary').then((s) => {
    setSum(s);
    setFresh(Boolean(s.latestEvent && s.latestEvent > seen()));
  }).catch(() => undefined), []);
  useEffect(() => {
    refresh();
    addEventListener('phone:changed', refresh);
    const t = setInterval(() => document.visibilityState === 'visible' && refresh(), 5000);
    return () => { clearInterval(t); removeEventListener('phone:changed', refresh); };
  }, [refresh]);

  useEffect(() => {
    const open = (): void => { setWatchOpen(false); setOwnOpen(true); };
    addEventListener('phone:own', open);
    return () => removeEventListener('phone:own', open);
  }, []);

  // Decoder and store indexes load quietly after start, so the first scan is as fast as the tenth
  useEffect(() => {
    const t = setTimeout(() => {
      warmDecoder();
      void api('/api/phone/warm').catch(() => undefined);
    }, 1500);
    return () => clearTimeout(t);
  }, []);
  // A scan shows its own sheet; the page's details window would only repeat it
  useEffect(() => {
    if (!scanned) return;
    if (ui.drawer === scanned) {
      closeDrawer();
      setScanned(null);
      return;
    }
    const t = setTimeout(() => setScanned(null), 45_000); // the lookup never opened one
    return () => clearTimeout(t);
  }, [scanned, ui.drawer]);

  const openScan = (): void => {
    void api('/api/phone/warm').catch(() => undefined);
    setScan(true);
  };
  const onCode = (code: string): void => {
    setScan(false);
    setWatchOpen(false);
    setScanned(code);
    setSheet(code);
    void lookup(code);
  };
  const go = (i: number): void => {
    buzz(8);
    setWatchOpen(false);
    setOwnOpen(false);
    if (drawerOpen()) closeDrawer();
    if (activeTab() === i) scrollTo({ top: 0, behavior: 'smooth' });
    else {
      navButtons()[i]?.click();
      scrollTo(0, 0);
    }
  };
  const openWatch = (): void => {
    buzz(8);
    if (sum.latestEvent) { try { localStorage.setItem(SEEN, sum.latestEvent); } catch { /* private mode */ } }
    setFresh(false);
    setOwnOpen(false);
    setWatchOpen(true);
  };
  const menu = (): void => {
    buzz(8);
    setWatchOpen(false);
    setOwnOpen(false);
    document.querySelector<HTMLElement>('header button[aria-label="فتح القائمة"]')?.click();
  };

  return (
    <>
      {watchOpen && <WatchScreen onClose={() => setWatchOpen(false)} onOpen={setSheet} />}
      {ownOpen && <OwnScreen onClose={() => setOwnOpen(false)} onOpen={setSheet} />}
      {ui.empty && !ui.manual && ui.tab === 0 && !watchOpen && !ownOpen && !ui.drawer && (
        <div className="ph-start">
          <h2>ابدأ بإضافة أصنافك</h2>
          <TypeCode onCode={onCode} />
          <button type="button" onClick={openScan}><ScanBarcode size={24} /><b>امسح باركود</b><span>بالكاميرا، صنف أو عدة أصناف</span></button>
          <button type="button" onClick={() => void pickExcel()}><FileSpreadsheet size={24} /><b>ارفع ملف إكسيل</b><span>الفحص يبدأ تلقائياً</span></button>
          <button type="button" onClick={() => void pasteCodes()}><ClipboardPaste size={24} /><b>الصق باركودات</b><span>باركود في كل سطر</span></button>
          <button type="button" onClick={() => setOwnOpen(true)}><BarChart3 size={24} /><b>أسعاري والسوق</b><span>ارفع ملف سعر البيع والتكلفة</span></button>
        </div>
      )}
      {ui.scrolled && !watchOpen && !ui.drawer && (
        <button type="button" className="ph-top" aria-label="إلى الأعلى" onClick={() => scrollTo({ top: 0, behavior: 'smooth' })}><ChevronUp size={22} /></button>
      )}
      {ui.drawer ? (
        <div className="ph-drawer-bar">
          <button type="button" data-on={sum.watch.includes(ui.drawer) || undefined} onClick={() => setSheet(ui.drawer)}>
            {sum.watch.includes(ui.drawer) ? <BellRing size={19} /> : <LineChart size={19} />}
            {sum.watch.includes(ui.drawer) ? 'متابَع: السجل والسعر المستهدف' : 'المتابعة وسجل السعر'}
          </button>
        </div>
      ) : ui.tabs > 0 && (
        <nav className="ph-nav" aria-label="التنقل الرئيسي">
          <button type="button" data-on={(ui.tab === 0 && !watchOpen) || undefined} onClick={() => go(0)}><Home size={22} />الأسعار</button>
          <button type="button" data-on={(ui.tab === 1 && !watchOpen) || undefined} onClick={() => go(1)}><BarChart3 size={22} />التحليلات</button>
          <button type="button" className="ph-fab" aria-label="مسح باركود" onClick={() => { buzz(); openScan(); }}><ScanBarcode size={28} /></button>
          <button type="button" data-on={watchOpen || undefined} data-dot={(fresh && !watchOpen) || undefined} onClick={openWatch}><Star size={22} />المتابعة</button>
          <button type="button" data-on={(ui.tab > 1 && !watchOpen) || undefined} onClick={menu}>{ui.tab > 1 ? <Boxes size={22} /> : <Menu size={22} />}المزيد</button>
        </nav>
      )}
      {sheet && <ProductSheet key={sheet} id={sheet} scanned={sheet === scanned} onClose={() => setSheet(null)} />}
      {scan && <Scanner onClose={() => setScan(false)} onCode={onCode} />}
    </>
  );
}

export function mountPhoneApp(): void {
  const host = document.createElement('div');
  host.id = 'phone-app';
  document.body.append(host);
  createRoot(host).render(<PhoneApp />);
}
