import type { HistoryPoint } from '../history';
import { sar, STORES, storeName } from './bridge';

const day = (t: string): string => new Date(t).toLocaleDateString('ar-EG-u-nu-latn', { day: 'numeric', month: 'short' });

/** One line per store. Steps, not slopes: a price holds until it changes. */
export function PriceHistory({ points, target }: { points: HistoryPoint[]; target: number | null }) {
  const all = points.flatMap((p) => Object.values(p.p));
  if (points.length < 2) {
    return <p className="ph-note">أول سعر مسجَّل {points[0] ? `يوم ${day(points[0].t)}` : 'لم يُسجَّل بعد'}. الرسم يظهر عند أول تغيّر في السعر.</p>;
  }
  const W = 340;
  const H = 150;
  const vals = target ? [...all, target] : all;
  const pad = Math.max(0.5, (Math.max(...vals) - Math.min(...vals)) * 0.12);
  const min = Math.min(...vals) - pad;
  const max = Math.max(...vals) + pad;
  const t0 = Date.parse(points[0].t);
  const t1 = Math.max(Date.now(), Date.parse(points[points.length - 1].t));
  const x = (t: number) => 8 + ((t - t0) / Math.max(1, t1 - t0)) * (W - 56);
  const y = (v: number) => 10 + (1 - (v - min) / (max - min)) * (H - 32);
  const stores = Object.keys(STORES).filter((k) => points.some((p) => p.p[k as keyof typeof p.p]));
  return (
    <figure className="ph-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="سجل الأسعار" direction="ltr">
        {[max - pad, min + pad].map((v) => (
          <g key={v}><line x1={8} x2={W - 48} y1={y(v)} y2={y(v)} className="grid" /><text x={W - 42} y={y(v) + 4}>{sar(v)}</text></g>
        ))}
        {target && <line x1={8} x2={W - 48} y1={y(target)} y2={y(target)} className="target" />}
        {stores.map((k) => {
          let d = '';
          let last: number | undefined;
          for (const p of points) {
            const v = p.p[k as keyof typeof p.p];
            if (v === undefined) continue;
            d += last === undefined ? `M${x(Date.parse(p.t))} ${y(v)}` : `H${x(Date.parse(p.t))}V${y(v)}`;
            last = v;
          }
          return <path key={k} d={`${d}H${x(t1)}`} stroke={STORES[k].color} />;
        })}
        <text x={8} y={H - 4}>{day(points[0].t)}</text>
        <text x={W - 48} y={H - 4} textAnchor="end">الآن</text>
      </svg>
      <figcaption>{stores.map((k) => <span key={k}><i style={{ background: STORES[k].color }} />{storeName(k)}</span>)}{target && <span><i className="dash" />المستهدف</span>}</figcaption>
    </figure>
  );
}
