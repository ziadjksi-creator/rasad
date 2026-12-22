/**
 * Arabic / English product normalization, query generation, and match scoring
 * so barcode fallbacks still match the exact product, type, and bottle size.
 */

export interface NormalizedProductInfo {
  original: string;
  normalized: string;
  tokens: string[];
  sizeMl: number | null;
  type: 'shampoo' | 'conditioner' | 'spray' | 'cream' | 'oil' | 'treatment' | 'wash' | 'other';
  brandKey: string;
}

const ARABIC_DIACRITICS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g;

const SYNONYMS: Array<[RegExp, string]> = [
  [/إلفيف|ايلفيف|الفيف|ايفليف|اليفيف|elvive|elseve/gi, ' elvive '],
  [/لوريال|l['’\- ]?oreal/gi, ' loreal '],
  [/جلايكوليك|جليكوليك|جلايكو|جليكو|glycolic/gi, ' glycolic '],
  [/غلوس|جلوس|gloss/gi, ' gloss '],
  [/غارنييه|جارنييه|غارنيه|جارنيه|غارانييه|غارنيية|garnier/gi, ' garnier '],
  [/ألترا\s*دوكس|الترا\s*دوكس|اولترا\s*دوكس|الترادوكس|ألترا\s*دو|الترا\s*دو|ultra\s*doux|ultra\s*de|ultra\s*dough/gi, ' ultradoux '],
  [/هيالورونيك|هيالورنيك|هيالورون|hyaluronic|hyaluron/gi, ' hyaluron '],
  [/ساليسيليك|ساليسليك|سالسليك|salicylic/gi, ' salicylic '],
  [/نياسيناميد|نياسين|niacinamide/gi, ' niacinamide '],
  [/سيراميد|ceramides?/gi, ' ceramide '],
  [/سيرافي|cerave/gi, ' cerave '],
  [/لاروش\s*بوزيه|لاروش|la\s*roche/gi, ' laroche '],
  [/بيوديرما|bioderma/gi, ' bioderma '],
  [/يوسيرين|eucerin/gi, ' eucerin '],
  [/سيتافيل|cetaphil/gi, ' cetaphil '],
  [/نيوتروجينا|neutrogena/gi, ' neutrogena '],
  [/ذا\s*اورديناري|اورديناري|the\s*ordinary/gi, ' ordinary '],
  [/كوزركس|cosrx/gi, ' cosrx '],
  [/انوا|anua/gi, ' anua '],
  [/غسول|منظف|cleanser|facial\s*wash|face\s*wash/gi, ' cleanser '],
  [/مقشر|exfoliat\w*/gi, ' exfoliate '],
  [/تنعيم|لتنعيم|smoothing/gi, ' smoothing '],
  [/العيوب|عيوب|بثور|حب\s*الشباب|blemish\w*|acne/gi, ' blemish '],
  [/التحكم|تحكم|control/gi, ' control '],
  [/رغوي|foaming/gi, ' foaming '],
  [/الوجه|وجه|للوجه|facial|face/gi, ' face '],
  [/البشرة|للبشرة|بشرة|بشره|skin/gi, ' skin '],
  [/لوشن|lotion/gi, ' lotion '],
  [/كولاجين|collagen/gi, ' collagen '],
  [/ليفتر|lifter/gi, ' lifter '],
  [/صن\s*سيلك|صنصيلك|صانسيلك|صنسيلك|sunsilk/gi, ' sunsilk '],
  [/هيربل|هربل|هيربال|هريل|herbal/gi, ' herbal '],
  [/إيسنسز|ايسنسز|ايسنسيز|ايسينس|essences/gi, ' essences '],
  [/هيد\s*(?:&|اند|ان|)?\s*شولدرز|head\s*(?:&|and|\s)+\s*shoulders/gi, ' headshoulders '],
  [/بانتين|pantene/gi, ' pantene '],
  [/تريسمي|ترسيمي|تريسيمي|tresemm[eé]/gi, ' tresemme '],
  [/فاتيكا|vatika/gi, ' vatika '],
  [/دابر|dabur/gi, ' dabur '],
  [/دوف|dove/gi, ' dove '],
  [/(?:^|[\s\-\/])(?:كلير|clear)(?=$|[\s\-\/])/gi, ' clear '],
  [/كريم\s*سيلك|كريم\s*سلك|cream\s*silk/gi, ' creamsilk '],
  [/ارغان|أرغان|أرقان|ارقان|ارجان|أرجان|argan/gi, ' argan '],
  [/افوكادو|أفوكادو|الافوكادو|الافاكادو|الافكادو|avocado/gi, ' avocado '],
  [/شيا|shea/gi, ' shea '],
  [/كيراتين|كرياتين|كراتين|keratin/gi, ' keratin '],
  [/بيوتين|بيوتن|biotin/gi, ' biotin '],
  [/منثول|menthol/gi, ' menthol '],
  [/فحم|charcoal/gi, ' charcoal '],
  [/عسل|honey/gi, ' honey '],
  [/لوز|almond/gi, ' almond '],
  [/زيتون|olive/gi, ' olive '],
  [/صبار|الوفيرا|aloe/gi, ' aloe '],
  [/بامبو|bamboo/gi, ' bamboo '],
  [/جوز\s*الهند|coconut/gi, ' coconut '],
  [/أرز|الأرز|الرز|رز|rice/gi, ' rice '],
  [/قهوة|coffee/gi, ' coffee '],
  [/فراولة|فرولة|strawberry/gi, ' strawberry '],
  [/نعناع|mint/gi, ' mint '],
  [/ليمون|lemon/gi, ' lemon '],
  [/تفاح|apple/gi, ' apple '],
  [/مورينغا|مورينجا|المورينغا|المروينجا|moringa/gi, ' moringa '],
  [/عنب|grape/gi, ' grape '],
  [/حبة\s*البركة|الحبة\s*السوداء|black\s*seed/gi, ' blackseed '],
  [/فيتامينو|vitamino/gi, ' vitamino '],
  [/ابسوليت|ابسولت|absolut/gi, ' absolut '],
  [/سلفر|سيلفر|silver/gi, ' silver '],
  [/برولونغر|برولو|pro\s*longer/gi, ' prolonger '],
  [/بلوندي|بلونديفاير|blondifier/gi, ' blondifier '],
  [/ماتريكس|matrix/gi, ' matrix '],
  [/خروع|castor/gi, ' castor '],
  [/قشرة|القشرة|dandruff/gi, ' dandruff '],
  [/تساقط|hair\s*fall/gi, ' fall '],
  [/تالف|damage|repair/gi, ' repair '],
  [/مصبوغ|لون|color|colour/gi, ' color '],
  [/كيرلي|مجعد|curly|curls/gi, ' curly '],
  [/انسيابي|ناعم|smooth|sleek/gi, ' smooth '],
  [/كثيف|كثافة|volume|thick/gi, ' volume '],
  [/ترطيب|مرطب|hydrat|moistur/gi, ' hydra '],
  [/لاميلار|lamellar/gi, ' lamellar '],
];

const STOP_WORDS = new Set([
  'شعر', 'للشعر', 'من', 'في', 'مع', 'على', 'الي', 'إلى', 'عن', 'او', 'أو', 'و', 'ال',
  'مل', 'ملي', 'ml', 'جم', 'جرام', 'لتر', 'l', 'g', 'gm', 'باريس', 'paris', 'برو', 'pro',
  'شامبو', 'بلسم', 'shampoo', 'conditioner', 'balm', 'cream', 'كريم', 'زيت', 'بخاخ',
  'خلاصة', 'بخلاصة', 'بزيت', 'بحمض', 'رائحة', 'برائحة', 'ضد', 'حماية', 'للحماية',
  'عناية', 'للعناية', 'تركيبة', 'جديد', 'عرض', 'خاص', 'عبوة', 'قطعة', 'ك',
  'the', 'for', 'and', 'with', 'hair', 'new', 'of', 'to', 'by', 'in', 'pack',
  'فائق', 'اللمعان', 'الباهت', 'لتلميع', 'للرجال', 'رجال', 'نساء', 'سيدات', 'اطفال', 'أطفال',
]);

export function normalizeArabicText(input: string): string {
  return (input || '')
    .replace(ARABIC_DIACRITICS, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[^\p{L}\p{N}\s.]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function extractSizeMl(text: string): number | null {
  const s = normalizeArabicText(text);
  // Check liters like "1.15 لتر" or "1.5l"
  const literMatch = s.match(/(\d+(?:\.\d+)?)\s*(?:لتر|liter|litre|l)\b/i);
  if (literMatch) {
    const val = parseFloat(literMatch[1]);
    if (val > 0 && val <= 5) return Math.round(val * 1000);
  }
  // Check ml like "400مل" or "400 ml" or "ml 400" (use Unicode-safe lookahead instead of \b for Arabic)
  const mlMatch =
    s.match(/(\d{2,4})\s*(?:مل|ملي|ml)(?!\p{L})/iu) ||
    s.match(/(?<!\p{L})(?:مل|ملي|ml)\s*(\d{2,4})/iu) ||
    s.match(/(?:24|12|6|48)\s*[x*×]\s*(\d{2,4})/i) ||
    s.match(/(\d{2,4})\s*[x*×]\s*(?:24|12|6|48)/i);
  if (mlMatch) {
    const val = parseInt(mlMatch[1], 10);
    if (val >= 15 && val <= 2000) return val;
  }
  // Common standalone bottle sizes
  const bare = s.match(/\b(1500|1000|900|828|750|700|600|590|540|500|473|425|400|390|375|360|350|340|330|320|300|270|200|190|180|170|150|145)\b/);
  if (bare) return parseInt(bare[1], 10);
  return null;
}

export function detectProductType(text: string): NormalizedProductInfo['type'] {
  const s = normalizeArabicText(text);
  if (/شامبو.*بلسم|بلسم.*شامبو|2\s*[*فيx]\s*1/.test(s)) return 'shampoo';
  if (/مثبت\s*شعر|سبراي\s*مثبت|hairspray|hair\s*spray|ايلنت|elnett/.test(s)) return 'spray';
  if (/صبغه|صبغة|dye|color\s*cream|excellence/.test(s)) return 'other';
  if (/بخاخ|سبراي|spray|سيروم\s*بخاخ/.test(s)) return 'spray';
  if (/شامبو|shampoo/.test(s)) return 'shampoo';
  if (/بلسم|conditioner|balm|كونديشنر|س\s*كوند/.test(s)) return 'conditioner';
  if (/سيروم|serum/.test(s)) return 'treatment';
  if (/كريم|cream|leave.?in|ليف.?ان|ليف\s*ان/.test(s)) return 'cream';
  if (/معالج|ماسك|mask|treatment|لاميلار/.test(s)) return 'treatment';
  if (/زيت\s*شعر|حمام\s*زيت|hair\s*oil|\boil\b/.test(s)) return 'oil';
  if (/غسول|cleanser|face\s*wash|facial\s*wash/i.test(s)) return 'wash';
  if (/لوشن|lotion/i.test(s)) return 'cream';
  return 'other';
}

export function analyzeProduct(text: string): NormalizedProductInfo {
  const norm = normalizeArabicText(text);
  let canonical = norm;
  for (const [re, rep] of SYNONYMS) {
    canonical = canonical.replace(re, rep);
  }
  canonical = canonical.replace(/\s+/g, ' ').trim();

  const sizeMl = extractSizeMl(text);
  const type = detectProductType(text);

  const tokens = canonical
    .split(' ')
    .map((t) => t.replace(/^\.+|\.+$/g, '').trim())
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t) && !/^\d+(?:مل|ملي|ml|جم|جرام|g|لتر|l)?$/i.test(t) && !/^(?:لل|ال|في|من|مع|عن)$/.test(t));

  const uniqueTokens = Array.from(new Set(tokens));

  const knownBrands = [
    'loreal', 'garnier', 'herbal', 'sunsilk', 'dove', 'headshoulders',
    'pantene', 'clear', 'tresemme', 'vatika', 'creamsilk', 'matrix',
    'cerave', 'laroche', 'bioderma', 'eucerin', 'cetaphil', 'neutrogena',
    'ordinary', 'cosrx', 'anua',
  ];
  const brandKey =
    knownBrands.find((b) => new RegExp(`\\b${b}\\b`).test(canonical)) || '';

  return {
    original: text,
    normalized: canonical,
    tokens: uniqueTokens,
    sizeMl,
    type,
    brandKey,
  };
}

/**
 * Compute match confidence (0..100) between catalog product and scraped candidate.
 */
export function scoreCandidate(
  target: NormalizedProductInfo,
  candidateTitle: string,
  candidateBarcode?: string | null,
  targetBarcode?: string
): { score: number; exactBarcode: boolean } {
  if (candidateBarcode && targetBarcode) {
    const cb = candidateBarcode.replace(/\D/g, '');
    const tb = targetBarcode.replace(/\D/g, '');
    if (cb.length >= 8 && cb === tb) {
      return { score: 100, exactBarcode: true };
    }
  }

  const cand = analyzeProduct(candidateTitle);
  let score = 0;

  // Brand match is mandatory for reliable non-barcode matching
  if (target.brandKey) {
    if (cand.brandKey === target.brandKey) {
      score += 30;
    } else if (cand.brandKey && cand.brandKey !== target.brandKey) {
      score -= 60; // Clearly different known brand
    } else {
      // Candidate does not mention the target brand at all (e.g., Aussie, Embrace, EO, GB Organic)
      // Allow sub-lines like Elvive (L'Oreal) or Ultra Doux (Garnier) only when the sub-line itself matches
      const hasSubline =
        (target.brandKey === 'loreal' && /\belvive\b|\belseve\b|\bmatrix\b/.test(cand.normalized)) ||
        (target.brandKey === 'garnier' && /\bultradoux\b/.test(cand.normalized));
      if (hasSubline) {
        score += 18;
      } else {
        score -= 45;
      }
    }
  }

  // Product type match (never confuse shampoo with conditioner, serum, or hairspray!)
  if (target.type !== 'other' && cand.type !== 'other') {
    if (target.type === cand.type) {
      score += 20;
    } else {
      score -= 40;
    }
  } else if (target.type !== 'other' && cand.type === 'other') {
    score -= 12;
  }

  // Bottle size match (400ml vs 600ml is a different SKU!)
  if (target.sizeMl && cand.sizeMl) {
    const diff = Math.abs(target.sizeMl - cand.sizeMl);
    if (diff === 0) {
      score += 22;
    } else if (diff <= 25) {
      score += 10; // e.g. 340ml vs 350ml or 375ml vs 390ml
    } else {
      score -= 30; // clearly wrong size
    }
  }

  // Token overlap (key product line ingredients/names)
  const targetFeatureTokens = target.tokens.filter((t) => t !== target.brandKey);
  if (targetFeatureTokens.length > 0) {
    let matched = 0;
    for (const tk of targetFeatureTokens) {
      if (cand.tokens.includes(tk) || cand.normalized.includes(tk)) {
        matched += 1;
      }
    }
    score += Math.round((matched / targetFeatureTokens.length) * 35);
  }

  // Penalize retail bundles/multi-packs (ignore wholesale carton notation like ك*12 or 24*350مل)
  const targetIsRetailBundle = /عرض|مجانا|\+\s*بلسم|2\s*[*في×x]\s*1|مجموعة|طقم/.test(target.original);
  const candIsPack = /\+\s*بلسم|مجموعة|عرض|\b2\s*(?:حبة|قطعة|عبوة)|قطعتين|حبتين|bundle|\bduo\b|\btrio\b/i.test(candidateTitle);
  if (!targetIsRetailBundle && candIsPack) {
    score -= 24;
  }

  return { score: Math.max(0, Math.min(99, score)), exactBarcode: false };
}

/**
 * Measure overlap of distinctive product feature tokens (excluding brand/generic words)
 * to prevent matching distinct SKUs from the same brand & size (e.g. CeraVe SA Smoothing vs Blemish Control).
 */
export function measureFeatureOverlap(
  target: NormalizedProductInfo,
  candidateText: string
): { hits: number; total: number; ratio: number } {
  const cand = analyzeProduct(candidateText);
  const genericWords = new Set([
    target.brandKey,
    'elvive', 'elseve', 'ultradoux', 'essences', 'paris', 'professionnel',
    'sulfate', 'free', 'dull', 'dry', 'soft', 'shine', 'smooth', 'daily',
    'normal', 'men', 'women', 'dar', 'amirat', 'extra', 'skin', 'face',
    'cleanser', 'shampoo', 'conditioner', 'spray', 'cream', 'oil', 'wash',
  ]);
  const features = target.tokens.filter((t) => t && !genericWords.has(t));
  if (features.length === 0) return { hits: 1, total: 1, ratio: 1 };
  let hits = 0;
  for (const tk of features) {
    if (cand.tokens.includes(tk) || cand.normalized.includes(tk)) hits += 1;
  }
  return { hits, total: features.length, ratio: hits / features.length };
}

/**
 * Clean noisy wholesale carton descriptions like "ك*24" or "24*350مل" into clean search queries.
 */
export function buildSearchQueries(name: string): string[] {
  const cleaned = name
    .replace(/ك\s*[*×x]\s*\d+/gi, ' ')
    .replace(/\b\d+\s*[*×x]\s*(?=\d{2,4})/gi, ' ')
    .replace(/\b1\s*[*×x]\s*\d+\s*[*×x]\s*/gi, ' ')
    .replace(/شامبو\s+شعر|بلسم\s+شعر/gi, (m) => m.split(/\s+/)[0])
    .replace(/\s+/g, ' ')
    .trim();

  // Fix common colloquial Arabic spellings for Saudi retail search engines
  const smart = cleaned
    .replace(/جليكو\s*جلوس/gi, 'جليكوليك جلوس')
    .replace(/جلايكو\s*جلوس/gi, 'جليكوليك جلوس')
    .replace(/غارانييه|غارنيه|جارنيير/gi, 'غارنييه')
    .replace(/الترادوكس/gi, 'الترا دوكس')
    .replace(/صنصيلك/gi, 'صانسيلك')
    .replace(/هيداند\s*شولدرز/gi, 'هيد اند شولدرز')
    .replace(/هريل\s*ايسنسز/gi, 'هيربل ايسنسز')
    .replace(/الال?في[فڤ]/gi, 'إلفيف')
    .replace(/الارجينين/gi, 'أرجينين')
    .replace(/لااسطورى/gi, 'الاسطوري')
    .replace(/الفرولة/gi, 'الفراولة')
    .replace(/المروينجا/gi, 'المورينجا');

  const queries: string[] = [];
  if (smart) queries.push(smart);

  // Shorter query: first 5 meaningful tokens + size
  const tokens = smart.split(/\s+/).filter((t) => t.length >= 2);
  if (tokens.length > 5) {
    const size = extractSizeMl(name);
    const shortQ = tokens.slice(0, 4).join(' ') + (size ? ` ${size}` : '');
    if (!queries.includes(shortQ)) queries.push(shortQ);
  }

  return queries.slice(0, 2);
}
