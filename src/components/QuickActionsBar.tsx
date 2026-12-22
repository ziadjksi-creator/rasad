import { useMemo, useRef, useState } from 'react';
import {
  Barcode,
  Download,
  FileSpreadsheet,
  ListPlus,
  Loader2,
  Play,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { IS_MOBILE_APP } from '../platform';
import { type ProductItem } from '../types';
import {
  downloadExcelTemplate,
  parseBarcodesText,
  parseCatalogSpreadsheet,
} from '../utils/exportCsv';

interface QuickActionsBarProps {
  hasData: boolean;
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

export function QuickActionsBar({
  hasData,
  onLookupSingleBarcode,
  onLookupBulkBarcodes,
  onUploadExcelAndStart,
  onClearRecentData,
  onNotify,
}: QuickActionsBarProps) {
  const [singleBarcode, setSingleBarcode] = useState('');
  const [singleLoading, setSingleLoading] = useState(false);

  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [bulkMode, setBulkMode] = useState<'merge' | 'replace'>('merge');
  const [bulkLoading, setBulkLoading] = useState(false);

  const [uploadMode, setUploadMode] = useState<'replace' | 'merge'>('replace');
  const [uploadLoading, setUploadLoading] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [lastUploadedName, setLastUploadedName] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [confirmClear, setConfirmClear] = useState(false);
  const [clearLoading, setClearLoading] = useState(false);

  const parsedBulk = useMemo(
    () => (bulkText.trim() ? parseBarcodesText(bulkText) : []),
    [bulkText]
  );

  const handleSingleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = singleBarcode
      .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
      .trim();
    if (!cleaned || cleaned.length < 4) {
      onNotify('يرجى إدخال باركود صالح (4 أرقام أو أحرف على الأقل)', 'err');
      return;
    }
    setSingleLoading(true);
    try {
      await onLookupSingleBarcode(cleaned);
      setSingleBarcode('');
    } finally {
      setSingleLoading(false);
    }
  };

  const handleBulkSubmit = async () => {
    if (parsedBulk.length === 0) {
      onNotify('لم يتم العثور على باركودات صالحة في النص المدخل', 'err');
      return;
    }
    setBulkLoading(true);
    try {
      await onLookupBulkBarcodes(parsedBulk, bulkMode);
      setBulkText('');
      setBulkOpen(false);
    } finally {
      setBulkLoading(false);
    }
  };

  const handleFileSelected = async (file: File | undefined) => {
    if (!file) return;
    setUploadLoading(true);
    try {
      const items = await parseCatalogSpreadsheet(file);
      if (items.length === 0) {
        onNotify('لم يتم العثور على باركودات صالحة داخل الملف. استخدم نموذج الرفع للتأكد من التنسيق.', 'err');
        return;
      }
      setLastUploadedName(file.name);
      await onUploadExcelAndStart(items, uploadMode, file.name);
    } catch {
      onNotify('تعذر قراءة ملف الإكسيل. تأكد أنه بصيغة .xlsx أو .xls أو .csv', 'err');
    } finally {
      setUploadLoading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleConfirmClear = async (clearCatalog: boolean) => {
    setClearLoading(true);
    try {
      await onClearRecentData(clearCatalog);
      setConfirmClear(false);
      setLastUploadedName(null);
    } finally {
      setClearLoading(false);
    }
  };

  return (
    <section className="bg-white border border-[#E2E8F0] rounded-xl p-4 space-y-4">
      {/* Row 1: Single Barcode Lookup + Excel Upload Field + Template + Delete Recent */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-3 items-stretch">
        {/* Single barcode search */}
        <form
          onSubmit={(e) => void handleSingleSubmit(e)}
          className="xl:col-span-4 flex items-center gap-2"
        >
          <div className="relative flex-1 min-w-0">
            <Barcode className="w-4 h-4 text-[#64748B] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              inputMode="text"
              value={singleBarcode}
              onChange={(e) => setSingleBarcode(e.target.value)}
              placeholder="باركود صنف واحد للبحث الفوري..."
              aria-label="باركود صنف واحد"
              className="w-full h-10 pr-10 pl-3 rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] text-sm font-mono text-[#0F172A] placeholder:font-sans placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#0F6A5F]/20 focus:border-[#0F6A5F] focus:bg-white"
            />
          </div>
          <button
            type="submit"
            disabled={singleLoading}
            className="h-10 inline-flex items-center gap-1.5 px-4 rounded-lg bg-[#0F6A5F] text-white text-xs font-medium hover:bg-[#0B554C] disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            {singleLoading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Search className="w-3.5 h-3.5" />
            )}
            بحث
          </button>
        </form>

        {/* Excel Upload field (auto-starts scraping immediately on upload) */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragActive(false);
            const f = e.dataTransfer.files?.[0];
            void handleFileSelected(f);
          }}
          className={`xl:col-span-4 flex items-center justify-between gap-2 px-3 h-10 rounded-lg border border-dashed transition-colors ${
            dragActive
              ? 'border-[#0F6A5F] bg-[#E8F3F1]'
              : 'border-[#94A3B8] bg-[#F8FAFC] hover:border-[#0F6A5F]'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept={IS_MOBILE_APP ? undefined : '.xlsx,.xls,.csv,.tsv'}
            onChange={(e) => void handleFileSelected(e.target.files?.[0])}
            className="hidden"
          />
          <button
            type="button"
            disabled={uploadLoading}
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-2 min-w-0 flex-1 text-right cursor-pointer disabled:opacity-50"
          >
            {uploadLoading ? (
              <Loader2 className="w-4 h-4 animate-spin text-[#0F6A5F] shrink-0" />
            ) : (
              <Upload className="w-4 h-4 text-[#0F6A5F] shrink-0" />
            )}
            <span className="text-xs font-medium text-[#0F172A] truncate">
              {uploadLoading
                ? 'جارٍ قراءة ملف الإكسيل...'
                : lastUploadedName
                  ? `تم رفع: ${lastUploadedName}`
                  : 'رفع إكسيل (.xlsx) وبدء الفحص تلقائياً'}
            </span>
          </button>

          <select
            aria-label="وضع رفع الإكسيل"
            value={uploadMode}
            onChange={(e) => setUploadMode(e.target.value as 'replace' | 'merge')}
            className="h-7 px-2 rounded border border-[#CBD5E1] bg-white text-[11px] text-[#334155] focus:outline-none focus:border-[#0F6A5F] shrink-0"
          >
            <option value="replace">استبدال</option>
            <option value="merge">دمج</option>
          </select>
        </div>

        {/* Utility Buttons: Download Template, Bulk Manual Barcodes, Delete Recent Data */}
        <div className="xl:col-span-4 flex flex-wrap xl:flex-nowrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => {
              downloadExcelTemplate();
              onNotify('تم تحميل نموذج الإكسيل (rasad-upload-template.xlsx)');
            }}
            className="h-10 inline-flex items-center gap-1.5 px-3 rounded-lg border border-[#CBD5E1] bg-white text-[#0F172A] text-xs font-medium hover:bg-[#F8FAFC] transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5 text-[#15803D]" />
            تحميل النموذج
          </button>

          <button
            type="button"
            onClick={() => setBulkOpen((v) => !v)}
            className={`h-10 inline-flex items-center gap-1.5 px-3 rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              bulkOpen
                ? 'border-[#0F6A5F] bg-[#E8F3F1] text-[#0F6A5F]'
                : 'border-[#CBD5E1] bg-white text-[#0F172A] hover:bg-[#F8FAFC]'
            }`}
          >
            <ListPlus className="w-3.5 h-3.5" />
            باركودات يدوي
          </button>

          {!confirmClear ? (
            <button
              type="button"
              disabled={!hasData}
              onClick={() => setConfirmClear(true)}
              className="h-10 inline-flex items-center gap-1.5 px-3 rounded-lg border border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C] text-xs font-medium hover:bg-[#FEE2E2] disabled:opacity-45 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
              حذف البيانات الأخيرة
            </button>
          ) : (
            <div className="flex items-center gap-1.5 bg-[#FEF2F2] border border-[#FECACA] rounded-lg px-2 h-10 shrink-0">
              <button
                type="button"
                disabled={clearLoading}
                onClick={() => void handleConfirmClear(false)}
                className="px-2 py-1 rounded bg-[#B91C1C] text-white text-[11px] font-medium hover:bg-[#991B1B] cursor-pointer whitespace-nowrap disabled:opacity-50"
              >
                حذف الأسعار
              </button>
              <button
                type="button"
                disabled={clearLoading}
                onClick={() => void handleConfirmClear(true)}
                className="px-2 py-1 rounded border border-[#FCA5A5] bg-white text-[#991B1B] text-[11px] font-medium hover:bg-[#FEE2E2] cursor-pointer whitespace-nowrap disabled:opacity-50"
              >
                حذف الكل
              </button>
              <button
                type="button"
                disabled={clearLoading}
                onClick={() => setConfirmClear(false)}
                className="px-1.5 py-1 text-[11px] text-[#52606D] hover:text-[#0F172A] cursor-pointer whitespace-nowrap"
              >
                إلغاء
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Expandable Row 2: Manual Bulk Barcodes Entry */}
      {bulkOpen && (
        <div className="pt-3 border-t border-[#E2E8F0] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-semibold text-[#0F172A] flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4 text-[#0F6A5F]" />
              <span>إدخال مجموعة باركودات يدوياً (باركود في كل سطر أو مفصولة بفاصلة أو مسافة)</span>
            </div>
            <span className="text-xs text-[#52606D] tabular-nums">
              {parsedBulk.length > 0 ? `تم رصد ${parsedBulk.length} باركود جاهز` : 'يدعم اللصق المباشر من Excel'}
            </span>
          </div>

          <textarea
            rows={4}
            value={bulkText}
            onChange={(e) => setBulkText(e.target.value)}
            placeholder={'3610340673801\n3610340670992\n6281006438828\nأو الصق باركود + مسافة Tab + اسم المنتج'}
            className="w-full rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] px-3.5 py-2.5 text-sm font-mono text-[#0F172A] placeholder:text-[#94A3B8] placeholder:font-sans focus:outline-none focus:ring-2 focus:ring-[#0F6A5F]/20 focus:border-[#0F6A5F] focus:bg-white"
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 bg-[#F1F5F9] p-1 rounded-lg">
              <button
                type="button"
                onClick={() => setBulkMode('merge')}
                className={`px-3 py-1 rounded-md text-xs font-medium cursor-pointer transition-colors whitespace-nowrap ${
                  bulkMode === 'merge' ? 'bg-white text-[#0F172A] shadow-sm' : 'text-[#52606D]'
                }`}
              >
                إضافة للقائمة الحالية
              </button>
              <button
                type="button"
                onClick={() => setBulkMode('replace')}
                className={`px-3 py-1 rounded-md text-xs font-medium cursor-pointer transition-colors whitespace-nowrap ${
                  bulkMode === 'replace' ? 'bg-white text-[#0F172A] shadow-sm' : 'text-[#52606D]'
                }`}
              >
                استبدال القائمة بالكامل
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setBulkOpen(false)}
                className="px-3.5 py-2 rounded-lg border border-[#CBD5E1] bg-white text-xs font-medium text-[#52606D] hover:bg-[#F8FAFC] cursor-pointer whitespace-nowrap"
              >
                إغلاق
              </button>
              <button
                type="button"
                disabled={bulkLoading || parsedBulk.length === 0}
                onClick={() => void handleBulkSubmit()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F6A5F] text-white text-xs font-medium hover:bg-[#0B554C] disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
              >
                {bulkLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Play className="w-3.5 h-3.5" />
                )}
                ابدأ فحص المجموعة ({parsedBulk.length})
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
