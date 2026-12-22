import { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  CheckCircle2,
  ExternalLink,
  ImageOff,
  Loader2,
  Package,
  RefreshCw,
  X,
  XCircle,
} from 'lucide-react';
import {
  type ProductItem,
  type ProductPriceRecord,
  type StoreKey,
  STORE_KEYS,
  STORE_META,
} from '../types';
import { formatRelativeTime, formatSar } from '../utils/exportCsv';

interface ProductDetailDrawerProps {
  product: ProductItem | null;
  record: ProductPriceRecord | undefined;
  isScraping: boolean;
  onClose: () => void;
  onRescrape: (productId: string, stores?: StoreKey[]) => Promise<void>;
}

const MATCH_LABELS: Record<string, string> = {
  barcode: 'باركود مطابق',
  name_exact: 'مطابقة اسم وحجم',
  name_fuzzy: 'مطابقة تقريبية',
  not_found: 'غير موجود',
  error: 'تعذر الجلب',
};

function StoreThumb({ src, alt }: { src: string | null; alt: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <div className="w-16 h-16 shrink-0 rounded-lg bg-[#F1F5F9] border border-[#E2E8F0] flex items-center justify-center text-[#94A3B8]">
        <ImageOff className="w-5 h-5" />
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="w-16 h-16 shrink-0 rounded-lg object-contain bg-white border border-[#E2E8F0] p-1"
    />
  );
}

