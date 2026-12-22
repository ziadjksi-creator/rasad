import { useState } from 'react';
import { CheckCircle2, ExternalLink, Loader2, Play, XCircle } from 'lucide-react';
import { type ScrapeJobSnapshot, STORE_KEYS, STORE_META, type StoreTestResult } from '../types';
import { formatSar } from '../utils/exportCsv';

interface EnginesViewProps {
  concurrency: number;
  batch: ScrapeJobSnapshot;
  onConcurrencyChange: (n: number) => void;
  onRefreshIntervalChange: (minutes: number) => Promise<void>;
}

const GITHUB_STACK = [
  {
    name: 'cheeriojs/cheerio',
    url: 'https://github.com/cheeriojs/cheerio',
    category: 'تحليل HTML السريع',
    usedIn: 'دار الأميرات (Salla) وأوت لت العناية (Zid) و JSON-LD لنايس ون',
    description: 'المكتبة الأولى في منظومة Node.js لتحليل صفحات المتاجر الإلكترونية بسرعة عالية دون الحاجة لمتصفح ثقيل.',
  },
  {
    name: 'Rich-Harris/devalue',
    url: 'https://github.com/Rich-Harris/devalue',
    category: 'فك بيانات SSR',
    usedIn: 'نايس ون (Nuxt 3 __NUXT_DATA__)',
    description: 'تعتمد نايس ون على Nuxt 3 الذي يخفي الباركود الفعلي (EAN-13) والخصومات داخل مصفوفة SSR مفكوكة الترميز.',
  },
  {
    name: 'algolia/algoliasearch-client-javascript',
    url: 'https://github.com/algolia/algoliasearch-client-javascript',
    category: 'محرك البحث المفهرس',
    usedIn: 'النهدي (prod_ar_products)',
    description: 'استكشاف ديناميكي لإعدادات البحث العلنية من المتجر ثم استعلام مباشر سريع مع مطابقة الحجم ونوع المنتج.',
  },
  {
    name: 'sindresorhus/p-limit',
    url: 'https://github.com/sindresorhus/p-limit',
    category: 'إدارة التزامن',
    usedIn: 'طابور الفحص الجماعي لجميع المتاجر',
    description: 'التحكم الدقيق بعدد الطلبات المتزامنة لحماية السيرفر وتفادي حظر معدل الطلبات من Cloudflare و CloudFront.',
  },
  {
    name: 'apify/crawlee',
    url: 'https://github.com/apify/crawlee',
    category: 'مرجع هندسة السحب',
    usedIn: 'طبقة الحماية والتنقل واستعادة المحاولات',
    description: 'المعمارية المرجعية لتصميم المحولات المستقلة لكل متجر، مع ترويسات متصفح واقعية ومطابقة ذكية بالعربية والإنجليزية.',
  },
];

