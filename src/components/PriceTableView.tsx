import { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileSpreadsheet,
  ImageOff,
  Loader2,
  Package,
  Play,
  RefreshCw,
  Search,
  Square,
} from 'lucide-react';
import {
  type ProductItem,
  type ProductPriceRecord,
  type ScrapeJobSnapshot,
  type StoreKey,
  STORE_KEYS,
  STORE_META,
  type StorePriceResult,
} from '../types';
import { IS_MOBILE_APP } from '../platform';
import { exportPricesToExcel, extractNumericSizeMl, extractPackQty, formatSar } from '../utils/exportCsv';
import { QuickActionsBar } from './QuickActionsBar';

interface PriceTableViewProps {
  catalog: ProductItem[];
  prices: Record<string, ProductPriceRecord>;
  scrapingIds: Set<string>;
  batch: ScrapeJobSnapshot;
  onScrapeOne: (productId: string) => Promise<void>;
  onScrapeBatch: (productIds: string[]) => Promise<void>;
  onScrapeAll: (mode: 'unscraped' | 'all') => Promise<void>;
  onStopBatch: () => void;
  onSelectProduct: (product: ProductItem) => void;
  onLookupSingleBarcode: (barcode: string) => Promise<void>;
  onLookupBulkBarcodes: (items: ProductItem[], mode: 'merge' | 'replace') => Promise<void>;
  onUploadExcelAndStart: (
    items: ProductItem[],
    mode: 'merge' | 'replace',
    fileName: string
  ) => Promise<void>;
  onClearRecentData: (clearCatalog: boolean) => Promise<void>;
  onNotify: (message: string, kind?: 'ok' | 'err') => void;
}

type StatusFilter = 'all' | 'complete' | 'scraped' | 'unscraped' | 'gaps' | 'review';
type SortMode = 'default' | 'spread_desc' | 'lowest_asc' | 'name_asc' | 'avail_desc';

function formatEta(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds <= 0) return '';
  if (seconds < 60) return `${seconds} ث`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return s > 0 ? `${m} د ${s} ث` : `${m} د`;
}

function getFirstImage(rec: ProductPriceRecord | undefined): string | null {
  if (!rec) return null;
  for (const k of STORE_KEYS) {
    const img = rec.stores[k]?.imageUrl;
    if (img) return img;
  }
  return null;
}

const RowThumb = memo(function RowThumb({ src, alt }: { src: string | null; alt: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <div className="w-10 h-10 rounded-lg bg-[#F1F5F9] border border-[#E2E8F0] flex items-center justify-center text-[#94A3B8] shrink-0">
        <ImageOff className="w-4 h-4" />
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="w-10 h-10 rounded-lg object-contain bg-white border border-[#E2E8F0] p-0.5 shrink-0"
    />
  );
});

