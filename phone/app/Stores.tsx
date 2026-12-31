/** The shops, how fresh each one is, and when prices renew themselves. */
import { useState } from 'react';
import type { Snapshot } from '../engine/api';
import type { Auto } from '../engine/auto';
import type { Kpis } from '../engine/book';
import { toast } from '../toast';
import { BY_HAND, STORE_KEYS, STORES, type StoreKey } from '../types';
import { api, buzz, changed, clock, exportShop, num, sar, useLayer, when } from './bridge';
import { Avatar, UpdateCard } from './Home';
import { Check, Clock, FileSpreadsheet, Loader2, RefreshCw, Zap } from './icons';

interface Test { store: StoreKey; ok: boolean; ms: number; title: string | null; price: number | null; message: string }
const EVERY: [Auto['every'], string][] = [['daily', 'كل يوم'], ['12h', 'كل 12 ساعة'], ['6h', 'كل 6 ساعات'], ['off', 'يدوي فقط']];
export function StoresScreen({ status, kpis, poke, onClose, background }: { status: Snapshot; kpis: Kpis; poke: () => void; onClose: () => void; background: boolean }) {
  useLayer(onClose);
  const [tests, setTests] = useState<Test[] | null>(null);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState<StoreKey | null>(null);
  const { auto } = status;
  const set = (p: Partial<Auto>): void => { buzz(6); void api('/api/auto', p).then(() => { poke(); dispatchEvent(new Event('rasad:auto')); }).catch((e: Error) => toast(e.message)); };
  const count = (k: StoreKey): void => {
    buzz(6);
    const off = status.off.includes(k) ? status.off.filter((x) => x !== k) : [...status.off, k];
    void api('/api/shops', { off }).then(() => { toast(off.includes(k) ? `توقف ${STORES[k].name}: لا يُقرأ ولا يدخل في المقارنة` : `رجع ${STORES[k].name}`); poke(); changed(); }).catch((e: Error) => toast(e.message));
  };
  const all = (): void => { buzz(6); void api('/api/shops', { off: [] }).then(() => { toast('كل المتاجر تعمل'); poke(); changed(); }).catch((e: Error) => toast(e.message)); };
  const update = (mode: 'prices' | 'full'): void => { buzz(); void api('/api/update', { mode }).then(() => { toast(mode === 'full' ? 'بدأت قراءة المتاجر من جديد' : 'بدأ تحديث كل الأسعار'); poke(); }).catch((e: Error) => toast(e.message)); };
  const test = async (): Promise<void> => {
    setTesting(true);
    try { setTests((await api<{ results: Test[] }>('/api/test', {})).results); } catch (e) { toast((e as Error).message); } finally { setTesting(false); }
  };
  const download = async (k: StoreKey): Promise<void> => {
    buzz(6);
    setSaving(k);
    if (!status.shelves[k]?.at || status.shelves[k]?.asks) toast(`بيقرا كتالوج ${STORES[k].name} كله، ممكن ياخد دقايق`);
    try { await exportShop(k); } catch (e) { toast((e as Error).message); } finally { setSaving(null); }
  };
  return (
    <div className="screen" role="region" aria-label="المتاجر والتحديث">
      <div className="top">المتاجر والتحديث</div>
      {status.running ? <UpdateCard status={status} poke={poke} /> : <button type="button" className="main" onClick={() => update('prices')}><RefreshCw size={18} />حدّث كل الأسعار الآن</button>}
      <section className="card">
        <h3>المتاجر</h3>
        <p>المتجر الذي توقفه لا يُقرأ ولا يُبحث فيه ولا يدخل في المقارنة لهذه القائمة، فيصبح الفحص والتحديث أسرع.</p>
        {status.off.length > 0 && <button type="button" className="plain" onClick={() => all()}><Check size={17} />شغّل كل المتاجر</button>}
        <ul className="stores">{STORE_KEYS.map((k) => {
          const s = status.shelves[k];
          const t = tests?.find((x) => x.store === k);
          return (
            <li key={k} data-off={status.off.includes(k) || undefined}><Avatar store={k} /><span><b>{STORES[k].name}</b>
              <small>{status.off.includes(k) ? 'متوقف' : BY_HAND.includes(k) ? 'موقعهم لا يسمح بالقراءة الآلية، تأخذ سعره بيدك من صفحة الصنف' : s?.at ? `${s.asks ? 'يسأل المتجر عن أصنافك فقط' : `${num(s.n)} منتج`}، آخر سعر ${s.priced && Date.now() - Date.parse(s.priced) < 86400_000 ? clock(s.priced) : when(s.priced ?? s.at)}${status.took[k] ? `، أخذ ${num(status.took[k]!)} ث` : ''}` : s?.n ? `قُرئ جزء منه (${num(s.n)} منتج)، ويكمل في التحديث القادم` : 'لم يُقرأ بعد'}</small>
              {t && <small data-dir={t.ok ? 'down' : 'up'}>{t.ok ? <><Check size={12} /> {t.message} خلال {num(t.ms)} مللي ثانية{t.price ? `، ${sar(t.price)} ر.س` : ''}</> : t.message}</small>}</span>
              <em>{num(kpis.hits[k])}<small>من أصنافك</small></em>
              <button type="button" className="tick" role="switch" aria-checked={!status.off.includes(k)} aria-label={`${STORES[k].name} يعمل`} onClick={() => count(k)}><Check size={16} /></button></li>
          );
        })}</ul>
        <button type="button" className="plain" disabled={testing} onClick={() => void test()}>{testing ? <Loader2 size={17} className="spin" /> : <Zap size={17} />}اختبار الاتصال</button>
        <button type="button" className="plain" disabled={status.running} onClick={() => update('full')}><RefreshCw size={17} />اقرأ كل المتاجر من جديد</button>
        <p className="note">بالباركود: دار الأميرات، نايس ون، أوت لت، وايتس، بوتس، بدر العالمية. وبالاسم: النهدي والمتحدة وليمون، لأنها لا تعرض الباركود.</p>
      </section>
      <section className="card">
        <h3><FileSpreadsheet size={17} /> تحميل كل أصناف متجر Excel</h3>
        <p>كل المنتجات اللي المتجر بيبيعها: الباركود والاسم والماركة والسعر والخصم والتوفر ورابط المنتج.</p>
        <div className="chips">{STORE_KEYS.filter((k) => !BY_HAND.includes(k) && status.shelves[k]).map((k) => (
          <button key={k} type="button" disabled={saving !== null} aria-label={`تحميل أصناف ${STORES[k].name} Excel`} onClick={() => void download(k)}>{saving === k ? <Loader2 size={15} className="spin" /> : <FileSpreadsheet size={15} />} {STORES[k].name}</button>))}</div>
      </section>
      <section className="card">
        <h3><Clock size={17} /> التحديث التلقائي</h3>
        <div className="chips">{EVERY.map(([k, l]) => <button key={k} type="button" data-on={auto.every === k || undefined} onClick={() => set({ every: k })}>{l}</button>)}</div>
        {auto.every === 'daily' && <label className="hour"><span>الساعة</span><input type="time" value={auto.at} aria-label="ساعة التحديث اليومي" onChange={(e) => e.target.value && set({ at: e.target.value })} /></label>}
        {auto.every !== 'off' && <button type="button" className="switch" role="switch" aria-checked={auto.wifi} onClick={() => set({ wifi: !auto.wifi })}><span><b>على الواي فاي فقط</b><small>التحديث اليومي حوالي 10 ميجا، وأول قراءة لكل المتاجر حوالي 55 ميجا</small></span><i /></button>}
        <p className="note">{auto.every === 'off' ? 'الأسعار لا تتجدد إلا عندما تطلب.' : <>{status.nextAt && `التحديث القادم ${when(status.nextAt)}. `}{background ? 'يعمل والتطبيق مغلق، والهاتف يختار أقرب وقت مناسب.' : 'يعمل عندما يكون التطبيق مفتوحاً، وإذا فاته الموعد يبدأ فور فتح التطبيق.'}</>}</p>
      </section>
    </div>
  );
}
