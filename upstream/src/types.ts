export type StoreKey = 'daralamirat' | 'niceone' | 'nahdi' | 'careoutlet' | 'dawaa' | 'whites' | 'united';

export type MatchMethod = 'barcode' | 'name_exact' | 'name_fuzzy' | 'not_found' | 'error';

export interface ProductItem {
  id: string; // EAN/barcode ("My ID")
  name: string;
  brand: string;
  category: string;
  size: string;
}

export interface StorePriceResult {
  store: StoreKey;
  found: boolean;
  price: number | null; // Current SAR selling price
  originalPrice: number | null; // Strikethrough price before discount
  discountPct: number | null;
  currency: 'SAR';
  title: string | null;
  url: string | null;
  imageUrl: string | null;
  inStock: boolean | null;
  stockQty: number | null; // Care Outlet exposes exact quantity
  matchMethod: MatchMethod;
  confidence: number; // 0..100
  engine: string;
  scrapedAt: string;
  error?: string;
}

export interface ProductPriceRecord {
  productId: string;
  stores: Record<StoreKey, StorePriceResult>;
  lowestStore: StoreKey | null;
  lowestPrice: number | null;
  highestPrice: number | null;
  spread: number | null; // highestPrice - lowestPrice
  availableCount: number;
  updatedAt: string;
}

export interface StoreMeta {
  key: StoreKey;
  nameAr: string;
  nameEn: string;
  domain: string;
  platform: string;
  engineLabel: string;
  githubRepos: { name: string; url: string; role: string }[];
  accentHex: string;
  searchTemplate: string;
}

export interface StoreTestResult {
  store: StoreKey;
  ok: boolean;
  status: number;
  latencyMs: number;
  sampleTitle: string | null;
  samplePrice: number | null;
  engineUsed: string;
  message: string;
}

export interface ScrapeJobSnapshot {
  running: boolean;
  autoScanEnabled: boolean;
  refreshIntervalMin: number; // 0 = off, 15 / 30 / 60
  nextAutoRefreshAt: string | null;
  total: number;
  completed: number;
  foundCount: number;
  startedAt: string | null;
  finishedAt: string | null;
  currentProductName: string | null;
  scrapedTotal: number;
  catalogTotal: number;
  ratePerMin: number;
  etaSeconds: number | null;
  storeHits: Record<StoreKey, number>;
  seq: number;
}

export const STORE_META: Record<StoreKey, StoreMeta> = {
  daralamirat: {
    key: 'daralamirat',
    nameAr: 'دار الأميرات',
    nameEn: 'Dar Al Amirat',
    domain: 'daralamirat.com.sa',
    platform: 'Salla Storefront',
    engineLabel: 'Cheerio + Salla DOM Parser',
    githubRepos: [
      { name: 'cheeriojs/cheerio', url: 'https://github.com/cheeriojs/cheerio', role: 'تحليل بطاقات المنتجات والأسعار في HTML' },
      { name: 'sindresorhus/p-limit', url: 'https://github.com/sindresorhus/p-limit', role: 'تنظيم التزامن وحماية الطلبات' },
    ],
    accentHex: '#0D9488',
    searchTemplate: 'https://daralamirat.com.sa/ar/search?q={q}',
  },
  niceone: {
    key: 'niceone',
    nameAr: 'نايس ون',
    nameEn: 'Nice One',
    domain: 'niceonesa.com',
    platform: 'Nuxt 3 SSR',
    engineLabel: 'Nuxt __NUXT_DATA__ + JSON-LD',
    githubRepos: [
      { name: 'Rich-Harris/devalue', url: 'https://github.com/Rich-Harris/devalue', role: 'فك ترميز بيانات Nuxt SSR واستخراج الباركود الفعلي' },
      { name: 'cheeriojs/cheerio', url: 'https://github.com/cheeriojs/cheerio', role: 'استخراج Schema.org JSON-LD' },
    ],
    accentHex: '#1D4ED8',
    searchTemplate: 'https://niceonesa.com/ar/search?q={q}',
  },
  nahdi: {
    key: 'nahdi',
    nameAr: 'النهدي',
    nameEn: 'Nahdi Online',
    domain: 'nahdionline.com',
    platform: 'Next.js + Magento / Algolia',
    engineLabel: 'Algolia Index Storefront Engine',
    githubRepos: [
      { name: 'algolia/algoliasearch-client-javascript', url: 'https://github.com/algolia/algoliasearch-client-javascript', role: 'استعلام مباشر من فهرس prod_ar_products' },
      { name: 'apify/crawlee', url: 'https://github.com/apify/crawlee', role: 'منهجية استكشاف الواجهات والنسخ الاحتياطي' },
    ],
    accentHex: '#047857',
    searchTemplate: 'https://www.nahdionline.com/ar-sa/search?q={q}',
  },
  careoutlet: {
    key: 'careoutlet',
    nameAr: 'أوت لت العناية',
    nameEn: 'Care Outlet',
    domain: 'care-outlet.com',
    platform: 'Zid Storefront',
    engineLabel: 'Cheerio + Zid Stock Extractor',
    githubRepos: [
      { name: 'cheeriojs/cheerio', url: 'https://github.com/cheeriojs/cheerio', role: 'تحليل بطاقات متجر زد واستخراج الكمية المتبقية' },
      { name: 'sindresorhus/p-limit', url: 'https://github.com/sindresorhus/p-limit', role: 'إدارة معدل السحب المتوازي' },
    ],
    accentHex: '#B45309',
    searchTemplate: 'https://care-outlet.com/products?q={q}',
  },
  dawaa: {
    key: 'dawaa', nameAr: 'الدواء', nameEn: 'Al-Dawaa', domain: 'al-dawaa.com', platform: 'Next.js + SAP Commerce',
    engineLabel: 'السعر يُكتب يدوياً من موقعهم', githubRepos: [], accentHex: '#0E7490', searchTemplate: 'https://www.al-dawaa.com/ar/search?q={q}',
  },
  whites: {
    key: 'whites', nameAr: 'وايتس', nameEn: 'Whites', domain: 'whites.sa', platform: 'Next.js + Akinon',
    engineLabel: 'بحث بالباركود', githubRepos: [], accentHex: '#DB2777', searchTemplate: 'https://www.whites.sa/ar-sa/list/?search_text={q}',
  },
  united: {
    key: 'united', nameAr: 'المتحدة', nameEn: 'United Pharmacy', domain: 'unitedpharmacy.sa', platform: 'Magento + Algolia',
    engineLabel: 'بحث بأكثر من اسم مؤكد', githubRepos: [], accentHex: '#7C3AED', searchTemplate: 'https://unitedpharmacy.sa/ar/catalogsearch/result/?q={q}',
  },
};

export const STORE_KEYS: StoreKey[] = ['daralamirat', 'niceone', 'nahdi', 'careoutlet', 'dawaa', 'whites', 'united'];