export function EnginesView({
  concurrency,
  batch,
  onConcurrencyChange,
  onRefreshIntervalChange,
}: EnginesViewProps) {
  const [testing, setTesting] = useState(false);
  const [results, setResults] = useState<StoreTestResult[] | null>(null);
  const [testedAt, setTestedAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleRunTest = async () => {
    setTesting(true);
    setError(null);
    try {
      const res = await fetch('/api/stores/test', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'فشل اختبار الاتصال');
      setResults(data.results);
      setTestedAt(data.testedAt);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر الاتصال بالخادم');
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header row */}
      <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-[#0F172A]">محركات السحب والاتصال المباشر</h2>
          <p className="text-sm text-[#52606D] mt-1">
            اختبر استجابة المتاجر الأربعة لحظياً وتحكم بسرعة الفحص التلقائي ودورة التحديث الدوري للكتالوج بالكامل.
          </p>
        </div>

        <button
          type="button"
          disabled={testing}
          onClick={handleRunTest}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#0F6A5F] text-white text-sm font-medium hover:bg-[#0B554C] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {testing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
          {testing ? 'جارٍ اختبار المتاجر...' : 'اختبار الاتصال المباشر'}
        </button>
      </div>

      {error && (
        <div className="bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] rounded-xl px-5 py-3.5 text-sm">
          {error}
        </div>
      )}

      {/* Performance & Auto-Refresh controls */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="bg-white border border-[#E2E8F0] rounded-xl p-6">
          <h3 className="text-base font-semibold text-[#0F172A]">سرعة التزامن في الفحص</h3>
          <p className="text-xs text-[#52606D] mt-1 mb-4">
            يعمل مع ذاكرة مؤقتة ذكية للبحث لتسريع سحب المتغيرات والأحجام المتشابهة دون تكرار الطلبات.
          </p>
          <div className="flex items-center gap-1 bg-[#F1F5F9] p-1 rounded-lg w-fit">
            {[4, 6, 8, 10].map((val) => (
              <button
                key={val}
                type="button"
                onClick={() => onConcurrencyChange(val)}
                className={`px-4 py-1.5 rounded-md text-sm font-mono tabular-nums font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  concurrency === val
                    ? 'bg-white text-[#0F172A] shadow-sm'
                    : 'text-[#52606D] hover:text-[#0F172A]'
                }`}
              >
                {val}x
              </button>
            ))}
          </div>
        </section>

        <section className="bg-white border border-[#E2E8F0] rounded-xl p-6">
          <h3 className="text-base font-semibold text-[#0F172A]">التحديث التلقائي الدوري</h3>
          <p className="text-xs text-[#52606D] mt-1 mb-4">
            بعد اكتمال الفحص الأولي يعيد الخادم تحديث كامل الكتالوج تلقائياً حسب الفترة المختارة.
          </p>
          <div className="flex flex-wrap items-center gap-1 bg-[#F1F5F9] p-1 rounded-lg w-fit">
            {[
              [0, 'مغلق'],
              [15, 'كل 15 د'],
              [30, 'كل 30 د'],
              [60, 'كل ساعة'],
            ].map(([min, label]) => (
              <button
                key={String(min)}
                type="button"
                onClick={() => void onRefreshIntervalChange(Number(min))}
                className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  batch.refreshIntervalMin === min
                    ? 'bg-white text-[#0F172A] shadow-sm'
                    : 'text-[#52606D] hover:text-[#0F172A]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          {batch.nextAutoRefreshAt && (
            <div className="text-xs text-[#52606D] mt-2.5 tabular-nums">
              التحديث التلقائي القادم: {new Date(batch.nextAutoRefreshAt).toLocaleTimeString('ar-SA')}
            </div>
          )}
        </section>
      </div>

      {/* Store adapters matrix */}
      <section className="bg-white border border-[#E2E8F0] rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-semibold text-[#0F172A]">محولات المتاجر السعودية (4 متاجر)</h3>
          {testedAt && (
            <span className="text-xs text-[#52606D]">
              آخر اختبار: {new Date(testedAt).toLocaleTimeString('ar-SA')}
            </span>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-right">
            <thead className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-xs font-medium text-[#52606D]">
              <tr>
                <th className="py-3 px-6">المتجر</th>
                <th className="py-3 px-4">المنصة التقنية</th>
                <th className="py-3 px-4">الأصناف المكتشفة</th>
                <th className="py-3 px-4">حالة الاختبار</th>
                <th className="py-3 px-4">زمن الاستجابة</th>
                <th className="py-3 px-6">نتيجة العينة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {STORE_KEYS.map((key) => {
                const meta = STORE_META[key];
                const tr = results?.find((r) => r.store === key);
                const hits = batch.storeHits?.[key] ?? 0;
                return (
                  <tr key={key} className="hover:bg-[#F8FAFC] transition-colors">
                    <td className="py-4 px-6">
                      <div className="font-semibold text-[#0F172A]">{meta.nameAr}</div>
                      <div className="text-xs font-mono text-[#52606D] mt-0.5">{meta.domain}</div>
                    </td>
                    <td className="py-4 px-4 text-[#334155] whitespace-nowrap">
                      <div>{meta.platform}</div>
                      <div className="text-xs text-[#64748B]">{meta.engineLabel}</div>
                    </td>
                    <td className="py-4 px-4 font-mono tabular-nums text-[#0F172A] whitespace-nowrap">
                      {hits} <span className="text-xs text-[#94A3B8]">/ {batch.scrapedTotal}</span>
                    </td>
                    <td className="py-4 px-4 whitespace-nowrap">
                      {testing ? (
                        <span className="inline-flex items-center gap-1.5 text-xs text-[#52606D]">
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          جارٍ الفحص
                        </span>
                      ) : tr ? (
                        tr.ok ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#15803D]">
                            <CheckCircle2 className="w-4 h-4" />
                            متصل (HTTP {tr.status})
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#B91C1C]">
                            <XCircle className="w-4 h-4" />
                            فشل (HTTP {tr.status})
                          </span>
                        )
                      ) : (
                        <span className="text-xs text-[#94A3B8]">بانتظار الاختبار</span>
                      )}
                    </td>
                    <td className="py-4 px-4 font-mono tabular-nums text-xs text-[#334155] whitespace-nowrap">
                      {tr ? `${tr.latencyMs} ms` : '—'}
                    </td>
                    <td className="py-4 px-6 text-xs text-[#334155]">
                      {tr ? (
                        <div>
                          {tr.samplePrice !== null && (
                            <span className="font-mono font-semibold text-[#0F6A5F] tabular-nums ml-2">
                              {formatSar(tr.samplePrice)} ر.س
                            </span>
                          )}
                          <span className="text-[#52606D]">{tr.sampleTitle || tr.message}</span>
                        </div>
                      ) : (
                        <span className="text-[#94A3B8]">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Open-source GitHub repositories */}
      <section className="bg-white border border-[#E2E8F0] rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E2E8F0]">
          <h3 className="text-base font-semibold text-[#0F172A]">مستودعات ومشاريع GitHub المعتمدة في المنصة</h3>
        </div>
        <div className="divide-y divide-[#E2E8F0]">
          {GITHUB_STACK.map((repo) => (
            <div key={repo.name} className="px-6 py-4 flex flex-col md:flex-row md:items-center justify-between gap-3 hover:bg-[#F8FAFC] transition-colors">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={repo.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-mono text-sm font-semibold text-[#0F6A5F] hover:underline inline-flex items-center gap-1"
                  >
                    {repo.name}
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                  <span className="text-xs text-[#52606D]">· {repo.category}</span>
                </div>
                <p className="text-sm text-[#334155] mt-1">{repo.description}</p>
              </div>
              <div className="text-xs text-[#52606D] md:text-left shrink-0">{repo.usedIn}</div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
