import { useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3, ExternalLink } from 'lucide-react';
import {
  type ProductItem,
  type ProductPriceRecord,
  type StoreKey,
  STORE_KEYS,
  STORE_META,
} from '../types';
import { formatSar } from '../utils/exportCsv';

interface AnalyticsViewProps {
  catalog: ProductItem[];
  prices: Record<string, ProductPriceRecord>;
  onSelectProduct: (product: ProductItem) => void;
  onGoToTable: () => void;
}

export function AnalyticsView({
  catalog,
  prices,
  onSelectProduct,
  onGoToTable,
}: AnalyticsViewProps) {
  const analytics = useMemo(() => {
    const productById = new Map(catalog.map((p) => [p.id, p]));
    const scrapedList = Object.values(prices).filter((r) => productById.has(r.productId));

    const storeStats = STORE_KEYS.map((key) => {
      const foundPrices: number[] = [];
      let wins = 0;
      let discounted = 0;
      let inStock = 0;

      for (const rec of scrapedList) {
        const s = rec.stores[key];
        if (s?.found && s.price !== null) {
          foundPrices.push(s.price);
          if (s.discountPct && s.discountPct > 0) discounted += 1;
          if (s.inStock !== false) inStock += 1;
        }
        if (rec.lowestStore === key) wins += 1;
      }

      const avgPrice =
        foundPrices.length > 0
          ? Math.round((foundPrices.reduce((a, b) => a + b, 0) / foundPrices.length) * 100) / 100
          : 0;

      return {
        key,
        name: STORE_META[key].nameAr,
        color: STORE_META[key].accentHex,
        foundCount: foundPrices.length,
        avgPrice,
        wins,
        discounted,
        inStock,
      };
    });

    // Brand breakdown (only brands with scraped data)
    const brandMap = new Map<
      string,
      { brand: string; count: number; sums: Record<StoreKey, number>; counts: Record<StoreKey, number> }
    >();
    for (const rec of scrapedList) {
      const p = productById.get(rec.productId);
      if (!p) continue;
      if (!brandMap.has(p.brand)) {
        brandMap.set(p.brand, {
          brand: p.brand,
          count: 0,
          sums: { daralamirat: 0, niceone: 0, nahdi: 0, careoutlet: 0, dawaa: 0, whites: 0, united: 0 },
          counts: { daralamirat: 0, niceone: 0, nahdi: 0, careoutlet: 0, dawaa: 0, whites: 0, united: 0 },
        });
      }
      const entry = brandMap.get(p.brand)!;
      entry.count += 1;
      for (const k of STORE_KEYS) {
        const s = rec.stores[k];
        if (s?.found && s.price !== null) {
          entry.sums[k] += s.price;
          entry.counts[k] += 1;
        }
      }
    }

    const brands = Array.from(brandMap.values())
      .map((b) => ({
        brand: b.brand,
        count: b.count,
        avgDar: b.counts.daralamirat ? b.sums.daralamirat / b.counts.daralamirat : null,
        avgNice: b.counts.niceone ? b.sums.niceone / b.counts.niceone : null,
        avgNahdi: b.counts.nahdi ? b.sums.nahdi / b.counts.nahdi : null,
        avgCare: b.counts.careoutlet ? b.sums.careoutlet / b.counts.careoutlet : null,
        avgDawaa: b.counts.dawaa ? b.sums.dawaa / b.counts.dawaa : null,
        avgWhites: b.counts.whites ? b.sums.whites / b.counts.whites : null,
        avgUnited: b.counts.united ? b.sums.united / b.counts.united : null,
      }))
      .sort((a, b) => b.count - a.count);

    // Biggest price gaps
    const topGaps = scrapedList
      .filter((r) => r.spread !== null && r.spread > 0 && r.availableCount >= 2)
      .sort((a, b) => (b.spread ?? 0) - (a.spread ?? 0))
      .slice(0, 12)
      .map((r) => ({
        record: r,
        product: productById.get(r.productId)!,
      }));

    const overallAvgSpread =
      topGaps.length > 0
        ? scrapedList
            .filter((r) => r.spread !== null && r.availableCount >= 2)
            .reduce((acc, r) => acc + (r.spread ?? 0), 0) /
          Math.max(1, scrapedList.filter((r) => r.spread !== null && r.availableCount >= 2).length)
        : 0;

    return {
      totalScraped: scrapedList.length,
      storeStats,
      brands,
      topGaps,
      overallAvgSpread,
    };
  }, [catalog, prices]);

  if (analytics.totalScraped === 0) {
    return (
      <div className="bg-white border border-[#E2E8F0] rounded-xl py-16 px-6 text-center">
        <div className="w-12 h-12 rounded-xl bg-[#F1F5F9] text-[#52606D] flex items-center justify-center mx-auto mb-4">
          <BarChart3 className="w-6 h-6" />
        </div>
        <h2 className="text-lg font-semibold text-[#0F172A]">لا توجد بيانات محللة بعد</h2>
        <p className="text-sm text-[#52606D] max-w-md mx-auto mt-1.5">
          افحص الأسعار من جدول المقارنة لعرض الرسوم البيانية، ومتوسط الأسعار، وأكبر الفروق السعرية بين المتاجر الأربعة.
        </p>
        <button
          type="button"
          onClick={onGoToTable}
          className="mt-6 px-5 py-2.5 rounded-lg bg-[#0F6A5F] text-white text-sm font-medium hover:bg-[#0B554C] transition-colors cursor-pointer"
        >
          الذهاب لجدول مقارنة الأسعار
        </button>
      </div>
    );
  }

  const cheapestAvg = [...analytics.storeStats]
    .filter((s) => s.foundCount > 0)
    .sort((a, b) => a.avgPrice - b.avgPrice)[0];

  const topWinner = [...analytics.storeStats].sort((a, b) => b.wins - a.wins)[0];

  return (
    <div className="space-y-6">
      {/* Compact KPI summary row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#E2E8F0] rounded-xl p-5">
          <div className="text-xs text-[#52606D]">المنتجات المفحوصة</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-[#0F172A] mt-1">
            {analytics.totalScraped}
            <span className="text-sm font-normal text-[#94A3B8] mr-1">/ {catalog.length}</span>
          </div>
          <div className="text-xs text-[#52606D] mt-1">بيانات حية مسحوبة من المتاجر</div>
        </div>

        <div className="bg-white border border-[#E2E8F0] rounded-xl p-5">
          <div className="text-xs text-[#52606D]">الأكثر فوزاً بأقل سعر</div>
          <div className="text-xl font-bold text-[#0F6A5F] mt-1">{topWinner?.name || '—'}</div>
          <div className="text-xs text-[#52606D] mt-1 tabular-nums">
            أرخص متجر في {topWinner?.wins ?? 0} منتج
          </div>
        </div>

        <div className="bg-white border border-[#E2E8F0] rounded-xl p-5">
          <div className="text-xs text-[#52606D]">أقل متوسط سعر</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-[#0F172A] mt-1">
            {cheapestAvg ? `${formatSar(cheapestAvg.avgPrice)} ر.س` : '—'}
          </div>
          <div className="text-xs text-[#52606D] mt-1">{cheapestAvg?.name || '—'}</div>
        </div>

        <div className="bg-white border border-[#E2E8F0] rounded-xl p-5">
          <div className="text-xs text-[#52606D]">متوسط فرق السعر</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-[#B45309] mt-1">
            {formatSar(analytics.overallAvgSpread)} ر.س
          </div>
          <div className="text-xs text-[#52606D] mt-1">بين الأعلى والأقل لكل منتج</div>
        </div>
      </div>

      {/* Charts row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-[#E2E8F0] rounded-xl p-6">
          <div className="mb-4">
            <h3 className="text-base font-semibold text-[#0F172A]">عدد مرات تحقيق أقل سعر لكل متجر</h3>
            <p className="text-xs text-[#52606D] mt-0.5">بناءً على {analytics.totalScraped} منتج مفحوص</p>
          </div>
          <div className="h-64" dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analytics.storeStats} margin={{ top: 10, right: 16, left: 0, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#334155' }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#52606D' }} axisLine={false} tickLine={false} />
                <Tooltip
                  formatter={(v) => [`${Number(v ?? 0)} منتج`, 'الأرخص في']}
                  contentStyle={{ borderRadius: 8, border: '1px solid #E2E8F0', fontSize: 12 }}
                />
                <Bar dataKey="wins" radius={[6, 6, 0, 0]} maxBarSize={56}>
                  {analytics.storeStats.map((entry) => (
                    <Cell key={entry.key} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white border border-[#E2E8F0] rounded-xl p-6">
          <div className="mb-4">
            <h3 className="text-base font-semibold text-[#0F172A]">مقارنة متوسط السعر (ر.س)</h3>
            <p className="text-xs text-[#52606D] mt-0.5">متوسط المنتجات المتوفرة فعلياً في كل متجر</p>
          </div>
          <div className="h-64" dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analytics.storeStats} margin={{ top: 10, right: 16, left: 0, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#334155' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 12, fill: '#52606D' }} axisLine={false} tickLine={false} />
                <Tooltip
                  formatter={(v) => [`${formatSar(Number(v ?? 0))} ر.س`, 'متوسط السعر']}
                  contentStyle={{ borderRadius: 8, border: '1px solid #E2E8F0', fontSize: 12 }}
                />
                <Bar dataKey="avgPrice" radius={[6, 6, 0, 0]} maxBarSize={56}>
                  {analytics.storeStats.map((entry) => (
                    <Cell key={entry.key} fill={entry.color} fillOpacity={0.85} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Brand average table */}
      {analytics.brands.length > 0 && (
        <section className="bg-white border border-[#E2E8F0] rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-[#E2E8F0]">
            <h3 className="text-base font-semibold text-[#0F172A]">متوسط الأسعار حسب العلامة التجارية</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-right">
              <thead className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-xs font-medium text-[#52606D]">
                <tr>
                  <th className="py-3 px-6">العلامة التجارية</th>
                  <th className="py-3 px-4">عدد المفحوص</th>
                  <th className="py-3 px-4">دار الأميرات</th>
                  <th className="py-3 px-4">نايس ون</th>
                  <th className="py-3 px-4">النهدي</th>
                  <th className="py-3 px-4">أوت لت العناية</th>
                  <th className="py-3 px-4">الدواء</th>
                  <th className="py-3 px-4">وايتس</th>
                  <th className="py-3 px-6">المتحدة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {analytics.brands.map((b) => (
                  <tr key={b.brand} className="hover:bg-[#F8FAFC]">
                    <td className="py-3.5 px-6 font-medium text-[#0F172A]">{b.brand}</td>
                    <td className="py-3.5 px-4 font-mono tabular-nums text-[#52606D]">{b.count}</td>
                    <td className="py-3.5 px-4 font-mono tabular-nums">{formatSar(b.avgDar)}</td>
                    <td className="py-3.5 px-4 font-mono tabular-nums">{formatSar(b.avgNice)}</td>
                    <td className="py-3.5 px-4 font-mono tabular-nums">{formatSar(b.avgNahdi)}</td>
                    <td className="py-3.5 px-4 font-mono tabular-nums">{formatSar(b.avgCare)}</td>
                    <td className="py-3.5 px-4 font-mono tabular-nums">{formatSar(b.avgDawaa)}</td>
                    <td className="py-3.5 px-4 font-mono tabular-nums">{formatSar(b.avgWhites)}</td>
                    <td className="py-3.5 px-6 font-mono tabular-nums">{formatSar(b.avgUnited)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Biggest price gaps */}
      <section className="bg-white border border-[#E2E8F0] rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E2E8F0]">
          <h3 className="text-base font-semibold text-[#0F172A]">أكبر الفروق السعرية المكتشفة</h3>
          <p className="text-xs text-[#52606D] mt-0.5">فرص التوفير الأعلى عند مقارنة أقل سعر بأعلى سعر لنفس المنتج</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-right">
            <thead className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-xs font-medium text-[#52606D]">
              <tr>
                <th className="py-3 px-6">المنتج</th>
                <th className="py-3 px-4">أقل سعر</th>
                <th className="py-3 px-4">أعلى سعر</th>
                <th className="py-3 px-4">الفرق</th>
                <th className="py-3 px-6 text-left">عرض</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {analytics.topGaps.map(({ record, product }) => (
                <tr
                  key={product.id}
                  onClick={() => onSelectProduct(product)}
                  className="hover:bg-[#F8FAFC] cursor-pointer transition-colors"
                >
                  <td className="py-3.5 px-6">
                    <div className="font-medium text-[#0F172A] line-clamp-1">{product.name}</div>
                    <div className="text-xs text-[#52606D] font-mono tabular-nums mt-0.5">
                      {product.id} · {product.brand}
                    </div>
                  </td>
                  <td className="py-3.5 px-4 whitespace-nowrap">
                    <div className="font-mono font-semibold tabular-nums text-[#15803D]">
                      {formatSar(record.lowestPrice)} ر.س
                    </div>
                    <div className="text-xs text-[#52606D]">
                      {record.lowestStore ? STORE_META[record.lowestStore].nameAr : ''}
                    </div>
                  </td>
                  <td className="py-3.5 px-4 font-mono tabular-nums text-[#334155] whitespace-nowrap">
                    {formatSar(record.highestPrice)} ر.س
                  </td>
                  <td className="py-3.5 px-4 font-mono font-bold tabular-nums text-[#B45309] whitespace-nowrap">
                    +{formatSar(record.spread)} ر.س
                  </td>
                  <td className="py-3.5 px-6 text-left whitespace-nowrap">
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-[#0F6A5F]">
                      تفاصيل
                      <ExternalLink className="w-3.5 h-3.5" />
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