function StorePriceCell({
  storeKey,
  res,
  isBusy,
  isCheapest,
}: {
  storeKey: StoreKey;
  res: StorePriceResult | undefined;
  isBusy: boolean;
  isCheapest: boolean;
}) {
  return (
    <>
      {isBusy && !res ? (
      <Loader2 className="w-4 h-4 animate-spin text-[#0F6A5F]" />
    ) : !res ? (
      <span className="text-xs text-[#CBD5E1]">—</span>
    ) : res.found && res.price !== null ? (
      <div className="group/cell">
        <div className="flex items-baseline gap-1">
          <span
            className={`font-mono tabular-nums text-sm ${
              isCheapest ? 'font-bold text-[#15803D]' : 'font-medium text-[#0F172A]'
            }`}
          >
            {formatSar(res.price)}
          </span>
          <span className="text-[11px] text-[#64748B]">ر.س</span>
          {res.url && (
            <a
              href={res.url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              aria-label={`فتح في ${STORE_META[storeKey].nameAr}`}
              className={`${
                IS_MOBILE_APP ? 'p-1.5 -m-1' : 'opacity-0 group-hover/cell:opacity-100'
              } text-[#64748B] hover:text-[#0F6A5F] transition-opacity mr-0.5`}
            >
              <ExternalLink className="w-3 h-3 inline" />
            </a>
          )}
        </div>
        <div className="flex items-center gap-1.5 text-[11px] text-[#52606D] mt-0.5">
          {res.originalPrice && res.originalPrice > res.price && (
            <span className="line-through font-mono tabular-nums text-[#94A3B8]">
              {formatSar(res.originalPrice)}
            </span>
          )}
          {isCheapest && <span className="text-[#15803D] font-semibold">الأرخص</span>}
          {!isCheapest && res.inStock === false && (
            <span className="text-[#B91C1C]">نفذ</span>
          )}
          {res.matchMethod === 'name_fuzzy' && (
            <span className="text-[#B45309]" title={`مطابقة تقريبية (${res.confidence}%)`}>
              تقريبي
            </span>
          )}
          {storeKey === 'careoutlet' && res.stockQty !== null && (
            <span
              className={`inline-flex items-center gap-0.5 tabular-nums ${
                res.stockQty <= 5 ? 'text-[#B91C1C] font-medium' : 'text-[#52606D]'
              }`}
            >
              <Package className="w-3 h-3" />
              {res.stockQty}
            </span>
          )}
        </div>
      </div>
    ) : (
      <span
        className={`text-xs ${
          res.matchMethod === 'error' ? 'text-[#B45309]' : 'text-[#94A3B8]'
        }`}
        title={res.error || undefined}
      >
        {res.matchMethod === 'error'
          ? /429/.test(res.error || '')
            ? 'تقييد 429'
            : 'تعذر الجلب'
          : 'غير متوفر'}
      </span>
    )}
    </>
  );
}

function LowestPriceCell({ product, rec }: { product: ProductItem; rec: ProductPriceRecord | undefined }) {
  const sizeMl = extractNumericSizeMl(product);
  const unit100 =
    rec?.lowestPrice && sizeMl ? Math.round((rec.lowestPrice / sizeMl) * 100 * 100) / 100 : null;
  const spreadPct =
    rec && rec.lowestPrice && rec.highestPrice && rec.highestPrice > rec.lowestPrice
      ? Math.round(((rec.highestPrice - rec.lowestPrice) / rec.highestPrice) * 100)
      : 0;

  return (
    <>
      {rec && rec.lowestPrice !== null ? (
      <div>
        <div className="font-mono font-bold tabular-nums text-sm text-[#0F6A5F]">
          {formatSar(rec.lowestPrice)}
          <span className="text-[11px] font-normal text-[#52606D] mr-1">ر.س</span>
        </div>
        <div className="text-[11px] mt-0.5 tabular-nums flex flex-col gap-0.5">
          {rec.spread !== null && rec.availableCount >= 2 && rec.spread > 0 ? (
            <span className={rec.spread >= 3 ? 'text-[#B45309] font-semibold' : 'text-[#52606D]'}>
              فرق {formatSar(rec.spread)} ر.س {spreadPct > 0 ? `(${spreadPct}%)` : ''}
            </span>
          ) : (
            <span className="text-[#64748B]">{rec.availableCount} / 4 متاجر</span>
          )}
          {unit100 !== null && (
            <span className="text-[#64748B] font-mono">{formatSar(unit100)} / 100مل</span>
          )}
        </div>
      </div>
    ) : (
      <span className="text-xs text-[#CBD5E1]">بانتظار الفحص</span>
    )}
    </>
  );
}

interface ProductRowProps {
  product: ProductItem;
  rec: ProductPriceRecord | undefined;
  isBusy: boolean;
  isSelected: boolean;
  onToggleSelect: (id: string) => void;
  onSelectProduct: (product: ProductItem) => void;
  onScrapeOne: (productId: string) => Promise<void>;
}

const ProductRow = memo(function ProductRow({
  product,
  rec,
  isBusy,
  isSelected,
  onToggleSelect,
  onSelectProduct,
  onScrapeOne,
}: ProductRowProps) {
  const thumbSrc = getFirstImage(rec);
  const packQty = extractPackQty(product.name);
  return (
    <tr
      onClick={() => onSelectProduct(product)}
      className={`group cursor-pointer transition-colors duration-150 ${
        isSelected ? 'bg-[#E8F3F1]/45' : 'hover:bg-[#F8FAFC]'
      }`}
    >
      <td
        className="py-2.5 px-4 align-middle"
        onClick={(e) => e.stopPropagation()}
      >
        <input
          type="checkbox"
          aria-label={`تحديد ${product.name}`}
          checked={isSelected}
          onChange={() => onToggleSelect(product.id)}
          className="w-4 h-4 accent-[#0F6A5F] cursor-pointer"
        />
      </td>

      <td className="py-2.5 px-3 align-middle">
        <div className="flex items-center gap-3 min-w-0">
          <RowThumb src={thumbSrc} alt={product.name} />
          <div className="min-w-0">
            <div className="font-medium text-[#0F172A] leading-snug line-clamp-1 group-hover:text-[#0F6A5F] transition-colors">
              {product.name}
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#52606D] mt-0.5">
              <span className="font-mono tabular-nums text-[#334155]">{product.id}</span>
              <span aria-hidden="true">·</span>
              <span>{product.brand}</span>
              {product.size && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{product.size}</span>
                </>
              )}
              {packQty && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-[#0F6A5F] font-medium">شد {packQty}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>{product.category}</span>
            </div>
          </div>
        </div>
      </td>

      {STORE_KEYS.map((storeKey) => {
        const res = rec?.stores[storeKey];
        const isCheapest = Boolean(rec?.lowestStore === storeKey && res?.found && rec.availableCount >= 1);

        return (
          <td key={storeKey} className="py-2.5 px-3 whitespace-nowrap align-middle">
            <StorePriceCell storeKey={storeKey} res={res} isBusy={isBusy} isCheapest={isCheapest} />
          </td>
        );
      })}

      <td className="py-2.5 px-3 whitespace-nowrap align-middle">
        <LowestPriceCell product={product} rec={rec} />
      </td>

      <td
        className="py-2.5 px-4 text-left whitespace-nowrap align-middle"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          disabled={isBusy}
          onClick={() => void onScrapeOne(product.id)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#CBD5E1] bg-white text-xs font-medium text-[#0F172A] hover:border-[#0F6A5F] hover:text-[#0F6A5F] disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
        >
          {isBusy ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0F6A5F]" />
          ) : (
            <RefreshCw className="w-3.5 h-3.5" />
          )}
          {rec ? 'تحديث' : 'جلب السعر'}
        </button>
      </td>
    </tr>
  );
});

/** Phone layout of the same row: identical data, no sideways scrolling. */
const ProductCard = memo(function ProductCard({
  product,
  rec,
  isBusy,
  isSelected,
  onToggleSelect,
  onSelectProduct,
  onScrapeOne,
}: ProductRowProps) {
  const packQty = extractPackQty(product.name);
  const meta = [product.brand, product.size, packQty ? `شد ${packQty}` : '', product.category].filter(Boolean);

  return (
    <article
      onClick={() => onSelectProduct(product)}
      className={`p-4 space-y-3 ${isSelected ? 'bg-[#E8F3F1]/45' : ''}`}
    >
      <div className="flex items-start gap-3">
        <label className="p-2 -m-2 shrink-0" onClick={(e) => e.stopPropagation()}>
          <input
            type="checkbox"
            aria-label={`تحديد ${product.name}`}
            checked={isSelected}
            onChange={() => onToggleSelect(product.id)}
            className="w-5 h-5 accent-[#0F6A5F] mt-2.5"
          />
        </label>
        <RowThumb src={getFirstImage(rec)} alt={product.name} />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium text-[#0F172A] leading-snug line-clamp-2">{product.name}</div>
          <div className="text-xs text-[#52606D] mt-1">
            <span className="font-mono tabular-nums text-[#334155]">{product.id}</span> · {meta.join(' · ')}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        {STORE_KEYS.map((storeKey) => {
          const res = rec?.stores[storeKey];
          const isCheapest = Boolean(rec?.lowestStore === storeKey && res?.found && rec.availableCount >= 1);
          return (
            <div
              key={storeKey}
              className={`rounded-lg border px-3 py-2 min-h-[62px] ${
                isCheapest ? 'border-[#15803D]/40 bg-[#F0FDF4]' : 'border-[#E2E8F0] bg-[#F8FAFC]'
              }`}
            >
              <div className="text-[11px] text-[#52606D] mb-0.5">{STORE_META[storeKey].nameAr}</div>
              <StorePriceCell storeKey={storeKey} res={res} isBusy={isBusy} isCheapest={isCheapest} />
            </div>
          );
        })}
      </div>

      <div className="flex items-center justify-between gap-3">
        <div>
          {rec && rec.lowestPrice !== null && <div className="text-[11px] text-[#52606D]">الأرخص / الفرق</div>}
          <LowestPriceCell product={product} rec={rec} />
        </div>
        <button
          type="button"
          disabled={isBusy}
          onClick={(e) => {
            e.stopPropagation();
            void onScrapeOne(product.id);
          }}
          className="inline-flex items-center gap-1.5 px-4 h-10 rounded-lg border border-[#CBD5E1] bg-white text-xs font-medium text-[#0F172A] disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          {isBusy ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0F6A5F]" />
          ) : (
            <RefreshCw className="w-3.5 h-3.5" />
          )}
          {rec ? 'تحديث' : 'جلب السعر'}
        </button>
      </div>
    </article>
  );
});

