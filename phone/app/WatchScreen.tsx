import { useCallback, useEffect, useState } from 'react';
import type { PriceEvent } from '../history';
import { api, sar, storeName, useLayer } from './bridge';
import { Star, Target, TrendingDown, TrendingUp } from './icons';
import type { ProductView } from './ProductSheet';

interface Data { items: (ProductView & { id: string })[]; events: PriceEvent[] }
const ago = (t: string): string => {
  const m = Math.round((Date.now() - Date.parse(t)) / 60000);
  const f = new Intl.RelativeTimeFormat('ar-EG-u-nu-latn', { numeric: 'auto' });
  return m < 1 ? 'الآن' : m < 60 ? f.format(-m, 'minute') : m < 1440 ? f.format(-Math.round(m / 60), 'hour') : f.format(-Math.round(m / 1440), 'day');
};

export function WatchScreen({ onClose, onOpen }: { onClose: () => void; onOpen: (id: string) => void }) {
  useLayer(onClose);
  const [data, setData] = useState<Data | null>(null);
  const [tab, setTab] = useState<'watch' | 'changes'>('watch');
  const [only, setOnly] = useState<'all' | 'down' | 'up'>('all');
  const load = useCallback(() => void api<Data>('/api/phone/watch').then(setData).catch(() => undefined), []);
  useEffect(() => {
    load();
    window.addEventListener('phone:changed', load);
    const t = setInterval(load, 6000);
    return () => { clearInterval(t); window.removeEventListener('phone:changed', load); };
  }, [load]);

  const events = (data?.events || []).filter((e) => only === 'all' || (only === 'down') === e.to < e.from);
  return (
    <div className="ph-screen" role="region" aria-label="المتابعة">
      <div className="ph-bar">المتابعة</div>
      <div className="ph-seg ph-seg-light">
        <button type="button" data-on={tab === 'watch' || undefined} onClick={() => setTab('watch')}>المتابَعة ({data?.items.length ?? 0})</button>
        <button type="button" data-on={tab === 'changes' || undefined} onClick={() => setTab('changes')}>تغيّرات الأسعار ({data?.events.length ?? 0})</button>
      </div>

      {tab === 'watch' && data && (data.items.length === 0 ? (
        <div className="ph-empty"><Star size={34} /><b>لا توجد أصناف متابَعة</b><p>افتح أي صنف واضغط "تابِع"، وحدّد السعر الذي تنتظره.</p></div>
      ) : (
        <ul className="ph-list">{data.items.map((it) => {
          const low = it.record?.lowestPrice ?? null;
          const start = it.watch?.startPrice ?? null;
          const diff = low !== null && start !== null ? low - start : 0;
          const goal = it.watch?.target ?? null;
          const hit = goal !== null && low !== null && low <= goal;
          return (
            <li key={it.id}><button type="button" data-hit={hit || undefined} onClick={() => onOpen(it.id)}>
              <span className="t">{it.product?.name || it.watch?.name}</span>
              <span className="p"><b>{low !== null ? sar(low) : '—'}</b> {low !== null && 'ر.س'}<small>{it.record?.lowestStore ? storeName(it.record.lowestStore) : 'لا يوجد سعر'}</small></span>
              <span className="m">
                {goal !== null && <em data-hit={hit || undefined}><Target size={13} />{hit ? 'وصل للمستهدف' : 'المستهدف'} {sar(goal)}</em>}
                {Math.abs(diff) >= 0.01 && <em data-dir={diff < 0 ? 'down' : 'up'}>{diff < 0 ? <TrendingDown size={13} /> : <TrendingUp size={13} />}{sar(Math.abs(diff))} منذ المتابعة</em>}
              </span>
            </button></li>
          );
        })}</ul>
      ))}

      {tab === 'changes' && data && (
        <>
          <div className="ph-chips">{([['all', 'الكل'], ['down', 'نزل'], ['up', 'زاد']] as const).map(([k, l]) => (
            <button key={k} type="button" data-on={only === k || undefined} onClick={() => setOnly(k)}>{l}</button>
          ))}</div>
          {events.length === 0 ? (
            <div className="ph-empty"><TrendingDown size={34} /><b>لا توجد تغيّرات</b><p>أي سعر يتغيّر بين فحص وآخر يظهر هنا.</p></div>
          ) : (
            <ul className="ph-list">{events.map((e) => {
              const down = e.to < e.from;
              return (
                <li key={e.id + e.store + e.t}><button type="button" onClick={() => onOpen(e.id)}>
                  <span className="t">{e.name}</span>
                  <span className="p"><s>{sar(e.from)}</s> <b data-dir={down ? 'down' : 'up'}>{sar(e.to)}</b><small>{storeName(e.store)}</small></span>
                  <span className="m"><em data-dir={down ? 'down' : 'up'}>{down ? <TrendingDown size={13} /> : <TrendingUp size={13} />}{Math.round(Math.abs(1 - e.to / e.from) * 100)}%</em><em>{ago(e.t)}</em></span>
                </button></li>
              );
            })}</ul>
          )}
        </>
      )}
    </div>
  );
}
