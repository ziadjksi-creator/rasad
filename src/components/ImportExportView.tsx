import { useRef, useState } from 'react';
import { Download, FileSpreadsheet, RotateCcw, Trash2, Upload } from 'lucide-react';
import { IS_MOBILE_APP } from '../platform';
import { type ProductItem, type ProductPriceRecord } from '../types';
import {
  downloadExcelTemplate,
  exportPricesToCsv,
  exportPricesToExcel,
  parseCatalogSpreadsheet,
  parseCatalogText,
} from '../utils/exportCsv';

interface ImportExportViewProps {
  catalog: ProductItem[];
  prices: Record<string, ProductPriceRecord>;
  onCatalogUpdated: (newCatalog: ProductItem[], message: string) => void;
  onCacheCleared: (newCatalog?: ProductItem[]) => void;
}

export function ImportExportView({
  catalog,
  prices,
  onCatalogUpdated,
  onCacheCleared,
}: ImportExportViewProps) {
  const [rawText, setRawText] = useState('');
  const [mode, setMode] = useState<'merge' | 'replace'>('merge');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const previewItems = rawText.trim() ? parseCatalogText(rawText) : [];
  const scrapedCount = Object.keys(prices).length;

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setFeedback(null);
    try {
      if (/\.(xlsx|xls)$/i.test(file.name)) {
        const items = await parseCatalogSpreadsheet(file);
        if (items.length === 0) {
          setFeedback({ type: 'err', text: 'لم يتم العثور على باركودات صالحة داخل ملف الإكسيل.' });
          return;
        }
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
        if (!res.ok) throw new Error(data.error || 'فشل رفع الإكسيل');
        onCatalogUpdated(
          data.catalog,
          `تم رفع "${file.name}" (${data.imported} صنف) وبدأ الفحص التلقائي الآن.`
        );
        setFeedback({
          type: 'ok',
          text: `تم رفع "${file.name}" (${data.imported} صنف) وبدأ الفحص تلقائياً على جميع المتاجر.`,
        });
      } else {
        const text = await file.text();
        setRawText(text);
      }
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'تعذر قراءة الملف' });
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  const handleImportSubmit = async () => {
    if (previewItems.length === 0) {
      setFeedback({ type: 'err', text: 'لم يتم العثور على صفوف صالحة تحتوي على الباركود واسم المنتج.' });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/catalog/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode, items: previewItems }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'فشل الاستيراد');
      onCatalogUpdated(
        data.catalog,
        `تم استيراد ${data.imported} منتج. إجمالي الكتالوج الآن ${data.totalProducts} منتج.`
      );
      setRawText('');
      setFeedback({
        type: 'ok',
        text: `تم حفظ ${data.imported} منتج بنجاح (${mode === 'merge' ? 'دمج مع القائمة الحالية' : 'استبدال القائمة'}).`,
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'فشل الاستيراد' });
    } finally {
      setBusy(false);
    }
  };

  const handleResetDefault = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/catalog/reset', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذر الاستعادة');
      onCatalogUpdated(data.catalog, `تمت استعادة القائمة الأصلية (${data.totalProducts} منتج).`);
      setFeedback({ type: 'ok', text: `تمت استعادة قائمة المنتجات الأساسية (${data.totalProducts} منتج).` });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'تعذر الاستعادة' });
    } finally {
      setBusy(false);
    }
  };

  const handleClearCache = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/cache/clear', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rescan: false, clearCatalog: false }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error('تعذر حذف البيانات الأخيرة');
      onCacheCleared(data.catalog);
      setFeedback({ type: 'ok', text: 'تم حذف البيانات والأسعار الأخيرة بنجاح.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'تعذر مسح الأسعار' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {feedback && (
        <div
          className={`rounded-xl px-5 py-3.5 text-sm border ${
            feedback.type === 'ok'
              ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]'
              : 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Export section */}
      <section className="bg-white border border-[#E2E8F0] rounded-xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-[#0F172A]">تصدير شيت الأسعار (Excel .xlsx)</h2>
          <p className="text-sm text-[#52606D] mt-1">
            ملف Excel عربي من 4 صفحات: مقارنة الأسعار (بمعادلات حية، تصفية تلقائية، روابط قابلة للنقر، سعر 100 مل، وتكلفة الكرتون)، ملخص المتاجر، فروقات الأسعار، وصفحة المراجعة والنواقص.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            disabled={scrapedCount === 0}
            onClick={() =>
              exportPricesToExcel(
                catalog.filter((p) => Boolean(prices[p.id])),
                prices,
                'rasad-scraped-prices.xlsx'
              )
            }
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-[#CBD5E1] bg-white text-[#0F172A] text-sm font-medium hover:bg-[#F8FAFC] disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            <FileSpreadsheet className="w-4 h-4 text-[#15803D]" />
            تحميل المفحوصة Excel ({scrapedCount})
          </button>

          <button
            type="button"
            onClick={() => exportPricesToExcel(catalog, prices, 'rasad-all-products.xlsx')}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#15803D] text-white text-sm font-medium hover:bg-[#166534] transition-colors cursor-pointer whitespace-nowrap"
          >
            <FileSpreadsheet className="w-4 h-4" />
            تحميل الكل Excel ({catalog.length})
          </button>

          <button
            type="button"
            onClick={() => exportPricesToCsv(catalog, prices, 'rasad-all-products.csv')}
            className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-lg border border-[#CBD5E1] bg-white text-[#334155] text-sm font-medium hover:bg-[#F8FAFC] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            CSV
          </button>
        </div>
      </section>

      {/* Import section */}
      <section className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-[#0F172A]">استيراد منتجات جديدة أو تحديث القائمة</h3>
            <p className="text-sm text-[#52606D] mt-1">
              الصق الصفوف مباشرة من Excel بصيغة <span className="font-mono text-xs">الباركود	اسم المنتج</span> أو ارفع ملف TSV / CSV.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => downloadExcelTemplate()}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#CBD5E1] bg-white text-sm font-medium text-[#0F172A] hover:bg-[#F8FAFC] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Download className="w-4 h-4 text-[#15803D]" />
              تحميل النموذج
            </button>
            <input
              ref={fileRef}
              type="file"
              accept={IS_MOBILE_APP ? undefined : '.xlsx,.xls,.csv,.tsv,.txt'}
              onChange={(e) => void handleFilePick(e)}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0F6A5F] text-white text-sm font-medium hover:bg-[#0B554C] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Upload className="w-4 h-4" />
              رفع إكسيل (.xlsx) وبدء الفحص
            </button>
          </div>
        </div>

        <textarea
          rows={7}
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
          placeholder={'My ID\tMy product name\n3610340673801\tشامبو لوريال باريس جليكو جلوس 400 مل'}
          className="w-full rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] px-4 py-3 text-sm font-mono text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#0F6A5F]/20 focus:border-[#0F6A5F]"
        />

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-1 bg-[#F1F5F9] p-1 rounded-lg">
              <button
                type="button"
                onClick={() => setMode('merge')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  mode === 'merge' ? 'bg-white text-[#0F172A] shadow-sm' : 'text-[#52606D]'
                }`}
              >
                دمج مع الحالية
              </button>
              <button
                type="button"
                onClick={() => setMode('replace')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  mode === 'replace' ? 'bg-white text-[#0F172A] shadow-sm' : 'text-[#52606D]'
                }`}
              >
                استبدال القائمة
              </button>
            </div>

            {previewItems.length > 0 && (
              <span className="text-xs text-[#0F6A5F] font-medium tabular-nums">
                تم التعرف على {previewItems.length} منتج صالح
              </span>
            )}
          </div>

          <button
            type="button"
            disabled={busy || previewItems.length === 0}
            onClick={handleImportSubmit}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#0F6A5F] text-white text-sm font-medium hover:bg-[#0B554C] disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Upload className="w-4 h-4" />
            حفظ المنتجات المستوردة
          </button>
        </div>

        {previewItems.length > 0 && (
          <div className="border-t border-[#E2E8F0] pt-4">
            <div className="text-xs font-medium text-[#52606D] mb-2">معاينة أول 5 صفوف:</div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-right">
                <thead className="text-[#52606D] border-b border-[#E2E8F0]">
                  <tr>
                    <th className="py-2 px-3">الباركود</th>
                    <th className="py-2 px-3">الاسم</th>
                    <th className="py-2 px-3">العلامة</th>
                    <th className="py-2 px-3">الحجم</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {previewItems.slice(0, 5).map((item) => (
                    <tr key={item.id}>
                      <td className="py-2 px-3 font-mono tabular-nums">{item.id}</td>
                      <td className="py-2 px-3">{item.name}</td>
                      <td className="py-2 px-3 text-[#52606D]">{item.brand}</td>
                      <td className="py-2 px-3 text-[#52606D]">{item.size || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {/* Maintenance */}
      <section className="bg-white border border-[#E2E8F0] rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="text-base font-semibold text-[#0F172A]">إدارة الكتالوج والذاكرة المؤقتة</h3>
          <p className="text-sm text-[#52606D] mt-1">
            {IS_MOBILE_APP
              ? 'استعادة آخر قائمة رفعتها بوضع الاستبدال أو مسح الأسعار المحفوظة للبدء من جديد.'
              : 'استعادة قائمتك الأصلية المكونة من 601 منتج أو مسح الأسعار المحفوظة للبدء من جديد.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            disabled={busy}
            onClick={handleResetDefault}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#CBD5E1] text-sm font-medium text-[#334155] hover:bg-[#F8FAFC] disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-4 h-4" />
            استعادة القائمة الأصلية
          </button>

          <button
            type="button"
            disabled={busy || scrapedCount === 0}
            onClick={handleClearCache}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] text-sm font-medium text-[#B91C1C] hover:bg-[#FEE2E2] disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <Trash2 className="w-4 h-4" />
            حذف البيانات الأخيرة
          </button>
        </div>
      </section>
    </div>
  );
}