export function PriceTableView({
  catalog,
  prices,
  scrapingIds,
  batch,
  onScrapeOne,
  onScrapeBatch,
  onScrapeAll,
  onStopBatch,
  onSelectProduct,
  onLookupSingleBarcode,
  onLookupBulkBarcodes,
  onUploadExcelAndStart,
  onClearRecentData,
  onNotify,
}: PriceTableViewProps) {
  const [search, setSearch] = useState('');
  const [brandFilter, setBrandFilter] = useState('الكل');
  const [categoryFilter, setCategoryFilter] = useState('الكل');
  const [winnerFilter, setWinnerFilter] = useState<'all' | StoreKey>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [sortMode, setSortMode] = useState<SortMode>('default');
  const [pageSize, setPageSize] = useState<number>(25);
  const [page, setPage] = useState(1);
  const [layout, setLayout] = useState<'cards' | 'table'>(IS_MOBILE_APP ? 'cards' : 'table');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Keyboard shortcut: "/" focuses search instantly
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.key === '/' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA' &&
        document.activeElement?.tagName !== 'SELECT'
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const brands = useMemo(() => {
    const set = new Set(catalog.map((p) => p.brand));
    return ['الكل', ...Array.from(set).sort((a, b) => a.localeCompare(b, 'ar'))];
  }, [catalog]);

  const categories = useMemo(() => {
    const set = new Set(catalog.map((p) => p.category));
    return ['الكل', ...Array.from(set).sort((a, b) => a.localeCompare(b, 'ar'))];
  }, [catalog]);

  const kpis = useMemo(() => {
    let scraped = 0;
    let complete4 = 0;
    const winCounts: Record<StoreKey, number> = {
      daralamirat: 0,
      niceone: 0,
      nahdi: 0,
      careoutlet: 0,
    };
    let spreadSum = 0;
    let spreadCount = 0;
    let gapsCount = 0;
    let reviewCount = 0;

    for (const p of catalog) {
      const r = prices[p.id];
      if (!r) continue;
      scraped += 1;
      if (r.availableCount === 4) complete4 += 1;
      if (r.lowestStore) winCounts[r.lowestStore] += 1;
      if (r.spread !== null && r.availableCount >= 2) {
        spreadSum += r.spread;
        spreadCount += 1;
        if (r.spread >= 3) gapsCount += 1;
      }
      const needsReview =
        r.availableCount === 0 ||
        STORE_KEYS.some(
          (k) => r.stores[k]?.matchMethod === 'name_fuzzy' && r.stores[k]?.found
        ) ||
        STORE_KEYS.some((k) => r.stores[k]?.matchMethod === 'error');
      if (needsReview) reviewCount += 1;
    }

    const bestStoreEntry = (Object.entries(winCounts) as [StoreKey, number][]).sort(
      (a, b) => b[1] - a[1]
    )[0];

    return {
      total: catalog.length,
      scraped,
      complete4,
      remaining: Math.max(0, catalog.length - scraped),
      progressPct: catalog.length > 0 ? Math.round((scraped / catalog.length) * 100) : 0,
      avgSpread: spreadCount > 0 ? spreadSum / spreadCount : 0,
      gapsCount,
      reviewCount,
      winCounts,
      bestStore:
        bestStoreEntry && bestStoreEntry[1] > 0
          ? { name: STORE_META[bestStoreEntry[0]].nameAr, wins: bestStoreEntry[1] }
          : null,
    };
  }, [catalog, prices]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = catalog.filter((p) => {
      if (brandFilter !== 'الكل' && p.brand !== brandFilter) return false;
      if (categoryFilter !== 'الكل' && p.category !== categoryFilter) return false;
      const rec = prices[p.id];
      if (winnerFilter !== 'all' && rec?.lowestStore !== winnerFilter) return false;
      if (statusFilter === 'complete' && (!rec || rec.availableCount < 4)) return false;
      if (statusFilter === 'scraped' && !rec) return false;
      if (statusFilter === 'unscraped' && rec) return false;
      if (statusFilter === 'gaps' && (!rec || rec.spread === null || rec.spread < 3 || rec.availableCount < 2))
        return false;
      if (statusFilter === 'review') {
        if (!rec) return false;
        const needsReview =
          rec.availableCount === 0 ||
          STORE_KEYS.some(
            (k) => rec.stores[k]?.matchMethod === 'name_fuzzy' && rec.stores[k]?.found
          ) ||
          STORE_KEYS.some((k) => rec.stores[k]?.matchMethod === 'error');
        if (!needsReview) return false;
      }
      if (q) {
        return (
          p.id.toLowerCase().includes(q) ||
          p.name.toLowerCase().includes(q) ||
          p.brand.toLowerCase().includes(q) ||
          p.size.toLowerCase().includes(q)
        );
      }
      return true;
    });

    if (sortMode === 'spread_desc') {
      return [...list].sort((a, b) => (prices[b.id]?.spread ?? -1) - (prices[a.id]?.spread ?? -1));
    }
    if (sortMode === 'lowest_asc') {
      return [...list].sort((a, b) => (prices[a.id]?.lowestPrice ?? 999999) - (prices[b.id]?.lowestPrice ?? 999999));
    }
    if (sortMode === 'avail_desc') {
      return [...list].sort((a, b) => (prices[b.id]?.availableCount ?? -1) - (prices[a.id]?.availableCount ?? -1));
    }
    if (sortMode === 'name_asc') {
      return [...list].sort((a, b) => a.name.localeCompare(b.name, 'ar'));
    }
    return list;
  }, [catalog, prices, search, brandFilter, categoryFilter, winnerFilter, statusFilter, sortMode]);

  const effectivePageSize = pageSize === 0 ? Math.max(1, filtered.length) : pageSize;
  const totalPages = Math.max(1, Math.ceil(filtered.length / effectivePageSize));
  const safePage = Math.min(page, totalPages);
  const pageItems = filtered.slice((safePage - 1) * effectivePageSize, safePage * effectivePageSize);

  const allPageSelected = pageItems.length > 0 && pageItems.every((p) => selectedIds.has(p.id));
  const allFilteredSelected = filtered.length > 0 && filtered.every((p) => selectedIds.has(p.id));

  const toggleSelectAllPage = () => {
    const next = new Set(selectedIds);
    if (allPageSelected) {
      pageItems.forEach((p) => next.delete(p.id));
    } else {
      pageItems.forEach((p) => next.add(p.id));
    }
    setSelectedIds(next);
  };

  const handleToggleSelectAllCatalog = () => {
    if (allFilteredSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filtered.map((p) => p.id)));
    }
  };

  const handleExportExcel = () => {
    const targetList =
      selectedIds.size > 0 ? catalog.filter((p) => selectedIds.has(p.id)) : filtered;
    const filename =
      selectedIds.size > 0
        ? `rasad-selected-${selectedIds.size}-products.xlsx`
        : `rasad-all-${filtered.length}-products.xlsx`;
    exportPricesToExcel(targetList, prices, filename);
  };

  const toggleOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const batchPct = batch.total > 0 ? Math.round((batch.completed / batch.total) * 100) : 0;

  return (
    <div className="space-y-5">
      <QuickActionsBar
        hasData={catalog.length > 0 || Object.keys(prices).length > 0}
        onLookupSingleBarcode={onLookupSingleBarcode}
        onLookupBulkBarcodes={onLookupBulkBarcodes}
        onUploadExcelAndStart={onUploadExcelAndStart}
        onClearRecentData={onClearRecentData}
        onNotify={onNotify}
      />

      {/* Compact 4-KPI strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#E2E8F0] rounded-xl px-5 py-4">
          <div className="flex items-center justify-between text-xs text-[#52606D]">
            <span>اكتمال الفحص التلقائي</span>
            <span className="font-mono tabular-nums font-semibold text-[#0F6A5F]">{kpis.progressPct}%</span>
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-[#0F172A] mt-1">
            {kpis.scraped}
            <span className="text-sm font-normal text-[#94A3B8] mr-1">/ {kpis.total}</span>
          </div>
          <div className="w-full h-1.5 bg-[#E2E8F0] rounded-full overflow-hidden mt-2.5">
            <div
              className="h-full bg-[#0F6A5F] transition-all duration-300"
              style={{ width: `${kpis.progressPct}%` }}
            />
          </div>
        </div>

        <div className="bg-white border border-[#E2E8F0] rounded-xl px-5 py-4">
          <div className="text-xs text-[#52606D]">المتجر الأرخص حالياً</div>
          <div className="text-xl font-bold text-[#0F6A5F] mt-1 truncate">
            {kpis.bestStore ? kpis.bestStore.name : '—'}
          </div>
          <div className="text-xs text-[#52606D] mt-1 tabular-nums">
            {kpis.bestStore ? `الأقل سعراً في ${kpis.bestStore.wins} منتج` : 'بانتظار البيانات'}
          </div>
        </div>

        <div className="bg-white border border-[#E2E8F0] rounded-xl px-5 py-4">
          <div className="text-xs text-[#52606D]">متوسط فرق السعر</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-[#0F172A] mt-1">
            {kpis.scraped > 0 ? `${formatSar(kpis.avgSpread)} ر.س` : '—'}
          </div>
          <div className="text-xs text-[#52606D] mt-1 tabular-nums">
            {kpis.complete4} منتج متوفر في 4/4 متاجر
          </div>
        </div>

        <div className="bg-white border border-[#E2E8F0] rounded-xl px-5 py-4">
          <div className="text-xs text-[#52606D]">فروق سعرية كبيرة (≥3 ر.س)</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-[#B45309] mt-1">{kpis.gapsCount}</div>
          <div className="text-xs text-[#52606D] mt-1">فرص توفير عالية قابلة للتصفية</div>
        </div>
      </div>

      {/* Live automatic scan panel */}
      {batch.running && (
        <div className="bg-white border border-[#0F6A5F]/35 rounded-xl px-5 py-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex items-center gap-2.5">
              <Loader2 className="w-4 h-4 animate-spin text-[#0F6A5F] shrink-0" />
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[#0F172A] truncate">
                  {batch.currentProductName
                    ? `جارٍ السحب: ${batch.currentProductName}`
                    : 'جارٍ الفحص التلقائي لجميع المنتجات...'}
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#52606D] mt-0.5 tabular-nums">
                  <span className="font-mono font-semibold text-[#0F172A]">
                    {batch.completed} / {batch.total} ({batchPct}%)
                  </span>
                  {batch.ratePerMin > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>السرعة: {batch.ratePerMin} منتج/دقيقة</span>
                    </>
                  )}
                  {batch.etaSeconds !== null && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>المتبقي تقريباً: {formatEta(batch.etaSeconds)}</span>
                    </>
                  )}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={onStopBatch}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C] text-xs font-medium hover:bg-[#FEE2E2] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              إيقاف مؤقت
            </button>
          </div>

          <div className="w-full h-2 bg-[#E2E8F0] rounded-full overflow-hidden">
            <div
              className="h-full bg-[#0F6A5F] transition-all duration-300"
              style={{ width: `${batchPct}%` }}
            />
          </div>

          {/* Per-store real-time coverage counters */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#52606D] tabular-nums">
            {STORE_KEYS.map((k) => (
              <span key={k}>
                {STORE_META[k].nameAr}:{' '}
                <strong className="font-mono text-[#0F172A]">{batch.storeHits?.[k] ?? 0}</strong>
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Main data table panel */}
      <div className="bg-white border border-[#E2E8F0] rounded-xl overflow-hidden">
        {/* Toolbar */}
        <div className="p-4 border-b border-[#E2E8F0] space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            {/* Search */}
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-[#94A3B8] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="search"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="ابحث بالباركود أو الاسم أو العلامة... (اختصار /)"
                className="w-full h-10 pr-10 pl-3 rounded-lg border border-[#CBD5E1] bg-white text-sm text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#0F6A5F]/20 focus:border-[#0F6A5F]"
              />
            </div>

            {/* Action buttons */}
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={filtered.length === 0}
                onClick={handleToggleSelectAllCatalog}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                  allFilteredSelected
                    ? 'border-[#0F6A5F] bg-[#E8F3F1] text-[#0F6A5F]'
                    : 'border-[#CBD5E1] bg-white text-[#0F172A] hover:bg-[#F8FAFC]'
                }`}
              >
                <CheckSquare className="w-3.5 h-3.5" />
                {allFilteredSelected
                  ? `إلغاء تحديد الكل (${selectedIds.size})`
                  : `تحديد الكل (${filtered.length})`}
              </button>

              {selectedIds.size > 0 && (
                <button
                  type="button"
                  disabled={batch.running}
                  onClick={() => void onScrapeBatch(Array.from(selectedIds))}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0F6A5F] text-white text-xs font-medium hover:bg-[#0B554C] disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Play className="w-3.5 h-3.5" />
                  فحص المحدد ({selectedIds.size})
                </button>
              )}

              {!batch.running && (
                <button
                  type="button"
                  disabled={catalog.length === 0}
                  onClick={() => void onScrapeAll(kpis.remaining > 0 ? 'unscraped' : 'all')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#0F6A5F] text-[#0F6A5F] bg-[#E8F3F1] text-xs font-medium hover:bg-[#D5EBE7] disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  {kpis.remaining > 0
                    ? `استكمال الكل (${kpis.remaining})`
                    : `تحديث الكل (${catalog.length})`}
                </button>
              )}

              <button
                type="button"
                disabled={filtered.length === 0 && selectedIds.size === 0}
                onClick={handleExportExcel}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#15803D] text-white text-xs font-medium hover:bg-[#166534] disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                {selectedIds.size > 0
                  ? `تحميل Excel (${selectedIds.size})`
                  : `تحميل Excel (${filtered.length})`}
              </button>
            </div>
          </div>

          {/* Smart select-all banner */}
          {selectedIds.size > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-lg bg-[#E8F3F1] border border-[#0F6A5F]/20 text-xs text-[#0F172A]">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold tabular-nums">تم تحديد {selectedIds.size} صنف</span>
                {!allFilteredSelected && filtered.length > selectedIds.size && (
                  <>
                    <span aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={handleToggleSelectAllCatalog}
                      className="font-semibold text-[#0F6A5F] hover:underline cursor-pointer"
                    >
                      تحديد جميع الأصناف دفعة واحدة ({filtered.length} صنف)
                    </button>
                  </>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelectedIds(new Set())}
                className="text-[#52606D] hover:text-[#0F172A] cursor-pointer"
              >
                إلغاء التحديد
              </button>
            </div>
          )}

          {/* Filters row */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 bg-[#F1F5F9] p-1 rounded-lg overflow-x-auto">
              {(
                [
                  ['all', `الكل (${catalog.length})`],
                  ['scraped', `مفحوصة (${kpis.scraped})`],
                  ['complete', `مكتمل 4/4 (${kpis.complete4})`],
                  ['gaps', `فروق كبيرة (${kpis.gapsCount})`],
                  ['review', `للمراجعة (${kpis.reviewCount})`],
                  ['unscraped', `متبقي (${kpis.remaining})`],
                ] as [StatusFilter, string][]
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => {
                    setStatusFilter(val);
                    setPage(1);
                  }}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    statusFilter === val
                      ? 'bg-white text-[#0F172A] shadow-sm'
                      : 'text-[#52606D] hover:text-[#0F172A]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="تصفية حسب العلامة"
                value={brandFilter}
                onChange={(e) => {
                  setBrandFilter(e.target.value);
                  setPage(1);
                }}
                className="h-9 px-3 rounded-lg border border-[#CBD5E1] bg-white text-xs text-[#0F172A] focus:outline-none focus:border-[#0F6A5F]"
              >
                {brands.map((b) => (
                  <option key={b} value={b}>
                    {b === 'الكل' ? 'كل العلامات' : b}
                  </option>
                ))}
              </select>

              <select
                aria-label="تصفية حسب الفئة"
                value={categoryFilter}
                onChange={(e) => {
                  setCategoryFilter(e.target.value);
                  setPage(1);
                }}
                className="h-9 px-3 rounded-lg border border-[#CBD5E1] bg-white text-xs text-[#0F172A] focus:outline-none focus:border-[#0F6A5F]"
              >
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c === 'الكل' ? 'كل الفئات' : c}
                  </option>
                ))}
              </select>

              <select
                aria-label="تصفية حسب المتجر الأرخص"
                value={winnerFilter}
                onChange={(e) => {
                  setWinnerFilter(e.target.value as 'all' | StoreKey);
                  setPage(1);
                }}
                className="h-9 px-3 rounded-lg border border-[#CBD5E1] bg-white text-xs text-[#0F172A] focus:outline-none focus:border-[#0F6A5F]"
              >
                <option value="all">أرخص في: جميع المتاجر</option>
                {STORE_KEYS.map((k) => (
                  <option key={k} value={k}>
                    أرخص في: {STORE_META[k].nameAr} ({kpis.winCounts[k]})
                  </option>
                ))}
              </select>

              <select
                aria-label="ترتيب النتائج"
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as SortMode)}
                className="h-9 px-3 rounded-lg border border-[#CBD5E1] bg-white text-xs text-[#0F172A] focus:outline-none focus:border-[#0F6A5F]"
              >
                <option value="default">الترتيب الأصلي</option>
                <option value="spread_desc">أكبر فرق سعر</option>
                <option value="lowest_asc">الأقل سعراً</option>
                <option value="avail_desc">الأكثر توفراً</option>
                <option value="name_asc">أبجدياً</option>
              </select>
            </div>
          </div>
        </div>

        {IS_MOBILE_APP && (
          <div className="px-4 py-2.5 border-b border-[#E2E8F0] bg-[#F8FAFC] flex items-center justify-between gap-3 text-xs text-[#52606D]">
            <label className="inline-flex items-center gap-2 py-1">
              <input
                type="checkbox"
                checked={allPageSelected}
                onChange={toggleSelectAllPage}
                className="w-5 h-5 accent-[#0F6A5F]"
              />
              تحديد الصفحة
            </label>
            <div className="flex items-center gap-1 bg-[#E2E8F0] p-1 rounded-lg">
              {(
                [
                  ['cards', 'بطاقات'],
                  ['table', 'جدول'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setLayout(val)}
                  className={`px-3.5 py-1.5 rounded-md font-medium ${
                    layout === val ? 'bg-white text-[#0F172A] shadow-sm' : 'text-[#52606D]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}

        {layout === 'cards' ? (
          <div className="divide-y divide-[#E2E8F0]">
            {pageItems.length === 0 ? (
              <div className="py-14 px-6 text-center text-sm text-[#52606D]">
                لا توجد منتجات مطابقة للفلاتر الحالية. جرّب مسح البحث أو تغيير الفلتر.
              </div>
            ) : (
              pageItems.map((product) => (
                <ProductCard
                  key={product.id}
                  product={product}
                  rec={prices[product.id]}
                  isBusy={scrapingIds.has(product.id)}
                  isSelected={selectedIds.has(product.id)}
                  onToggleSelect={toggleOne}
                  onSelectProduct={onSelectProduct}
                  onScrapeOne={onScrapeOne}
                />
              ))
            )}
          </div>
        ) : (
        <div className="overflow-x-auto max-h-[68vh] overflow-y-auto">
          <table className="w-full text-sm text-right border-collapse min-w-[1040px]">
            <thead className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-xs font-semibold text-[#52606D] sticky top-0 z-10 shadow-[0_1px_0_0_#E2E8F0]">
              <tr>
                <th className="py-3 px-4 w-10 bg-[#F8FAFC]">
                  <input
                    type="checkbox"
                    aria-label="تحديد الصفحة"
                    checked={allPageSelected}
                    onChange={toggleSelectAllPage}
                    className="w-4 h-4 accent-[#0F6A5F] cursor-pointer"
                  />
                </th>
                <th className="py-3 px-3 min-w-[300px] bg-[#F8FAFC]">المنتج والباركود</th>
                {STORE_KEYS.map((key) => (
                  <th key={key} className="py-3 px-3 w-[132px] whitespace-nowrap bg-[#F8FAFC]">
                    <div>{STORE_META[key].nameAr}</div>
                    <div className="text-[11px] font-normal text-[#94A3B8] font-mono">
                      {STORE_META[key].domain.split('.')[0]}
                    </div>
                  </th>
                ))}
                <th className="py-3 px-3 w-[134px] whitespace-nowrap bg-[#F8FAFC]">الأرخص / الفرق</th>
                <th className="py-3 px-4 w-[108px] text-left whitespace-nowrap bg-[#F8FAFC]">إجراء</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {pageItems.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-14 px-6 text-center text-sm text-[#52606D]">
                    لا توجد منتجات مطابقة للفلاتر الحالية. جرّب مسح البحث أو تغيير الفلتر.
                  </td>
                </tr>
              ) : (
                pageItems.map((product) => (
                  <ProductRow
                    key={product.id}
                    product={product}
                    rec={prices[product.id]}
                    isBusy={scrapingIds.has(product.id)}
                    isSelected={selectedIds.has(product.id)}
                    onToggleSelect={toggleOne}
                    onSelectProduct={onSelectProduct}
                    onScrapeOne={onScrapeOne}
                  />
                ))
              )}
            </tbody>
          </table>
        </div>
        )}

        {/* Pagination + Page Size Selector */}
        <div className="px-4 py-3 border-t border-[#E2E8F0] bg-[#F8FAFC] flex flex-wrap items-center justify-between gap-3 text-xs text-[#52606D]">
          <div className="flex flex-wrap items-center gap-3 tabular-nums">
            <span>
              عرض {filtered.length === 0 ? 0 : (safePage - 1) * effectivePageSize + 1}–
              {Math.min(safePage * effectivePageSize, filtered.length)} من أصل {filtered.length} منتج
            </span>
            <select
              aria-label="عدد الصفوف في الصفحة"
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              className="h-8 px-2 rounded-md border border-[#CBD5E1] bg-white text-xs text-[#0F172A] focus:outline-none focus:border-[#0F6A5F]"
            >
              <option value={25}>25 / صفحة</option>
              <option value={50}>50 / صفحة</option>
              <option value={100}>100 / صفحة</option>
              <option value={0}>عرض الكل ({filtered.length})</option>
            </select>
          </div>

          {pageSize !== 0 && totalPages > 1 && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#CBD5E1] bg-white text-[#0F172A] hover:bg-[#F1F5F9] disabled:opacity-40 cursor-pointer"
              >
                <ChevronRight className="w-3.5 h-3.5" />
                السابق
              </button>
              <span className="font-mono tabular-nums px-2 text-[#0F172A]">
                {safePage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#CBD5E1] bg-white text-[#0F172A] hover:bg-[#F1F5F9] disabled:opacity-40 cursor-pointer"
              >
                التالي
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