export function ProductDetailDrawer({
  product,
  record,
  isScraping,
  onClose,
  onRescrape,
}: ProductDetailDrawerProps) {
  const [scrapingStore, setScrapingStore] = useState<StoreKey | null>(null);

  useEffect(() => {
    if (!product) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [product, onClose]);

  if (!product) return null;

  const handleSingleStore = async (store: StoreKey) => {
    setScrapingStore(store);
    try {
      await onRescrape(product.id, [store]);
    } finally {
      setScrapingStore(null);
    }
  };

  const chartData = STORE_KEYS.map((key) => {
    const r = record?.stores[key];
    return {
      key,
      name: STORE_META[key].nameAr,
      price: r?.found && r.price !== null ? r.price : 0,
      color: record?.lowestStore === key ? '#15803D' : STORE_META[key].accentHex,
    };
  }).filter((d) => d.price > 0);

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <button
        type="button"
        aria-label="إغلاق النافذة"
        onClick={onClose}
        className="fixed inset-0 bg-slate-900/30 transition-opacity cursor-pointer"
      />

      <aside className="relative z-10 w-full max-w-xl bg-white border-r border-[#E2E8F0] shadow-xl flex flex-col h-full overflow-hidden">
        {/* Header */}
        <div className="px-6 py-5 border-b border-[#E2E8F0] flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#52606D] mb-1.5">
              <span className="font-mono tabular-nums text-[#0F172A]">{product.id}</span>
              <span aria-hidden="true">·</span>
              <span>{product.brand}</span>
              {product.size && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{product.size}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>{product.category}</span>
            </div>
            <h2 className="text-lg font-semibold text-[#0F172A] leading-snug">{product.name}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="p-2 rounded-lg text-[#52606D] hover:text-[#0F172A] hover:bg-[#F1F5F9] transition-colors shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Summary strip */}
        <div className="px-6 py-4 bg-[#F8FAFC] border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-6">
            <div>
              <div className="text-xs text-[#52606D]">أقل سعر حالياً</div>
              <div className="text-xl font-bold font-mono tabular-nums text-[#0F6A5F]">
                {record?.lowestPrice !== null && record?.lowestPrice !== undefined
                  ? `${formatSar(record.lowestPrice)} ر.س`
                  : '—'}
              </div>
              {record?.lowestStore && (
                <div className="text-xs text-[#52606D]">{STORE_META[record.lowestStore].nameAr}</div>
              )}
            </div>
            <div className="h-9 w-px bg-[#E2E8F0]" />
            <div>
              <div className="text-xs text-[#52606D]">فرق السعر</div>
              <div className="text-xl font-semibold font-mono tabular-nums text-[#0F172A]">
                {record?.spread !== null && record?.spread !== undefined
                  ? `${formatSar(record.spread)} ر.س`
                  : '—'}
              </div>
              <div className="text-xs text-[#52606D]">
                {record ? `متوفر في ${record.availableCount} من 4 متاجر` : 'لم يتم الفحص بعد'}
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={isScraping}
            onClick={() => void onRescrape(product.id)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0F6A5F] text-white text-sm font-medium hover:bg-[#0B554C] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isScraping ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
            {isScraping ? 'جارٍ السحب...' : 'تحديث جميع المتاجر'}
          </button>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {/* Quick visual price comparison chart */}
          {chartData.length >= 2 && (
            <div className="pb-5 border-b border-[#E2E8F0]">
              <div className="text-xs font-medium text-[#52606D] mb-2">مقارنة سريعة للأسعار (ر.س)</div>
              <div className="h-36" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} layout="vertical" margin={{ top: 0, right: 18, left: 10, bottom: 0 }}>
                    <XAxis type="number" hide domain={[0, 'dataMax + 3']} />
                    <YAxis
                      dataKey="name"
                      type="category"
                      width={88}
                      tick={{ fontSize: 11, fill: '#334155' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      formatter={(v) => [`${formatSar(Number(v ?? 0))} ر.س`, 'السعر']}
                      contentStyle={{ borderRadius: 8, border: '1px solid #E2E8F0', fontSize: 12 }}
                    />
                    <Bar dataKey="price" radius={[0, 5, 5, 0]} barSize={18}>
                      {chartData.map((entry) => (
                        <Cell key={entry.key} fill={entry.color} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {/* Store rows */}
          <div className="divide-y divide-[#E2E8F0]">
            {STORE_KEYS.map((storeKey) => {
              const meta = STORE_META[storeKey];
              const res = record?.stores[storeKey];
              const isCheapest = Boolean(record?.lowestStore === storeKey && res?.found);
              const busy = scrapingStore === storeKey || isScraping;

              return (
                <div key={storeKey} className="py-5 first:pt-0 last:pb-0">
                  <div className="flex items-start gap-4">
                    <StoreThumb src={res?.imageUrl || null} alt={res?.title || meta.nameAr} />

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-semibold text-sm text-[#0F172A]">{meta.nameAr}</span>
                          <span className="text-xs text-[#52606D] truncate">{meta.domain}</span>
                          {isCheapest && (
                            <span className="text-xs font-semibold text-[#15803D] whitespace-nowrap">
                              · الأرخص
                            </span>
                          )}
                        </div>

                        <div className="text-left shrink-0">
                          {res?.found && res.price !== null ? (
                            <div className="flex items-baseline gap-1.5">
                              <span
                                className={`text-lg font-bold font-mono tabular-nums ${
                                  isCheapest ? 'text-[#15803D]' : 'text-[#0F172A]'
                                }`}
                              >
                                {formatSar(res.price)}
                              </span>
                              <span className="text-xs text-[#52606D]">ر.س</span>
                            </div>
                          ) : (
                            <span className="text-sm text-[#94A3B8]">—</span>
                          )}
                          {res?.originalPrice && res.price && res.originalPrice > res.price && (
                            <div className="flex items-center justify-end gap-1.5 text-xs">
                              <span className="line-through font-mono tabular-nums text-[#94A3B8]">
                                {formatSar(res.originalPrice)}
                              </span>
                              {res.discountPct && (
                                <span className="text-[#B45309] font-medium tabular-nums">
                                  خصم {res.discountPct}%
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      {res?.found && res.title ? (
                        <p className="text-xs text-[#334155] leading-relaxed mb-2">{res.title}</p>
                      ) : (
                        <p className="text-xs text-[#64748B] mb-2">
                          {res
                            ? res.error
                              ? `تعذر الجلب: ${res.error}`
                              : 'لم يتم العثور على مطابقة دقيقة لهذا المنتج في المتجر.'
                            : 'اضغط تحديث لجلب السعر المباشر من المتجر.'}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#52606D]">
                        {res?.found ? (
                          <>
                            <span className="inline-flex items-center gap-1">
                              {res.inStock === false ? (
                                <>
                                  <XCircle className="w-3.5 h-3.5 text-[#B91C1C]" />
                                  <span className="text-[#B91C1C]">نفذت الكمية</span>
                                </>
                              ) : (
                                <>
                                  <CheckCircle2 className="w-3.5 h-3.5 text-[#15803D]" />
                                  <span className="text-[#15803D]">متوفر</span>
                                </>
                              )}
                            </span>
                            {res.stockQty !== null && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="inline-flex items-center gap-1 tabular-nums">
                                  <Package className="w-3.5 h-3.5" />
                                  المتبقي: {res.stockQty}
                                </span>
                              </>
                            )}
                            <span aria-hidden="true">·</span>
                            <span>{MATCH_LABELS[res.matchMethod] || res.matchMethod}</span>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">دقة {res.confidence}%</span>
                          </>
                        ) : (
                          <span>{meta.engineLabel}</span>
                        )}
                        {res?.scrapedAt && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{formatRelativeTime(res.scrapedAt)}</span>
                          </>
                        )}
                      </div>

                      <div className="flex items-center gap-4 mt-3">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleSingleStore(storeKey)}
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0F6A5F] hover:text-[#0B554C] disabled:opacity-50 cursor-pointer"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${scrapingStore === storeKey ? 'animate-spin' : ''}`} />
                          تحديث هذا المتجر
                        </button>

                        {res?.url ? (
                          <a
                            href={res.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-xs font-medium text-[#334155] hover:text-[#0F172A]"
                          >
                            فتح صفحة المنتج
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        ) : (
                          <a
                            href={meta.searchTemplate.replace('{q}', encodeURIComponent(product.id))}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-xs text-[#64748B] hover:text-[#0F172A]"
                          >
                            بحث يدوي بالباركود
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </aside>
    </div>
  );
}
