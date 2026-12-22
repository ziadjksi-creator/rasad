/**
 * Strict variant check. Runs on top of whatever matcher the AI Studio project ships and can only
 * lower its score: same brand + type + size is not proof that it is the same product.
 */

interface NormalizedProductInfo {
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
  [/لوريال|l['’]?oreal/gi, ' loreal '],
  [/جلايكوليك|جليكوليك|جلايكو|جليكو|glycolic/gi, ' glycolic '],
  [/غلوس|جلوس|gloss/gi, ' gloss '],
  [/غارنييه|جارنييه|غارنيه|جارنيه|غارانييه|غارنيية|garnier/gi, ' garnier '],
  [/ألترا\s*دوكس|الترا\s*دوكس|اولترا\s*دوكس|الترادوكس|ألترا\s*دو|الترا\s*دو|ultra\s*doux|ultra\s*de|ultra\s*dough/gi, ' ultradoux '],
  [/هيالورونيك|هيالورنيك|هيالورون|hyaluronic|hyaluron/gi, ' hyaluron '],
  [/ساليسيليك|salicylic/gi, ' salicylic '],
  [/كولاجين|collagen/gi, ' collagen '],
  [/ليفتر|lifter/gi, ' lifter '],
  [/صن\s*سيلك|صنصيلك|صانسيلك|صنسيلك|sunsilk/gi, ' sunsilk '],
  [/هيربل|هربل|هيربال|هريل|herbal/gi, ' herbal '],
  [/إيسنسز|ايسنسز|ايسنسيز|ايسينس|essences/gi, ' essences '],
  [/هيد\s*(?:&|اند|ان|)?\s*شولدرز|head\s*(?:&|and)?\s*shoulders/gi, ' headshoulders '],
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
  [/نياسيناميد|نياسين|niacinamide/gi, ' niacinamide '],
  [/ريتينول|retinol/gi, ' retinol '],
  [/العيوب|عيوب|بثور|حب\s*الشباب|blemish\w*|acne/gi, ' blemish '],
  [/تنعيم|لتنعيم|smoothing/gi, ' smoothing '],
  [/رغوي|foaming/gi, ' foaming '],
  [/موز|banana/gi, ' banana '],
  [/بابايا|papaya/gi, ' papaya '],
  [/جوجوبا|jojoba/gi, ' jojoba '],
  [/كركديه|hibiscus/gi, ' hibiscus '],
  [/حناء|henna/gi, ' henna '],
  [/زبادي|yogh?urt/gi, ' yogurt '],
  [/سيراميد|ceramide/gi, ' ceramide '],
  [/ارجينين|ارجنين|arginine/gi, ' arginine '],
  [/رمان|pomegranate/gi, ' pomegranate '],
  [/لافندر|خزامي|lavender/gi, ' lavender '],
  [/اناناس|pineapple/gi, ' pineapple '],
  [/مشمش|apricot/gi, ' apricot '],
  [/بابونج|chamomile/gi, ' chamomile '],
  [/(?:^|\s)(?:ال|ب|بال)?(?:ثوم)(?=\s|$)|garlic/gi, ' garlic '],
  [/(?:^|\s)(?:ال|ب|بال)?(?:بصل)(?=\s|$)|onion/gi, ' onion '],
  [/جرجير|arugula/gi, ' arugula '],
  [/روزمار\p{L}*|اكليل\s*الجبل|rosemary/giu, ' rosemary '],
  [/(?:^|\s)(?:ال|ب|بال)?(?:ورد|ورده)(?=\s|$)|(?:^|\s)rose(?=\s|$)/gi, ' rose '],
  [/حرير\p{L}*|(?<![a-z])silk/giu, ' silk '],
  [/بوتانكس|بوتانيكس|بوتنكس|botanix|botanique/gi, ' botanix '],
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

function normalizeArabicText(input: string): string {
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

function extractSizeMl(text: string): number | null {
  const s = normalizeArabicText(text);
  // Check liters like "1.15 لتر" or "1.5l"
  const literMatch = s.match(/(\d+(?:\.\d+)?)\s*(?:لتر|liter|litre|l)\b/i);
  if (literMatch) {
    const val = parseFloat(literMatch[1]);
    if (val > 0 && val <= 5) return Math.round(val * 1000);
  }
  // Check ml like "400مل" or "400 ml" or "ml 400"
  const mlMatch =
    s.match(/\b(\d{2,4})\s*(?:مل|ملي|ml)\b/i) ||
    s.match(/\b(?:مل|ملي|ml)\s*(\d{2,4})\b/i) ||
    s.match(/(?:24|12|6|48)\s*[x*×]\s*(\d{2,4})/i) ||
    s.match(/(\d{2,4})\s*[x*×]\s*(?:24|12|6|48)/i);
  if (mlMatch) {
    const val = parseInt(mlMatch[1], 10);
    if (val >= 50 && val <= 2000) return val;
  }
  // Common standalone bottle sizes
  const bare = s.match(/\b(1500|1000|900|828|750|700|600|590|540|500|473|425|400|390|375|360|350|340|330|320|300|270|200|190|180|170|150|145)\b/);
  if (bare) return parseInt(bare[1], 10);
  return null;
}

function detectProductType(text: string): NormalizedProductInfo['type'] {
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
  if (/غسول/.test(s)) return 'wash';
  return 'other';
}

function analyzeProduct(text: string): NormalizedProductInfo {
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
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t) && !/^\d+$/.test(t));

  const uniqueTokens = Array.from(new Set(tokens));

  const knownBrands = [
    'loreal', 'garnier', 'herbal', 'sunsilk', 'dove', 'headshoulders',
    'pantene', 'clear', 'tresemme', 'vatika', 'creamsilk', 'matrix',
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

/** Words that name a specific variant: two products that disagree on these are different items. */
const VARIANT_TOKENS = new Set([
  'glycolic', 'gloss', 'hyaluron', 'salicylic', 'collagen', 'lifter', 'argan', 'avocado', 'shea', 'keratin',
  'biotin', 'menthol', 'charcoal', 'honey', 'almond', 'olive', 'aloe', 'bamboo', 'coconut', 'rice', 'coffee',
  'strawberry', 'mint', 'lemon', 'apple', 'moringa', 'grape', 'blackseed', 'vitamino', 'absolut', 'silver',
  'prolonger', 'blondifier', 'castor', 'lamellar',
  'banana', 'papaya', 'jojoba', 'hibiscus', 'henna', 'yogurt', 'ceramide', 'arginine', 'pomegranate', 'lavender',
  'pineapple', 'apricot', 'chamomile', 'garlic', 'onion', 'arugula', 'rosemary', 'rose', 'silk', 'botanix', 'niacinamide', 'retinol', 'blemish', 'smoothing', 'foaming',
]);
/** What the product promises; weaker than an ingredient but still tells variants apart. */
const BENEFIT_TOKENS = new Set(['dandruff', 'fall', 'repair', 'color', 'curly', 'smooth', 'volume', 'hydra']);
/** Brand/sub-brand names shared by the whole range: they say nothing about the variant. */
const RANGE_TOKENS = new Set(['elvive', 'ultradoux', 'essences', 'dabur', 'loreal', 'garnier', 'herbal', 'vatika']);

/** Score caps: "rejected" sits below every accept threshold, "approximate" is shown as تقريبي. */
const REJECTED = 45;
const APPROXIMATE = 74;

/** Strip Arabic prefixes/suffixes so "للترطيب / مرطبة / والترطيب" style variants compare equal. */
function stem(token: string): string {
  let t = token.replace(/^(?:وال|بال|لل|ال|كال)(?=.{3,})/, '').replace(/^[وبل](?=.{4,})/, '');
  t = t.replace(/(?:يه|ات|ين|ون|ه|ي)$/, (m) => (t.length - m.length >= 3 ? '' : m));
  return t;
}

const isKids = (s: string): boolean => /اطفال|kids|children/i.test(s);
const isTwoInOne = (s: string): boolean => /شامبو.{0,4}(?:و|\+)\s*بلسم|[23]\s*(?:في|فى|[*x×])\s*1|(?<!\d)[23] 1(?!\d)/i.test(s);

/**
 * Same brand + type + size is not the same product. Returns the highest score the evidence allows,
 * so "Black seed keratin 400ml" can no longer take the price of "Glycolic gloss 400ml".
 */
function variantCap(target: NormalizedProductInfo, cand: NormalizedProductInfo): number {
  if (isKids(target.normalized) !== isKids(cand.normalized)) return REJECTED;
  // A 2-in-1 is another product, with another price
  if (isTwoInOne(target.normalized) !== isTwoInOne(cand.normalized)) return REJECTED;

  const targetVariants = target.tokens.filter((t) => VARIANT_TOKENS.has(t));
  const candVariants = cand.tokens.filter((t) => VARIANT_TOKENS.has(t));
  if (targetVariants.length > 0) {
    const shared = targetVariants.filter((t) => candVariants.includes(t)).length;
    const candHasExtra = candVariants.some((t) => !targetVariants.includes(t));
    if (shared === targetVariants.length) return candHasExtra ? APPROXIMATE : 99;
    return !candHasExtra && shared / targetVariants.length >= 0.6 ? APPROXIMATE : REJECTED;
  }
  if (candVariants.length > 0) return REJECTED;

  const features = target.tokens.filter((t) => !RANGE_TOKENS.has(t) && t !== target.brandKey);
  if (features.length === 0) return REJECTED;
  const candStems = new Set(cand.tokens.map(stem));
  const shares = (t: string): boolean => candStems.has(stem(t));
  const targetBenefits = features.filter((t) => BENEFIT_TOKENS.has(t));
  if (targetBenefits.length > 0 && !targetBenefits.some(shares)) return REJECTED;
  const ratio = features.filter(shares).length / features.length;
  if (ratio < 0.5) return REJECTED;
  return ratio < 0.75 ? APPROXIMATE : 99;
}

/** Highest score (0..99) the evidence allows for this candidate title. */
export function strictCap(targetName: string, candidateTitle: string): number {
  const target = analyzeProduct(targetName);
  const targetIsRetailBundle = /عرض|مجانا|\+\s*بلسم|2\s*[*في×x]\s*1|مجموعة|طقم/.test(target.original);
  const candIsPack =
    /\+\s*بلسم|مجموعة|عرض|مزدوج|توأم|(?:^|\s)2\s*(?:حبة|قطعة|عبوة|حبات|قطع)|قطعتين|حبتين|عبوتين|\d\s*[x×]\s*2(?!\d)|bundle|\bduo\b|\btrio\b|twin/i.test(
      candidateTitle
    );
  // A twin pack's price is never the price of one bottle
  if (!targetIsRetailBundle && candIsPack) return REJECTED;
  return variantCap(target, analyzeProduct(candidateTitle));
}
