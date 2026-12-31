export type StoreKey = 'daralamirat' | 'niceone' | 'nahdi' | 'careoutlet' | 'whites' | 'united' | 'lemon' | 'boots' | 'dawaa' | 'sephora' | 'amazon' | 'noon' | 'bader';
export const STORE_KEYS: StoreKey[] = ['daralamirat', 'niceone', 'nahdi', 'careoutlet', 'whites', 'united', 'lemon', 'boots', 'dawaa', 'sephora', 'amazon', 'noon', 'bader'];
/** These shops let no program in: the user opens their page himself and takes the price from it. New shops go last: saved changes keep a shop by its place. */
export const BY_HAND: StoreKey[] = ['dawaa', 'sephora', 'amazon', 'noon'];
export const STORES: Record<StoreKey, { name: string; color: string; letter: string; site: string }> = {
  daralamirat: { name: 'دار الأميرات', color: '#0D9488', letter: 'د', site: 'daralamirat.com.sa' },
  niceone: { name: 'نايس ون', color: '#1D4ED8', letter: 'ن', site: 'niceonesa.com' },
  nahdi: { name: 'النهدي', color: '#16A34A', letter: 'ه', site: 'nahdionline.com' },
  careoutlet: { name: 'كير أوت لت (العناية)', color: '#B45309', letter: 'أ', site: 'care-outlet.com' },
  whites: { name: 'وايتس', color: '#DB2777', letter: 'و', site: 'whites.sa' },
  united: { name: 'المتحدة', color: '#7C3AED', letter: 'م', site: 'unitedpharmacy.sa' },
  lemon: { name: 'ليمون', color: '#A16207', letter: 'ل', site: 'lemon.sa' },
  boots: { name: 'بوتس', color: '#1E3A8A', letter: 'ب', site: 'sa.boots.com' },
  dawaa: { name: 'الدواء', color: '#0E7490', letter: 'ص', site: 'al-dawaa.com' },
  sephora: { name: 'سيفورا', color: '#111827', letter: 'س', site: 'sephora.me' },
  amazon: { name: 'أمازون', color: '#C2410C', letter: 'ز', site: 'amazon.sa' },
  noon: { name: 'نون', color: '#854D0E', letter: 'و', site: 'noon.com' },
  bader: { name: 'بدر العالمية', color: '#9F1239', letter: 'ر', site: 'bader-intl.com' },
};

export interface ProductItem { /** barcode */ id: string; name: string; brand: string; category: string; size: string }

/** `barcode` is certain; `name_exact` was found by name and is as good as certain; `name_fuzzy` needs a look. */
export type MatchMethod = 'barcode' | 'name_exact' | 'name_fuzzy' | 'not_found' | 'error';
export interface StorePriceResult {
  store: StoreKey; found: boolean; price: number | null;
  /** before the discount */ originalPrice: number | null; discountPct: number | null;
  title: string | null; url: string | null; imageUrl: string | null; inStock: boolean | null;
  matchMethod: MatchMethod; confidence: number; engine: string; scrapedAt: string; error?: string;
  /** on top of the price, such as "buy 2 for 1" */ offer?: string;
  /** taken by hand too long ago to decide anything */ old?: boolean;
  /** the shop's search for the same item in the other way: by name when `url` asks by barcode */ other?: string;
}
export interface ProductPriceRecord {
  productId: string; stores: Partial<Record<StoreKey, StorePriceResult>>;
  lowestStore: StoreKey | null; lowestPrice: number | null; highestPrice: number | null; spread: number | null;
  availableCount: number; updatedAt: string;
}
export interface HistoryPoint { t: string; p: Partial<Record<StoreKey, number>> }
export interface PriceEvent { id: string; name: string; store: StoreKey; from: number; to: number; t: string }
export interface WatchEntry { id: string; name: string; target: number | null; since: string; startPrice: number | null }
