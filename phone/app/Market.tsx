/** The market at a glance: which shop is cheapest, by how much, brand by brand, and the widest gaps. */
import { useCallback, useEffect, useState } from 'react';
import type { Market } from '../engine/market';
import { toast } from '../toast';
import { STORES } from '../types';
import { api, num, pct, sar, useChanged, useLayer } from './bridge';
import { Avatar } from './Home';
import { BarChart3, Loader2 } from './icons';

export function MarketScreen({ onClose, onOpen }: { onClose: () => void; onOpen: (id: string) => void }) {
  useLayer(onClose);
  const [m, setM] = useState<Market | null>(null);
  const load = useCallback(() => void api<Market>('/api/market').then(setM).catch((e: Error) => toast(e.message)), []);
  useEffect(load, [load]);
  useChanged(load);
  const top = Math.max(1, ...(m?.stores ?? []).map((s) => s.wins));
  const near = [...(m?.stores ?? [])].filter((s) => s.above !== null).sort((a, b) => a.above! - b.above!);
  const worst = Math.max(0.01, ...near.map((s) => s.above!));
  return (
    <div className="screen" role="region" aria-label="تحليل السوق">
      <div className="top">تحليل السوق</div>
      {!m ? <div className="empty"><Loader2 size={34} className="spin" /></div> : m.found === 0 ? <div className="empty"><BarChart3 size={34} /><b>لا توجد أسعار بعد</b><p>بعد أول تحديث تظهر هنا مقارنة المتاجر.</p></div> : <>
        <div className="facts"><div><b>{num(m.found)}</b>صنف له سعر</div><div><b>{num(m.compared)}</b>في متجرين أو أكثر</div><div><b>{sar(m.avgSpread)}</b>متوسط الفرق ر.س</div></div>
        <section className="card"><h3>من الأرخص؟</h3><p>عدد الأصناف التي سعرها أقل عنده</p>
          <ul className="bars">{m.stores.filter((s) => s.found).map((s) => <li key={s.store}><Avatar store={s.store} small /><span>{STORES[s.store].name}</span><i><u style={{ width: `${(s.wins / top) * 100}%`, background: STORES[s.store].color }} /></i><b>{num(s.wins)}</b></li>)}</ul></section>
        {near.length > 1 && <section className="card"><h3>كم يزيد كل متجر عن أقل سعر؟</h3><p>في الأصناف الموجودة عند غيره أيضاً</p>
          <ul className="bars">{near.map((s) => <li key={s.store}><Avatar store={s.store} small /><span>{STORES[s.store].name}</span><i><u style={{ width: `${(s.above! / worst) * 100}%`, background: STORES[s.store].color }} /></i><b>{pct(s.above!)}</b></li>)}</ul></section>}
        <section className="card"><h3>أصنافك في كل متجر</h3>
          <table><thead><tr><th>المتجر</th><th>موجود</th><th>عليه خصم</th><th>نفد</th></tr></thead><tbody>{m.stores.map((s) => <tr key={s.store}><td>{STORES[s.store].name}</td><td>{num(s.found)}</td><td>{num(s.discounted)}</td><td>{num(s.out)}</td></tr>)}</tbody></table></section>
        {m.brands.length > 0 && <section className="card"><h3>الماركات</h3><p>المتجر الأرخص في أغلب أصناف الماركة</p>
          <table><thead><tr><th>الماركة</th><th>أصناف</th><th>الأرخص غالباً</th></tr></thead><tbody>{m.brands.map((b) => <tr key={b.name}><td>{b.name}</td><td>{num(b.items)}</td><td>{STORES[b.best].name} <small>{Math.round(b.share * 100)}%</small></td></tr>)}</tbody></table></section>}
        {m.gaps.length > 0 && <><h3 className="h">أكبر فروق الأسعار</h3><ul className="list">{m.gaps.map(({ product: p, record: r }) => <li key={p.id}><button type="button" onClick={() => onOpen(p.id)}><span className="t">{p.name}</span><span className="p"><b>{sar(r.spread!)}</b><small>فرق ر.س</small></span><span className="m"><em data-dir="down">{STORES[r.lowestStore!].name} {sar(r.lowestPrice!)}</em><em>الأعلى {sar(r.highestPrice!)}</em></span></button></li>)}</ul></>}
      </>}
    </div>
  );
}
