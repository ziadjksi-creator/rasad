/** Phone-only screens living next to the AI Studio UI: bottom bar, scanner, watch list, price history. */
import { type CSSProperties, useCallback, useEffect, useState } from 'react';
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

/** A phone reading a bottle's barcode, and three prices popping out. */
const StartArt = () => (
  <svg className="lk-art" viewBox="0 0 210 168" aria-hidden="true">
    <circle cx="105" cy="84" r="78" fill="#dfe2f8" />
    <ellipse cx="105" cy="158" rx="66" ry="7" fill="#c9cdf0" />
    <rect x="42" y="62" width="40" height="92" rx="11" fill="#6d3df0" /><rect x="52" y="42" width="20" height="22" rx="5" fill="#1b1c3e" /><rect x="42" y="88" width="40" height="38" fill="#fff" />
    {[47, 52, 56, 62, 66, 71, 75].map((x, i) => <rect key={x} x={x} y="94" width={i % 3 ? 2 : 3.4} height="26" fill="#1b1c3e" />)}
    <g className="phone">
      <rect x="98" y="34" width="62" height="118" rx="13" fill="#1b1c3e" /><rect x="103" y="41" width="52" height="104" rx="8" fill="#fff" />
      {[112, 118, 122, 129, 134, 140, 145].map((x, i) => <rect key={x} x={x} y="60" width={i % 3 ? 2 : 3.6} height="44" fill="#8f93c4" />)}
      <rect className="beam" x="107" y="59" width="44" height="3" rx="1.5" fill="#e0344a" /><rect x="112" y="118" width="34" height="13" rx="6.5" fill="#e0344a" />
    </g>
    <g className="tag"><rect x="150" y="18" width="46" height="24" rx="9" fill="#e0344a" /><circle cx="160" cy="30" r="3.5" fill="#fff" /><rect x="168" y="27" width="20" height="6" rx="3" fill="#fff" /></g>
    <g className="tag t2"><rect x="8" y="30" width="42" height="22" rx="9" fill="#f08a1d" /><circle cx="17" cy="41" r="3.2" fill="#fff" /><rect x="24" y="38" width="18" height="6" rx="3" fill="#fff" /></g>
    <g className="tag t3"><rect x="164" y="96" width="42" height="22" rx="9" fill="#3f7bf2" /><circle cx="173" cy="107" r="3.2" fill="#fff" /><rect x="180" y="104" width="18" height="6" rx="3" fill="#fff" /></g>
  </svg>
);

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
          <StartArt />
          <div className="lk-panel">
            <h2>ابدأ بإضافة أصنافك</h2>
            <TypeCode onCode={onCode} />
            <button type="button" className="lk-go" onClick={openScan}><ScanBarcode size={24} /><b>امسح باركود</b></button>
            <div className="lk-tiles">
              <button type="button" style={{ '--k': '#6d3df0' } as CSSProperties} onClick={() => void pickExcel()}><FileSpreadsheet size={24} /><b>ارفع ملف إكسيل</b></button>
              <button type="button" style={{ '--k': '#3f7bf2' } as CSSProperties} onClick={() => void pasteCodes()}><ClipboardPaste size={24} /><b>الصق باركودات</b></button>
              <button type="button" style={{ '--k': '#f08a1d' } as CSSProperties} onClick={() => setOwnOpen(true)}><BarChart3 size={24} /><b>أسعاري والسوق</b></button>
            </div>
          </div>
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
