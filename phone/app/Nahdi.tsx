/** Smart Nahdi search: its switch, the matches waiting for the user's word, and the chooser. */
import { useCallback, useEffect, useState } from 'react';
import { toast } from '../toast';
import { api, buzz, sar, useLayer } from './bridge';
import { Check, Loader2, RefreshCw, Search, X } from './icons';

interface Status { enabled: boolean; picks: number; items: number; at: number | null; loading: boolean; review: { id: string; kind: 'doubt' | 'near'; name: string }[] }
interface Item { sku: string; ar: string; price: number; original: number | null; img: string | null }
interface Options { name: string; pick: string | null; current: string | null; options: Item[] }

export function NahdiScreen({ onClose, onPick }: { onClose: () => void; onPick: (id: string) => void }) {
  useLayer(onClose);
  const [s, setS] = useState<Status | null>(null);
  const [kind, setKind] = useState<'doubt' | 'near'>('doubt');
  const load = useCallback(() => void api<Status>('/api/phone/nahdi').then(setS).catch(() => undefined), []);
  useEffect(() => {
    load();
    addEventListener('phone:changed', load);
    const t = setInterval(load, 3000);
    return () => { clearInterval(t); removeEventListener('phone:changed', load); };
  }, [load]);

  const toggle = async (): Promise<void> => {
    const enabled = !s?.enabled;
    buzz();
    try {
      setS(await api<Status>('/api/phone/nahdi', { enabled }));
      toast(enabled ? 'تم تشغيل البحث الذكي في النهدي' : 'تم إيقافه، والنهدي يعمل بالطريقة القديمة');
    } catch (e) { toast((e as Error).message); }
  };
  const rescan = async (): Promise<void> => {
    try {
      const { catalog, job } = await api<{ catalog: { id: string }[]; job: { running: boolean } }>('/api/catalog');
      if (!catalog.length) return toast('القائمة فارغة');
      if (job.running) return toast('يوجد فحص يعمل الآن، انتظر حتى ينتهي');
      await api('/api/scrape/all', { mode: 'all', stores: ['nahdi'] });
      toast(`بدأ فحص النهدي لعدد ${catalog.length} صنف`);
    } catch (e) { toast((e as Error).message); }
  };
  const list = (s?.review || []).filter((r) => r.kind === kind);
  const count = (k: string): number => (s?.review || []).filter((r) => r.kind === k).length;
  return (
    <div className="ph-screen" role="region" aria-label="البحث في النهدي">
      <div className="ph-bar">البحث في النهدي</div>
      {s && (
        <>
          <button type="button" className="ph-switch" role="switch" aria-checked={s.enabled} onClick={() => void toggle()}>
            <span><b>البحث الذكي</b><small>يطابق بالاسم الرسمي للباركود، ويسألك عند الشك</small></span><i />
          </button>
          <p className="ph-note">
            {!s.enabled ? 'متوقف: البحث باسم الصنف فقط، كما كان. اختياراتك محفوظة.'
              : s.items ? `جاهز: ${s.items} منتج شعر من النهدي على الموبايل${s.picks ? `، و${s.picks} اختيار محفوظ لك` : ''}.`
              : s.loading ? 'جارٍ تحميل قائمة النهدي...' : 'تُحمَّل قائمة النهدي مع أول فحص.'}
          </p>
          <button type="button" className="ph-wide" onClick={() => void rescan()}><RefreshCw size={18} />أعد فحص النهدي لكل الأصناف</button>
          {s.enabled && (
            <>
              <div className="ph-seg ph-seg-light">
                <button type="button" data-on={kind === 'doubt' || undefined} onClick={() => setKind('doubt')}>تحتاج تأكيد ({count('doubt')})</button>
                <button type="button" data-on={kind === 'near' || undefined} onClick={() => setKind('near')}>لها شبيه ({count('near')})</button>
              </div>
              {list.length === 0 ? (
                <div className="ph-empty"><Check size={34} /><b>لا يوجد شيء هنا</b><p>{kind === 'doubt' ? 'الأصناف التي نشك في مطابقتها تظهر هنا بعد الفحص.' : 'الأصناف التي لم نجدها ولها منتج قريب تظهر هنا.'}</p></div>
              ) : (
                <ul className="ph-list">{list.slice(0, 200).map((r) => (
                  <li key={r.id}><button type="button" onClick={() => onPick(r.id)}><span className="t">{r.name}</span><span className="p"><em>اختر</em></span></button></li>
                ))}</ul>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}

export function NahdiPicker({ id, onClose }: { id: string; onClose: () => void }) {
  useLayer(onClose);
  const [data, setData] = useState<Options | null>(null);
  const [q, setQ] = useState('');
  const [state, setState] = useState<'loading' | 'ready' | 'saving' | string>('loading');
  useEffect(() => {
    let on = true;
    const t = setTimeout(() => {
      api<Options>(`/api/phone/nahdi/options?id=${encodeURIComponent(id)}&q=${encodeURIComponent(q)}`)
        .then((d) => { if (on) { setData(d); setState('ready'); } })
        .catch((e: Error) => on && setState(e.message));
    }, q ? 250 : 0);
    return () => { on = false; clearTimeout(t); };
  }, [id, q]);

  const choose = async (sku: string | null): Promise<void> => {
    setState('saving');
    buzz();
    try {
      await api('/api/phone/nahdi/pick', { id, sku });
      await api('/api/scrape/one', { productId: id, stores: ['nahdi'] });
      window.dispatchEvent(new Event('phone:changed'));
      toast(sku === 'none' ? 'تم الحفظ: غير موجود في النهدي' : sku ? 'تم حفظ اختيارك' : 'رجع البحث التلقائي لهذا الصنف');
      onClose();
    } catch (e) {
      toast((e as Error).message);
      setState('ready');
    }
  };
  const busy = state === 'saving';
  return (
    <div className="ph-sheet-wrap ph-over">
      <button type="button" className="ph-dim" aria-label="إخفاء الاختيارات" onClick={onClose} />
      <section className="ph-sheet" role="dialog" aria-label="اختيار منتج النهدي">
        <header>
          <h2>{data?.name || 'منتج النهدي'}<small dir="ltr">{id}</small></h2>
          <button type="button" aria-label="إخفاء" onClick={onClose}><X size={20} /></button>
        </header>
        <div className="ph-sheet-body">
          <label className="ph-search"><Search size={18} /><input type="search" value={q} placeholder="ابحث باسم آخر" aria-label="ابحث في منتجات النهدي" onChange={(e) => setQ(e.target.value)} /></label>
          {state === 'loading' ? <div className="ph-empty"><Loader2 size={28} className="ph-spin" /></div>
            : state !== 'ready' && !busy ? <div className="ph-empty"><p>{state}</p></div>
            : data?.options.length === 0 ? <div className="ph-empty"><p>لا يوجد منتج قريب. جرّب البحث باسم آخر.</p></div>
            : <ul className="ph-options">{data?.options.map((o) => (
              <li key={o.sku}><button type="button" disabled={busy} data-on={(data.pick ? data.pick === o.sku : data.current === o.ar) || undefined} onClick={() => void choose(o.sku)}>
                {o.img ? <img src={o.img} alt="" loading="lazy" referrerPolicy="no-referrer" onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }} /> : <i />}
                <span>{o.ar}</span><b>{sar(o.price)}</b>
              </button></li>
            ))}</ul>}
        </div>
        <footer className="ph-two">
          <button type="button" disabled={busy} data-on={data?.pick === 'none' || undefined} onClick={() => void choose('none')}>ولا واحد منها</button>
          <button type="button" disabled={busy || !data?.pick} onClick={() => void choose(null)}>البحث التلقائي</button>
        </footer>
      </section>
    </div>
  );
}
