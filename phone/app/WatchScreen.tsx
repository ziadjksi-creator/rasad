import { useCallback, useEffect, useState } from 'react';
import { toast } from '../toast';
import { STORES, type PriceEvent } from '../types';
import { ago, api, num, sar, useChanged, useLayer } from './bridge';
import { Star, Target, TrendingDown, TrendingUp } from './icons';
import type { ProductView } from './ProductSheet';

interface Changes { total: number; down: number; up: number; rows: PriceEvent[] }
export function WatchScreen({ onClose, onOpen }: { onClose: () => void; onOpen: (id: string) => void }) {
  useLayer(onClose);
  const [items, setItems] = useState<(ProductView & { id: string })[] | null>(null);
  const [ch, setCh] = useState<Changes | null>(null);
  const [tab, setTab] = useState<'changes' | 'watch'>('changes');
  const [dir, setDir] = useState<'all' | 'down' | 'up'>('all');
  const [size, setSize] = useState(60);
  const load = useCallback(() => {
    void api<{ items: (ProductView & { id: string })[] }>('/api/watch').then((d) => setItems(d.items)).catch((e: Error) => toast(e.message));
    void api<Changes>(`/api/changes?dir=${dir}&size=${size}`).then(setCh).catch(() => undefined);
  }, [dir, size]);
  useEffect(load, [load]);
  useChanged(load);
  return (
    <div className="screen" role="region" aria-label="المتابعة">
      <div className="top">المتابعة</div>
      <div className="seg"><button type="button" data-on={tab === 'changes' || undefined} onClick={() => setTab('changes')}>تغيّرات الأسعار ({num(ch?.total ?? 0)})</button><button type="button" data-on={tab === 'watch' || undefined} onClick={() => setTab('watch')}>أتابعها ({num(items?.length ?? 0)})</button></div>
      {tab === 'watch' && items && (items.length === 0 ? <div className="empty"><Star size={34} /><b>لا توجد أصناف متابَعة</b><p>افتح أي صنف واضغط "تابِع"، وحدّد السعر الذي تنتظره.</p></div> : <ul className="list">{items.map((it) => {
        const low = it.record?.lowestPrice ?? null;
        const start = it.watch?.startPrice ?? null;
        const diff = low !== null && start !== null ? low - start : 0;
        const goal = it.watch?.target ?? null;
        const hit = goal !== null && low !== null && low <= goal;
        return (
          <li key={it.id}><button type="button" data-hit={hit || undefined} onClick={() => onOpen(it.id)}>
            <span className="t">{it.product?.name || it.watch?.name}</span>
            <span className="p"><b>{low !== null ? sar(low) : '—'}</b><small>{it.record?.lowestStore ? STORES[it.record.lowestStore].name : 'لا يوجد سعر'}</small></span>
            <span className="m">{goal !== null && <em data-hit={hit || undefined}><Target size={13} />{hit ? 'وصل للمستهدف' : 'المستهدف'} {sar(goal)}</em>}
              {Math.abs(diff) >= 0.01 && <em data-dir={diff < 0 ? 'down' : 'up'}>{diff < 0 ? <TrendingDown size={13} /> : <TrendingUp size={13} />}{sar(Math.abs(diff))} منذ المتابعة</em>}</span>
          </button></li>
        );
      })}</ul>)}
      {tab === 'changes' && ch && <>
        <div className="chips">{([['all', 'الكل'], ['down', 'نزل'], ['up', 'زاد']] as const).map(([k, l]) => <button key={k} type="button" data-on={dir === k || undefined} onClick={() => { setDir(k); setSize(60); }}>{l}</button>)}</div>
        {ch.rows.length === 0 ? <div className="empty"><TrendingDown size={34} /><b>لا توجد تغيّرات</b><p>أي سعر يتغيّر بين تحديث وآخر يظهر هنا.</p></div> : <ul className="list">{ch.rows.map((e) => {
          const down = e.to < e.from;
          return (
            <li key={e.id + e.store + e.t}><button type="button" onClick={() => onOpen(e.id)}>
              <span className="t">{e.name}</span>
              <span className="p"><s>{sar(e.from)}</s> <b data-dir={down ? 'down' : 'up'}>{sar(e.to)}</b><small>{STORES[e.store].name}</small></span>
              <span className="m"><em data-dir={down ? 'down' : 'up'}>{down ? <TrendingDown size={13} /> : <TrendingUp size={13} />}{Math.round(Math.abs(1 - e.to / e.from) * 100)}%</em><em>{ago(e.t)}</em></span>
            </button></li>
          );
        })}</ul>}
        {ch.rows.length < ch.total && size < 200 && <button type="button" className="more" onClick={() => setSize(200)}>عرض المزيد</button>}
      </>}
    </div>
  );
}
