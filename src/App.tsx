import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Cpu,
  FileSpreadsheet,
  Loader2,
  Menu,
  RefreshCw,
  TableProperties,
  X,
} from 'lucide-react';
import {
  type ProductItem,
  type ProductPriceRecord,
  type ScrapeJobSnapshot,
  type StoreKey,
} from './types';
import { PriceTableView } from './components/PriceTableView';
import { AnalyticsView } from './components/AnalyticsView';
import { ImportExportView } from './components/ImportExportView';
import { EnginesView } from './components/EnginesView';
import { ProductDetailDrawer } from './components/ProductDetailDrawer';
import { IS_MOBILE_APP } from './platform';

type NavTab = 'table' | 'analytics' | 'import' | 'engines';

const NAV_ITEMS: { key: NavTab; label: string; icon: typeof TableProperties }[] = [
  { key: 'table', label: 'مقارنة الأسعار', icon: TableProperties },
  { key: 'analytics', label: 'تحليلات السوق', icon: BarChart3 },
  { key: 'import', label: 'استيراد وتصدير', icon: FileSpreadsheet },
  { key: 'engines', label: 'محركات السحب', icon: Cpu },
];

const INITIAL_JOB: ScrapeJobSnapshot = {
  running: false,
  autoScanEnabled: true,
  refreshIntervalMin: 30,
  nextAutoRefreshAt: null,
  total: 0,
  completed: 0,
  foundCount: 0,
  startedAt: null,
  finishedAt: null,
  currentProductName: null,
  scrapedTotal: 0,
  catalogTotal: 0,
  ratePerMin: 0,
  etaSeconds: null,
  storeHits: { daralamirat: 0, niceone: 0, nahdi: 0, careoutlet: 0 },
  seq: 0,
};

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('table');
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [catalog, setCatalog] = useState<ProductItem[]>([]);
  const [prices, setPrices] = useState<Record<string, ProductPriceRecord>>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [scrapingIds, setScrapingIds] = useState<Set<string>>(new Set());
  const [selectedProduct, setSelectedProduct] = useState<ProductItem | null>(null);
  const [concurrency, setConcurrency] = useState(8);
  const [batch, setBatch] = useState<ScrapeJobSnapshot>(INITIAL_JOB);

  const lastSeqRef = useRef<number>(0);
  const wasRunningRef = useRef<boolean>(false);
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const unmountedRef = useRef<boolean>(false);
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((text: string, kind: 'ok' | 'err' = 'ok') => {
    setToast({ kind, text });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 4000);
  }, []);

  // Phone app: messages from the native layer (updates, file saving)
  useEffect(() => {
    const onToast = (e: Event) => {
      const d = (e as CustomEvent<{ kind: 'ok' | 'err'; text: string }>).detail;
      showToast(d.text, d.kind);
    };
    window.addEventListener('rasad:toast', onToast);
    return () => window.removeEventListener('rasad:toast', onToast);
  }, [showToast]);

  // Phone app: Android back button closes the open layer, then returns to the main tab
  useEffect(() => {
    const onBack = (e: Event) => {
      if (selectedProduct) setSelectedProduct(null);
      else if (sidebarOpen) setSidebarOpen(false);
      else if (activeTab !== 'table') setActiveTab('table');
      else return;
      e.preventDefault();
    };
    window.addEventListener('rasad:back', onBack);
    return () => window.removeEventListener('rasad:back', onBack);
  }, [selectedProduct, sidebarOpen, activeTab]);

  const scheduleNextPoll = useCallback((delayMs: number, fn: () => void) => {
    if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
    if (unmountedRef.current) return;
    pollTimerRef.current = setTimeout(fn, delayMs);
  }, []);

  const pollLoop = useCallback(async () => {
    let nextDelay = 3000;
    try {
      const res = await fetch(`/api/scrape/status?sinceSeq=${lastSeqRef.current}`);
      if (res.ok) {
        const data = await res.json();
        const job: ScrapeJobSnapshot | undefined = data.job;
        if (data.updated && Object.keys(data.updated).length > 0) {
          setPrices((prev) => ({ ...prev, ...data.updated }));
        }
        if (job) {
          lastSeqRef.current = job.seq;
          setBatch(job);
          if (job.running) {
            wasRunningRef.current = true;
            nextDelay = 900; // Snappy live updates during active scraping
          } else if (wasRunningRef.current) {
            wasRunningRef.current = false;
            if (job.completed > 0) {
              showToast(`اكتمل تحديث ${job.completed} منتج من جميع المتاجر`);
            }
          }
        }
      }
    } catch {
      nextDelay = 4000;
    } finally {
      scheduleNextPoll(nextDelay, () => {
        void pollLoop();
      });
    }
  }, [scheduleNextPoll, showToast]);

  useEffect(() => {
    unmountedRef.current = false;
    (async () => {
      try {
        const res = await fetch('/api/catalog');
        if (!res.ok) throw new Error('تعذر تحميل قائمة المنتجات من الخادم');
        const data = await res.json();
        if (unmountedRef.current) return;
        setCatalog(Array.isArray(data.catalog) ? data.catalog : []);
        setPrices(data.prices || {});
        if (data.job) {
          lastSeqRef.current = data.job.seq ?? 0;
          wasRunningRef.current = Boolean(data.job.running);
          setBatch(data.job);
        }
        scheduleNextPoll(data.job?.running ? 800 : 2500, () => {
          void pollLoop();
        });
      } catch (err) {
        if (unmountedRef.current) return;
        setLoadError(err instanceof Error ? err.message : 'خطأ في التحميل');
      } finally {
        if (!unmountedRef.current) setLoading(false);
      }
    })();

    return () => {
      unmountedRef.current = true;
      if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
  }, [pollLoop, scheduleNextPoll]);

  const handleScrapeOne = useCallback(
    async (productId: string, stores?: StoreKey[]) => {
      setScrapingIds((prev) => new Set(prev).add(productId));
      try {
        const res = await fetch('/api/scrape/one', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ productId, stores }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'تعذر جلب السعر');
        const record: ProductPriceRecord = data.record;
        setPrices((prev) => ({ ...prev, [productId]: record }));
        showToast(`تم تحديث السعر (${record.availableCount} من 4 متاجر متوفرة)`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'فشل جلب السعر', 'err');
      } finally {
        setScrapingIds((prev) => {
          const next = new Set(prev);
          next.delete(productId);
          return next;
        });
      }
    },
    [showToast]
  );

  const handleScrapeAll = useCallback(
    async (mode: 'unscraped' | 'all' = 'unscraped', productIds?: string[]) => {
      try {
        const res = await fetch('/api/scrape/all', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mode, productIds, concurrency }),
        });
        const data = await res.json();
        if (res.status === 409 && data.job) {
          setBatch(data.job);
          return;
        }
        if (!res.ok) throw new Error(data.error || 'تعذر بدء الفحص الشامل');
        if (!data.started) {
          showToast(data.message || 'جميع المنتجات مفحوصة بالفعل');
          return;
        }
        wasRunningRef.current = true;
        setBatch(data.job);
        scheduleNextPoll(600, () => {
          void pollLoop();
        });
        showToast(`بدأ فحص ${data.job.total} منتج تلقائياً على المتاجر الأربعة`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'تعذر بدء الفحص الشامل', 'err');
      }
    },
    [concurrency, pollLoop, scheduleNextPoll, showToast]
  );

  const handleScrapeBatch = useCallback(
    async (productIds: string[]) => {
      await handleScrapeAll('all', productIds);
    },
    [handleScrapeAll]
  );

  const handleStopBatch = useCallback(async () => {
    try {
      await fetch('/api/scrape/stop', { method: 'POST' });
      wasRunningRef.current = false;
      showToast('تم إيقاف الفحص وحفظ النتائج الحالية');
    } catch {
      showToast('تعذر إرسال أمر الإيقاف', 'err');
    }
  }, [showToast]);

  const handleRefreshIntervalChange = useCallback(
    async (minutes: number) => {
      try {
        const res = await fetch('/api/scrape/config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshIntervalMin: minutes }),
        });
        const data = await res.json();
        if (res.ok && data.job) {
          setBatch(data.job);
          showToast(
            minutes === 0 ? 'تم إيقاف التحديث الدوري' : `تم ضبط التحديث التلقائي كل ${minutes} دقيقة`
          );
        }
      } catch {
        showToast('تعذر حفظ إعداد التحديث التلقائي', 'err');
      }
    },
    [showToast]
  );

  const handleLookupSingleBarcode = useCallback(
    async (barcode: string) => {
      try {
        const res = await fetch('/api/lookup/one', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ barcode }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'تعذر البحث عن الباركود');
        if (Array.isArray(data.catalog)) setCatalog(data.catalog);
        if (data.record) {
          setPrices((prev) => ({ ...prev, [data.record.productId]: data.record }));
        }
        if (data.job) {
          lastSeqRef.current = data.job.seq ?? lastSeqRef.current;
          setBatch(data.job);
        }
        if (data.product) setSelectedProduct(data.product);
        const foundCount = data.record?.availableCount ?? 0;
        showToast(
          foundCount > 0
            ? `تم العثور على الباركود في ${foundCount} من 4 متاجر`
            : 'تمت إضافة الباركود — لم يُعثر على مطابقة مباشرة حالياً'
        );
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'فشل البحث عن الباركود', 'err');
      }
    },
    [showToast]
  );

  const handleLookupBulkBarcodes = useCallback(
    async (items: ProductItem[], mode: 'merge' | 'replace') => {
      try {
        const res = await fetch('/api/lookup/barcodes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ items, mode }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'تعذر بدء فحص الباركودات');
        if (Array.isArray(data.catalog)) setCatalog(data.catalog);
        if (mode === 'replace') setPrices({});
        if (data.job) {
          lastSeqRef.current = data.job.seq ?? 0;
          wasRunningRef.current = true;
          setBatch(data.job);
        }
        scheduleNextPoll(600, () => {
          void pollLoop();
        });
        showToast(`تمت إضافة ${data.added} باركود وبدأ الفحص التلقائي الآن`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'فشل بدء فحص الباركودات', 'err');
      }
    },
    [pollLoop, scheduleNextPoll, showToast]
  );

  const handleUploadExcelAndStart = useCallback(
    async (items: ProductItem[], mode: 'merge' | 'replace', fileName: string) => {
      try {
        const res = await fetch('/api/catalog/import', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode,
            items,
            clearOldPrices: mode === 'replace',
            autoStart: true,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'فشل رفع ملف الإكسيل');
        if (Array.isArray(data.catalog)) setCatalog(data.catalog);
        if (mode === 'replace') setPrices({});
        if (data.job) {
          lastSeqRef.current = data.job.seq ?? 0;
          wasRunningRef.current = true;
          setBatch(data.job);
        }
        scheduleNextPoll(600, () => {
          void pollLoop();
        });
        showToast(`تم رفع "${fileName}" (${data.imported} صنف) وبدأ الفحص تلقائياً`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'فشل رفع الإكسيل', 'err');
      }
    },
    [pollLoop, scheduleNextPoll, showToast]
  );

  const handleClearRecentData = useCallback(
    async (clearCatalog: boolean) => {
      try {
        const res = await fetch('/api/cache/clear', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ rescan: false, clearCatalog }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'تعذر حذف البيانات');
        setPrices({});
        if (clearCatalog) setCatalog([]);
        if (data.job) {
          lastSeqRef.current = data.job.seq ?? 0;
          wasRunningRef.current = false;
          setBatch(data.job);
        }
        setSelectedProduct(null);
        showToast(
          clearCatalog
            ? 'تم حذف الأسعار والقائمة بالكامل — جاهز لرفع ملف جديد'
            : 'تم حذف البيانات والأسعار الأخيرة — جاهز لفحص جديد'
        );
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'تعذر حذف البيانات الأخيرة', 'err');
      }
    },
    [showToast]
  );

  const activeNavLabel = NAV_ITEMS.find((n) => n.key === activeTab)?.label || '';
  const scrapedCount = Object.keys(prices).length;
  const remainingCount = Math.max(0, catalog.length - scrapedCount);
  const progressPct = batch.total > 0 ? Math.round((batch.completed / batch.total) * 100) : 0;

  return (
    <div className="min-h-screen bg-[#F5F7F8] text-[#0F172A] flex">
      {/* Mobile sidebar backdrop */}
      {sidebarOpen && (
        <button
          type="button"
          aria-label="إغلاق القائمة"
          onClick={() => setSidebarOpen(false)}
          className="fixed inset-0 z-30 bg-slate-900/30 lg:hidden cursor-pointer"
        />
      )}

      {/* Right Sidebar (RTL primary nav) */}
      <aside
        className={`fixed lg:sticky top-0 right-0 z-40 h-screen w-[248px] shrink-0 bg-white border-l border-[#E2E8F0] flex flex-col transition-transform duration-200 ${
          sidebarOpen ? 'translate-x-0' : 'translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="h-16 px-6 border-b border-[#E2E8F0] flex items-center justify-between">
          <div className="font-bold text-lg tracking-tight text-[#0F172A] whitespace-nowrap">
            رصد الأسعار
          </div>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            aria-label="إغلاق القائمة"
            className="lg:hidden p-1.5 rounded-lg text-[#52606D] hover:bg-[#F1F5F9]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 px-3 py-5 space-y-1">
          {NAV_ITEMS.map(({ key, label, icon: Icon }) => {
            const active = activeTab === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setActiveTab(key);
                  setSidebarOpen(false);
                }}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#E8F3F1] text-[#0F6A5F]'
                    : 'text-[#52606D] hover:text-[#0F172A] hover:bg-[#F8FAFC]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>

        <div className="px-5 py-4 border-t border-[#E2E8F0] text-xs text-[#52606D] space-y-1.5">
          <div className="font-semibold text-[#0F172A]">السوق السعودي (SAR)</div>
          <div>دار الأميرات · نايس ون · النهدي · أوت لت العناية</div>
          <div className="pt-1 tabular-nums flex items-center justify-between">
            <span>التقدم</span>
            <span className="font-mono text-[#0F172A] font-medium">
              {scrapedCount}/{catalog.length}
            </span>
          </div>
          <div className="w-full h-1.5 bg-[#E2E8F0] rounded-full overflow-hidden">
            <div
              className="h-full bg-[#0F6A5F] transition-all duration-300"
              style={{
                width: `${catalog.length > 0 ? Math.round((scrapedCount / catalog.length) * 100) : 0}%`,
              }}
            />
          </div>
          {IS_MOBILE_APP && (
            <div className="pt-1 flex items-center justify-between">
              <span>إصدار التطبيق</span>
              <span className="font-mono text-[#0F172A] font-medium" dir="ltr">
                1.0.{import.meta.env.VITE_BUILD || 0}
              </span>
            </div>
          )}
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract */}
        <header className="sticky top-0 z-20 h-16 bg-white/95 backdrop-blur border-b border-[#E2E8F0] px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4 relative">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="فتح القائمة"
              className="lg:hidden p-2 rounded-lg text-[#52606D] hover:bg-[#F1F5F9] shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm truncate">
              <span className="text-[#52606D] hidden sm:inline">رصد الأسعار</span>
              <span className="text-[#CBD5E1] hidden sm:inline">/</span>
              <span className="font-semibold text-[#0F172A] truncate">{activeNavLabel}</span>
            </div>
          </div>

          <button
            type="button"
            disabled={batch.running || catalog.length === 0}
            onClick={() => {
              setActiveTab('table');
              void handleScrapeAll(remainingCount > 0 ? 'unscraped' : 'all');
            }}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0F6A5F] text-white text-sm font-medium hover:bg-[#0B554C] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {batch.running ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <RefreshCw className="w-4 h-4" />
            )}
            {batch.running
              ? `جارٍ التحديث (${batch.completed}/${batch.total})`
              : remainingCount > 0
                ? `فحص المتبقي (${remainingCount})`
                : `${IS_MOBILE_APP ? 'تحديث الكل' : 'تحديث جميع المنتجات'} (${catalog.length})`}
          </button>

          {/* Subtle global top hairline progress indicator */}
          {batch.running && (
            <div className="absolute bottom-0 right-0 left-0 h-[2px] bg-[#E2E8F0] overflow-hidden">
              <div
                className="h-full bg-[#0F6A5F] transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          )}
        </header>

        {/* Main Viewport */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {loading ? (
            <div className="bg-white border border-[#E2E8F0] rounded-xl py-20 text-center">
              <Loader2 className="w-6 h-6 animate-spin text-[#0F6A5F] mx-auto mb-3" />
              <div className="text-sm text-[#52606D]">جارٍ تحميل قائمة المنتجات والأسعار الحية...</div>
            </div>
          ) : loadError ? (
            <div className="bg-[#FEF2F2] border border-[#FECACA] rounded-xl p-6 text-sm text-[#991B1B]">
              {loadError}
            </div>
          ) : activeTab === 'table' ? (
            <PriceTableView
              catalog={catalog}
              prices={prices}
              scrapingIds={scrapingIds}
              batch={batch}
              onScrapeOne={(id) => handleScrapeOne(id)}
              onScrapeBatch={handleScrapeBatch}
              onScrapeAll={handleScrapeAll}
              onStopBatch={() => void handleStopBatch()}
              onSelectProduct={setSelectedProduct}
              onLookupSingleBarcode={handleLookupSingleBarcode}
              onLookupBulkBarcodes={handleLookupBulkBarcodes}
              onUploadExcelAndStart={handleUploadExcelAndStart}
              onClearRecentData={handleClearRecentData}
              onNotify={showToast}
            />
          ) : activeTab === 'analytics' ? (
            <AnalyticsView
              catalog={catalog}
              prices={prices}
              onSelectProduct={setSelectedProduct}
              onGoToTable={() => setActiveTab('table')}
            />
          ) : activeTab === 'import' ? (
            <ImportExportView
              catalog={catalog}
              prices={prices}
              onCatalogUpdated={(newCat, msg) => {
                setCatalog(newCat);
                showToast(msg);
              }}
              onCacheCleared={(clearedCatalog) => {
                setPrices({});
                if (clearedCatalog) setCatalog(clearedCatalog);
                showToast('تم حذف البيانات الأخيرة بنجاح');
              }}
            />
          ) : (
            <EnginesView
              concurrency={concurrency}
              batch={batch}
              onConcurrencyChange={setConcurrency}
              onRefreshIntervalChange={handleRefreshIntervalChange}
            />
          )}
        </main>
      </div>

      {/* Slide-over Product Detail Drawer */}
      <ProductDetailDrawer
        product={selectedProduct}
        record={selectedProduct ? prices[selectedProduct.id] : undefined}
        isScraping={selectedProduct ? scrapingIds.has(selectedProduct.id) : false}
        onClose={() => setSelectedProduct(null)}
        onRescrape={handleScrapeOne}
      />

      {/* Transient toast notification */}
      {toast && (
        <div className="fixed bottom-5 left-5 z-50">
          <div
            className={`px-4 py-3 rounded-lg shadow-lg text-sm font-medium border ${
              toast.kind === 'ok'
                ? 'bg-[#0F172A] text-white border-[#1E293B]'
                : 'bg-[#991B1B] text-white border-[#B91C1C]'
            }`}
          >
            {toast.text}
          </div>
        </div>
      )}
    </div>
  );
}
