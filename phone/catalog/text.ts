/**
 * What a product title says, whatever the language or the order of its words: sizes, counts, shade numbers,
 * kind of product, for whom, and the words that are left, in one shared spelling.
 */
import lexicon from './lexicon.json';

const words = lexicon as Record<string, string>;

export const plain = (s: string): string => s
  .normalize('NFKC').toLowerCase()
  .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
  .replace(/[أإآٱ]/g, 'ا').replace(/[ىئ]/g, 'ي').replace(/ؤ/g, 'و').replace(/ة/g, 'ه').replace(/گ/g, 'ك').replace(/ڤ/g, 'ف').replace(/پ/g, 'ب').replace(/چ/g, 'ج')
  .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/(\d)[٫,](\d)/g, '$1.$2')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/['’`´]/g, '').replace(/&/g, ' and ');

export interface Facts {
  ml: number[]; g: number[]; mg: number[]; n: number[]; spf: number[]; pct: number[];
  /** shade and model numbers */ codes: string[];
  /** 1, or how many come in the box */ pack: number;
  /** a gift set, or two different things sold together */ set: boolean;
  /** men, women, children */ who: string;
  kinds: string[];
  /** perfume strength: p parfum, t toilette, c cologne */ eau: string;
  colors: string[];
  /** said to have it (+) or to be without it (-): wings, scent, sugar */ yes: string; no: string;
}
export interface Title { facts: Facts; words: string[] }

const N = '(\\d+(?:\\.\\d+)?)';
const END = '(?![\\p{L}])';
const unit = (names: string): RegExp => new RegExp(`${N}\\s*(?:${names})${END}`, 'gu');
/** "ml 400" as well: Arabic lines often turn it round */
const turned = (names: string): RegExp => new RegExp(`(?<![\\p{L}\\d])(?:${names})\\s*${N}(?![\\d.]*\\s*(?:مل|ml|جم|جرام|g|gm)${END})`, 'gu');
const ML = 'ملليلتر|مليلتر|مللي|ملي|ملل|مل|م ل|mls|ml|m\\.l|millilit\\w*';
const G = 'جرامات|جرام|غرام|جم|غم|غ|grams|gram|gms|gm|gr|g';
const LITER = 'لترات|لتر|liters|liter|litres|litre|ltr|lt|l';
const KG = 'كيلوجرام|كيلو جرام|كيلو|كجم|كغم|كغ|kgs|kg|kilo\\w*';
const MG = 'ملليجرام|مليجرام|ملغرام|ملجرام|ملجم|ملغم|ملغ|مجم|مج|mg';
const OZ = 'اونصه|اونصات|اوقيه|fl\\.? ?oz|ounces|ounce|oz';
const COUNT = 'حبات|حبه|حبايه|اقراص|قرص|كبسولات|كبسوله|كبسول|قطعه|قطع|مناديل|منديل|حفاضات|حفاضه|حفاض|فوطه|فوط|اكياس|كيس|اظرف|ظرف|شرائح|شريحه|لصقات|لصقه|علكات|علكه|امبولات|امبوله|امبول|تحاميل|عدسات|عدسه|pcs|pieces|piece|pc|tablets|tablet|tabs|tab|capsules|capsule|caps|softgels|softgel|gummies|gummy|lozenges|wipes|diapers|pads|sachets|sachet|sheets|patches|patch|ampoules|sticks|counts|count|ct|lenses|units|pants|nappies|balls|buds|swabs|rolls|كلوت|كلوتات|كرات|كره|الكرات|اعواد|عود|رولات';

export const KINDS: [string, RegExp][] = ([
  ['lipbalm', '(?:بلسم|مرطب|مرطبه|زبده)[^+]{0,14}شفا[هي]|شفا[هي][^+]{0,6}(?:بلسم|مرطب)|lip ?balm|lip ?care|lip ?butter|chapstick|lip conditioner'],
  ['conditioner', 'بلسم(?![^+]{0,14}شفا)|كونديشنر|conditioner'],
  ['shampoo', 'شامبو|شامبوه|shampoo'],
  ['mask', 'ماسك(?!ارا)|ماسكات|قناع|masks?(?![a-z])'],
  ['serum', 'سيروم|مصل|serum|essence|ايسنس(?! )|خلاصه'],
  ['ampoule', 'امبول|ampoule|ampule'],
  ['lotion', '(?<![\\p{L}])(?:ال|لل|ب|و)?لوشن|لوسيون|(?<![a-z])lotion|حليب (?:ال)?جسم|body milk'],
  ['foundation', 'كريم اساس|كريم الاساس|فاونديشن|فونديشن|foundation'],
  ['concealer', 'كونسيلر|خافي عيوب|خافي|concealer'],
  ['cream', 'كريم(?! ?اساس| الاساس)|cream(?!y)|creme(?!y)'],
  ['oil', 'زيت|oils?(?![a-z])'],
  ['splash', 'معطر (?:لل|ال)?جسم|سبلاش|splash|body mist|بودي ميست'],
  ['spray', 'بخاخ|سبراي|سبري|رذاذ|ميست|spray|mist(?![a-z])'],
  ['wash', 'غسول(?! ?(?:ال)?فم)|cleanser|cleansing|body wash|face wash|facial wash|shower|شاور|استحمام'],
  ['soap', 'صابون|صابونه|soap|syndet'],
  ['scrub', 'مقشر|سكراب|scrub|exfoliat\\w*|peel'],
  ['toner', 'تونر|toner|تونيك|tonic'],
  ['micellar', 'مي?سي?لار|micellar'],
  ['sun', 'واقي|شمس|sunscreen|sun ?block|sun(?![a-z])|spf'],
  ['dye', 'صبغه|صبغ|hair colou?r|colou?rant|(?<![a-z])dye'],
  ['perfume', '(?<!م)عطر|عطور|perfume|parfum|(?<![a-z])ed[pt](?![a-z])|toilette|cologne|كولونيا|برفيوم|بارفان|بارفيوم'],
  ['deodorant', 'مزيل (?:ال)?(?:عرق|رائحه|تعرق|روائح)|مضاد (?:ل?ل?تعرق|تعرق)|deodorant|antiperspirant|anti.?perspirant|رول ?اون|roll.?on|ديودرنت'],
  ['toothpaste', 'معجون|toothpaste'],
  ['toothbrush', 'فرشاه[^+]{0,8}(?:ال)?اسنان|فرش اسنان|toothbrush'],
  ['mouthwash', 'غسول[^+]{0,4}فم|مضمضه|mouth ?wash'],
  ['lipstick', 'روج|احمر شفا[هي]|احمر الشفا|حمره|lip ?stick|lip colou?r|rouge a levres'],
  ['gloss', 'ملمع[^+]{0,6}شفا|(?:ليب|lip) ?(?:غلوس|جلوس|قلوس|gloss)|lip oil|زيت[^+]{0,4}شفا'],
  ['lipliner', '(?:محدد|قلم|تحديد)[^+]{0,8}شفا|lip ?liner|lip pencil'],
  ['eyeliner', 'ايلاينر|اي لاينر|كحل|محدد[^+]{0,6}عيون|محدد[^+]{0,6}عين|eye ?liner|kohl|kajal'],
  ['mascara', 'ماسكارا|مسكارا|مسكره|ماسكرا|mascara'],
  ['brow', 'حواجب|حاجب|(?:eye)?brows?(?![a-z])'],
  ['shadow', 'ظلال|ظل عيون|شادو|shadows?'],
  ['powder', 'بودره|باودر|powder'],
  ['blush', 'بلاشر|بلشر|بلاش|احمر خدود|خدود|blush(?:er)?|cheek'],
  ['highlighter', 'هايلايتر|هاي لايتر|اضاءه|highlighter|illuminat\\w*'],
  ['primer', 'برايمر|primer'],
  ['fixer', 'مثبت (?:ال)?مكياج|تثبيت (?:ال)?مكياج|setting|fixing|fix spray'],
  ['nail', 'اظافر|مناكير|nails?(?![a-z])'],
  ['remover', 'مزيل (?:ال)?(?:مكياج|طلاء|مناكير|ماكياج)|ازاله (?:ال)?(?:مكياج|شعر)|remover|removal'],
  ['lens', 'عدسات|عدسه|lens(?:es)?(?![a-z])'],
  ['wipes', 'مناديل|منديل|wipes?|tissues?'],
  ['diaper', 'حفاض|حفاظ|كلوت|diapers?|nappies|pants'],
  ['pads', 'فوط|فوطه|(?<![a-z])pads?(?![a-z])|سدادات|tampons?|liners?(?= )'],
  ['formula', 'حليب (?:ال)?(?:اطفال|رضع|رضيع)|infant|formula'],
  ['brush', 'فرشاه(?![^+]{0,8}(?:ال)?اسنان)|فرش(?! اسنان)|مشط|brush(?:es)?(?![a-z])|comb'],
  ['razor', 'موس|امواس|شفرات|شفره|ماكينه حلاقه|razors?|blades?|shaver'],
  ['sponge', 'اسفنجه|سفنجه|اسفنج|ليفه|sponge|puff|loofah'],
  ['pills', 'كبسول\\w*|اقراص|قرص|tablets?|capsules?|softgels?|gumm(?:y|ies)|علك\\w*|حلوي'],
  ['syrup', 'شراب|syrup|suspension'],
  ['wax', 'شمع|واكس|wax'],
  ['lash', 'رموش|رمش|lash(?:es)?(?![a-z])'],
] as [string, string][]).map(([k, r]) => [k, new RegExp(r, 'u')]);

const O = '(?:او|اي|ايو|ماء|eau)';
const EDP = new RegExp(`(?<![a-z])edp(?![a-z])|اي دي بي|${O}[ -]*(?:دي|دو|de)[ -]*(?:بارف|برف|بيرف|parfum|perfum)`, 'u');
const EDT = new RegExp(`(?<![a-z])edt(?![a-z])|اي دي تي|${O}[ -]*(?:دي|دو|de)[ -]*(?:توالي|تواي|toilet)`, 'u');
const EDC = new RegExp(`(?<![a-z])edc(?![a-z])|كولونيا|cologne`, 'u');
const MEN = /رجال|رجالي|للرجل|(?<![a-z])(?:for )?men(?![a-z])|homme|pour lui|(?<![a-z])him(?![a-z])/u;
const WOMEN = /نساء|نسائي|سيدات|للمراه|(?<![a-z])(?:for )?wom[ae]n(?![a-z])|femme|pour elle|(?<![a-z])her(?![a-z])/u;
const KIDS = /اطفال|طفل|رضع|رضيع|بيبي|(?<![a-z])(?:kids?|child(?:ren)?|bab(?:y|ies)|infants?|junior|toddler)(?![a-z])/u;
export const COLORS: [string, RegExp][] = ([
  ['black', 'اسود|سوداء|بلاك|black|noir|ebony'], ['white', 'ابيض|بيضاء|وايت(?!س)|white|blanc'], ['red', 'احمر(?! ?(?:ال)?(?:شفا|خدود))|حمراء|ريد(?![\\p{L}])|(?<![a-z])red(?![a-z])|rouge(?! a)|كرزي'],
  ['pink', 'وردي|زهري|بينك|بمبي|pink|rose(?![a-z])|فوشي|fuchsia'], ['blue', 'ازرق|زرقاء|بلو(?![\\p{L}])|كحلي|(?<![a-z])blue(?![a-z])|navy|بحري'], ['green', 'اخضر|خضراء|قرين|زيتي|(?<![a-z])green|olive(?! oil)'],
  ['purple', 'بنفسج|ارجواني|موف(?![\\p{L}])|ليلكي|purple|violet|mauve|lilac'], ['brown', 'بني(?![\\p{L}])|بنيه|براون|(?<![a-z])brown|brun|كستناي|شوكولات|chocolate|موكا|mocha'],
  ['grey', 'رمادي|رصاصي|(?<![a-z])gr[ea]y|جراي'], ['gold', 'ذهبي|ذهب|جولد|قولد|gold'], ['silver', 'فضي|فضه|سيلفر|silver'], ['nude', 'نيود|نود(?![\\p{L}])|بيج|nude|beige'],
  ['orange', 'برتقال|مشمش|orange|coral|كورال'], ['yellow', 'اصفر|صفراء|yellow'], ['clear', 'شفاف|transparent|(?<![a-z])clear(?![a-z])'], ['blond', 'اشقر|شقراء|بلوند|blond'],
] as [string, string][]).map(([k, r]) => [k, new RegExp(r, 'u')]);
export const WITHOUT: [string, RegExp, RegExp][] = [
  ['w', /(?:بدون|بلا|من غير) (?:ال)?(?:اجنحه|جناح)|without wings|no wings|wingless/u, /(?:ب|بال|مع )?(?:اجنحه|جناح)|(?:with )?wings/u],
  ['f', /(?:غير معطر|غير معطره|بدون (?:عطر|رايحه|معطر|عطور|رواي?ح)|بلا (?:عطر|رايحه)|خالي[ه]? من العطور)|unscented|fragrance.?free|un.?perfumed|non.?scented/u, /(?<!غير )معطر[ه]?(?! جسم| للجسم)|(?<!un)scented|بالمسك|برايحه/u],
  ['s', /(?:خالي[ه]?|بدون|بلا) (?:من )?(?:ال)?سكر|sugar.?free/u, /(?!)/u],
];
const SET = /مجموعه|طقم|بكج|بكس هدايا|هديه|هدايا|مجانا|(?<![a-z])(?:gift|set|kit|bundle|duo|trio)(?![a-z])/u;
const TWIN = /(?:حبتين|قطعتين|عبوتين|علبتين|زوجي|توأم|توام|تؤام|مزدوج|twin|(?<!\d)1 ?\+ ?1(?!\d)|(?<!\d)[x×*] ?2(?!\d)|(?<![\d.])2 ?[x×*](?! ?1(?!\d))|عرض 2|pack of 2|2 ?pack|2 ?حبه|2 ?حبات)/u;

/** Words that name no product. */
const STOP = new Set(('من في مع علي الي عن او و ال هو هي ذات ذو كل جدا اللون لون درجه رقم مقاس حجم عبوه سعه بحجم سعر عرض خاص جديد اصلي الاصلي اصليه ماركه منتج منتجات نوع اقل اكثر حتي بدون بال لل ب ل ك ' +
  'the for and with of to by in on a an new no nr number size shade color colour pack x plus original de la le du et des pour eau').split(' '));

const isArabic = (w: string): boolean => /[\u0600-\u06FF]/.test(w);
/** The consonants a name keeps in any spelling: بوليفر، بولفير and Bolver are one. */
export function bones(w: string): string {
  if (isArabic(w)) {
    return w.replace(/^(?:ال|لل|بال|وال)(?=.{3})/, '').replace(/كس/g, 'x').replace(/[اويهعء]/g, '').replace(/[ثطت]/g, 't').replace(/[ذضظد]/g, 'd').replace(/[صزس]/g, 's').replace(/ش/g, 'S').replace(/[قك]/g, 'k')
      .replace(/[غج]/g, 'j').replace(/[خح]/g, 'H').replace(/ف/g, 'f').replace(/ب/g, 'b').replace(/ل/g, 'l').replace(/م/g, 'm').replace(/ن/g, 'n').replace(/ر/g, 'r').replace(/(.)\1+/g, '$1');
  }
  return w.replace(/tch|ch/g, 'S').replace(/sh/g, 'S').replace(/ph/g, 'f').replace(/kh/g, 'H').replace(/gh/g, 'j').replace(/th/g, 't').replace(/ck/g, 'k').replace(/qu/g, 'k').replace(/c(?=[eiy])/g, 's').replace(/[cq]/g, 'k').replace(/x/g, 'x')
    .replace(/[zs]/g, 's').replace(/v/g, 'f').replace(/p/g, 'b').replace(/g/g, 'j').replace(/[aeiouywh]/g, '').replace(/(.)\1+/g, '$1');
}
const stem = (w: string): string => (w.length > 4 && /[^s]s$/.test(w) ? w.slice(0, -1) : w);

/** One spelling for a word: its English twin when the lexicon knows it. */
export function canon(w: string): string {
  if (!isArabic(w)) return stem(w);
  const hit = words[w];
  if (hit) return hit;
  for (const p of ['وال', 'بال', 'لل', 'ال', 'و', 'ب', 'ل', 'ك']) {
    if (w.startsWith(p) && w.length - p.length >= 3) {
      const r = words[w.slice(p.length)];
      if (r) return r;
    }
  }
  return w.replace(/^(?:وال|بال|لل|ال)(?=.{3})/, '');
}

const nums = (s: string, re: RegExp, k = 1): number[] => [...s.matchAll(re)].map((m) => Math.round(Number(m[1]) * k * 100) / 100).filter((n) => n > 0);
const uniq = <T>(a: T[]): T[] => [...new Set(a)];

const R = { ml: unit(ML), l: unit(LITER), g: unit(G), kg: unit(KG), mg: unit(MG), oz: unit(OZ), n: unit(COUNT), mlT: turned(ML), gT: turned(G) };
const cartons = /(?<![\d.])(?:6|12|24|36|48|72|96|144)\s*[*×x]\s*(?=\d)|(?<=\d)\s*[*×x]\s*(?:6|12|24|36|48|72|96|144)(?!\d)/g;

const LETTER: Record<string, string> = { ا: 'a', ب: 'b', د: 'd', ك: 'k', ه: 'e', س: 'c', سي: 'c', بي: 'b', دي: 'd', كي: 'k' };
/** "فيتامين سي" and "vitamin c" lose their one telling letter otherwise. */
const VITAMIN = /(?:فيتامين|فيتامينات|فيت|vitamins?|vit)\.? ?(سي|دي|اي|كي|بي|[ادهبكس]|[abcdek])( ?\d{1,2})?(?![\p{L}\d])/gu;
const VL: Record<string, string> = { ...LETTER, اي: 'e', a: 'a', b: 'b', c: 'c', d: 'd', e: 'e', k: 'k' };
/** "درجهp704" and "اوفر22" are two words each; "ب12" is B12. */
const apart = (s: string): string => s
  .replace(/(?<!\p{L})(سي|بي|دي|كي|[ابدكهس]) ?(\d{1,2})(?![\d.\p{L}])/gu, (_, l, d) => ` ${LETTER[l]}${d} `)
  .replace(/([\u0600-\u06FF])(?=[a-z\d])/g, '$1 ').replace(/([a-z\d])(?=[\u0600-\u06FF])/g, '$1 ');

export function read(title: string): Title {
  let s = ` ${apart(plain(title).replace(VITAMIN, (_, l, d) => ` vitamin vit${VL[l] ?? ''} ${d ? `${VL[l]}${d.trim()}` : ''} `)).replace(cartons, ' ').replace(/(\d)\s*(?:x|×)\s*(\d)/g, '$1×$2')} `;
  const f: Facts = { ml: [], g: [], mg: [], n: [], spf: [], pct: [], codes: [], pack: 1, set: SET.test(s), who: '', kinds: [], eau: '', colors: COLORS.filter(([, r]) => r.test(s)).map(([k]) => k), yes: '', no: '' };
  for (const [k, no, yes] of WITHOUT) {
    if (no.test(s)) f.no += k;
    else if (yes.test(s)) f.yes += k;
  }
  f.eau = `${EDP.test(s) ? 'p' : ''}${EDT.test(s) ? 't' : ''}${EDC.test(s) ? 'c' : ''}`;
  f.kinds = KINDS.filter(([, r]) => r.test(s)).map(([k]) => k);
  f.who = `${MEN.test(s) ? 'm' : ''}${WOMEN.test(s) ? 'w' : ''}${KIDS.test(s) ? 'k' : ''}`;
  if (TWIN.test(s)) f.pack = 2;
  const plus = s.match(/(?<![\d.])([1-9])\s*\+\s*([1-3])(?![\d.]|\s*(?:مل|جم|ml|g))/); // 5+1 free: six in the box
  if (plus) f.pack = Number(plus[1]) + Number(plus[2]);
  s = s.replace(/(?<![\d.])[1-9]\s*\+\s*[1-3](?![\d.]|\s*(?:مل|جم|ml|g))/g, ' ');
  const pull = (re: RegExp, k = 1): number[] => {
    const got = nums(s, re, k);
    if (got.length) s = s.replace(re, ' ');
    return got;
  };
  for (const re of [/sp?f\s*[-+:]*\s*(\d{2,3})\s*\+*/g, /(?:عامل|معامل)\s*(?:ال)?(?:حمايه|وقايه)?\s*(?:من (?:ال)?(?:شمس|اشعه))?\s*\+*\s*(\d{2,3})(?!\d|\s*(?:مل|جم|ml|g))\s*\+*/g,
    /(?:حمايه|وقايه)\s*(?:من (?:ال)?(?:شمس|اشعه))?\s*\+*\s*(15|20|25|30|35|40|45|50|60|100)(?!\d|\s*(?:مل|جم|ml|g))\s*\+*/g, ...(/شمس|(?<![a-z])sun/.test(s) ? [/(?<![\d.])(15|20|25|30|50|100)\s*\+(?!\s*\d)/g, /\+\s*(15|20|25|30|50|100)(?!\d|\s*(?:مل|جم|ml|g))/g] : [])]) f.spf.push(...pull(re));
  f.spf = uniq(f.spf);
  f.pct = uniq([...nums(s, /(\d+(?:\.\d+)?)\s*%/g), ...nums(s, /%\s*(\d+(?:\.\d+)?)/g)]);
  s = s.replace(/\d+(?:\.\d+)?\s*%|%\s*\d+(?:\.\d+)?/g, ' ');
  f.mg = uniq(pull(R.mg));
  f.g = uniq([...pull(R.kg, 1000), ...pull(R.g)]);
  f.ml = uniq([...pull(R.ml), ...pull(R.l, 1000)]);
  const oz = pull(R.oz, 29.57);
  if (!f.ml.length && !f.g.length) f.ml = uniq([...pull(R.mlT)]);
  if (!f.ml.length && !f.g.length) f.g = uniq([...pull(R.gT)]);
  if (!f.ml.length && !f.g.length && oz.length) f.ml = oz;
  f.n = uniq(pull(R.n)).filter((n) => n > 1);
  // Hours, "2 in 1" and the like are not shade numbers
  s = s.replace(/(?<![\d.])(?:12|16|24|36|48|72|96)\s*(?:ساعه|ساعات|hours?|hrs?|h)(?!\p{L})/gu, ' ').replace(/(?<!\d)(\d)\s*(?:في|فى|in|×|\*|-)\s*1(?!\d)/gu, ' $1in1 ').replace(/[x×*]\s*2(?!\d)|1\s*\+\s*1/g, ' ');
  // 88-4, 4.88, 7/1: two halves of one shade number, either way round
  s = s.replace(/(?<![\d.])(\d{1,3})\s*[-./]\s*(\d{1,3})(?![\d.])/g, (_, a, b) => ` ${[Number(a), Number(b)].sort((x, y) => x - y).join('_')} `);
  const out: string[] = [];
  for (const raw of s.replace(/(?<=\p{L}) ?[-] ?(?=\d)/gu, '').split(/[^\p{L}\p{N}_]+/u)) {
    if (!raw) continue;
    if (/\d/.test(raw)) {
      if (/^\din1$/.test(raw)) { out.push(raw); continue; }
      if (/^(?:b(?:1|2|3|5|6|7|9|12)|d[23]|k[12]|q10)$/.test(raw)) { out.push(raw); continue; } // vitamins, Q10
      const m = raw.match(/^([a-z]{0,4}?)0*(\d{1,5}(?:_\d+)?)([a-z]{0,2})$/);
      f.codes.push(m ? `${m[2]}${m[3]}` : raw.replace(/^0+(?=.)/, '')); // P704, 2R38, NP125: shades and models
      if (m?.[1] && m[1].length > 1) out.push(m[1]);
      continue;
    }
    if (raw.length < 2 || STOP.has(raw)) continue;
    const w = canon(raw);
    if (!STOP.has(w)) out.push(w);
  }
  f.codes = uniq(f.codes);
  return { facts: f, words: uniq(out) };
}
