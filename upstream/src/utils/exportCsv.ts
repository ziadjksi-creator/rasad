import * as XLSX from 'xlsx';
import { type ProductItem, type ProductPriceRecord, STORE_KEYS, STORE_META, type StoreKey, type StorePriceResult } from '../types';

function safeExcelText(val: string | number | null | undefined): string {
  const s = val === null || val === undefined ? '' : String(val);
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

function escapeCsvCell(val: string | number | null | undefined): string {
  const safe = safeExcelText(val);
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function extractPackQty(name: string): number | null {
  const norm = (name || '').replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  // e.g. ك*12, ك*24, ح*6, كرتون 12
  const kMatch = norm.match(/(?:ك|كرتون|شد|عبوة|ح)\s*[*×x]?\s*(\d{1,3})\b/i);
  if (kMatch) {
    const q = parseInt(kMatch[1], 10);
    if (q >= 2 && q <= 144) return q;
  }
  // e.g. 24*350مل or 12*400
  const multMatch = norm.match(/\b(\d{1,2})\s*[*×x]\s*(\d{2,4})\s*(?:مل|ملي|ml)?\b/i);
  if (multMatch) {
    const a = parseInt(multMatch[1], 10);
    const b = parseInt(multMatch[2], 10);
    if (a >= 2 && a <= 72 && b >= 50) return a;
    if (b >= 2 && b <= 72 && a >= 50) return b;
  }
  return null;
}

export function extractNumericSizeMl(product: ProductItem): number | null {
  const src = `${product.size || ''} ${product.name || ''}`.replace(/[٠-٩]/g, (d) =>
    String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))
  );
  const liter = src.match(/(\d+(?:\.\d+)?)\s*(?:لتر|liter|litre|l)\b/i);
  if (liter) {
    const v = parseFloat(liter[1]);
    if (v > 0 && v <= 5) return Math.round(v * 1000);
  }
  const ml = src.match(/(\d{2,4})\s*(?:مل|ملي|ml)\b/i);
  if (ml) {
    const v = parseInt(ml[1], 10);
    if (v >= 15 && v <= 3000) return v;
  }
  return null;
}

export function getStoreStatusLabel(s: StorePriceResult | undefined, hasRecord: boolean): string {
  if (!hasRecord || !s) return 'لم يُفحص';
  if (s.found && s.price !== null) {
    if (s.inStock === false) return 'نفذت الكمية';
    if (s.engine === 'manual') return `كُتب يدوياً ${s.scrapedAt.slice(0, 10)}`;
    return 'متوفر';
  }
  if (s.store === 'dawaa') return 'يُكتب يدوياً';
  if (s.matchMethod === 'error') {
    if (s.error && /429/.test(s.error)) return 'تقييد مؤقت (429)';
    return 'خطأ اتصال';
  }
  return 'غير متوفر';
}

function getMatchQualityLabel(rec: ProductPriceRecord | undefined): {
  label: string;
  minConf: number | null;
  hasFuzzy: boolean;
  hasError: boolean;
} {
  if (!rec) return { label: 'لم يُفحص', minConf: null, hasFuzzy: false, hasError: false };
  const foundStores = STORE_KEYS.map((k) => rec.stores[k]).filter((s) => s?.found && s.price !== null);
  const hasError = STORE_KEYS.some((k) => rec.stores[k]?.matchMethod === 'error');
  if (foundStores.length === 0) {
    return {
      label: hasError ? 'تعذر التحقق (خطأ اتصال)' : 'غير موجود في المتاجر',
      minConf: null,
      hasFuzzy: false,
      hasError,
    };
  }
  const allBarcode = foundStores.every((s) => s.matchMethod === 'barcode');
  const hasFuzzy = foundStores.some((s) => s.matchMethod === 'name_fuzzy');
  const minConf = Math.min(...foundStores.map((s) => s.confidence || 0));
  if (allBarcode) return { label: 'باركود مطابق 100%', minConf: 100, hasFuzzy: false, hasError };
  if (hasFuzzy) return { label: `تقريبي - مراجعة (${minConf}%)`, minConf, hasFuzzy: true, hasError };
  return { label: `مطابقة دقيقة (${minConf}%)`, minConf, hasFuzzy: false, hasError };
}

function buildProductNotes(p: ProductItem, rec: ProductPriceRecord | undefined): string {
  if (!rec) return 'بانتظار الفحص التلقائي';
  const notes: string[] = [];
  const match = getMatchQualityLabel(rec);

  if (rec.availableCount === 0) {
    notes.push(match.hasError ? 'تعذر جلب بعض المتاجر (خطأ/429)' : 'غير متوفر في جميع المتاجر');
  } else {
    if (match.hasFuzzy) notes.push('يحتاج مراجعة مطابقة الاسم');
    if (rec.spread !== null && rec.highestPrice && rec.highestPrice > 0) {
      const pct = rec.spread / rec.highestPrice;
      if (pct >= 0.4) notes.push(`فرق سعر كبير (${Math.round(pct * 100)}%)`);
      else if (pct >= 0.25) notes.push(`فرصة توفير (${Math.round(pct * 100)}%)`);
    }
    const coQty = rec.stores.careoutlet?.found ? rec.stores.careoutlet.stockQty : null;
    if (coQty !== null && coQty > 0 && coQty <= 5) {
      notes.push(`مخزون أوت لت منخفض (${coQty})`);
    }
  }
  if (rec.stores.daralamirat?.matchMethod === 'error') {
    notes.push('تقييد مؤقت دار الأميرات');
  }
  const packQty = extractPackQty(p.name);
  if (packQty) notes.push(`وصف الجملة يحتوي شد ${packQty}`);

  return notes.join(' · ');
}

function setHyperlinkCell(ws: XLSX.WorkSheet, r: number, c: number, url: string | null | undefined, label: string) {
  if (!url) return;
  const safe = url.trim();
  if (!/^https?:\/\//i.test(safe)) return;
  const ref = XLSX.utils.encode_cell({ r, c });
  ws[ref] = {
    t: 's',
    v: label,
    l: { Target: safe, Tooltip: safe },
  };
}

function isSafeHttpUrl(url: string | null | undefined): boolean {
  return Boolean(url && /^https?:\/\//i.test(url.trim()));
}

export function exportPricesToExcel(
  products: ProductItem[],
  prices: Record<string, ProductPriceRecord>,
  filename = 'rasad-saudi-prices.xlsx'
): void {
  const headers = [
    'الباركود (My ID)',       // 0 A
    'اسم المنتج',             // 1 B
    'العلامة التجارية',       // 2 C
    'الفئة',                  // 3 D
    'الحجم',                  // 4 E
    'الحجم (مل)',             // 5 F
    'شد الكرتون',             // 6 G
    'دار الأميرات (ر.س)',      // 7 H
    'حالة دار الأميرات',      // 8 I
    'رابط دار الأميرات',      // 9 J
    'نايس ون (ر.س)',          // 10 K
    'سعر نايس ون الأصلي',     // 11 L
    'خصم نايس ون %',          // 12 M
    'حالة نايس ون',           // 13 N
    'رابط نايس ون',           // 14 O
    'النهدي (ر.س)',           // 15 P
    'سعر النهدي الأصلي',      // 16 Q
    'خصم النهدي %',           // 17 R
    'حالة النهدي',            // 18 S
    'رابط النهدي',            // 19 T
    'أوت لت العناية (ر.س)',   // 20 U
    'الكمية المتبقية (أوت لت)', // 21 V
    'حالة أوت لت العناية',    // 22 W
    'رابط أوت لت العناية',    // 23 X
    'أرخص متجر',              // 24 Y
    'أقل سعر (ر.س)',          // 25 Z
    'أعلى سعر (ر.س)',         // 26 AA
    'الفرق (ر.س)',            // 27 AB
    'نسبة الفرق %',           // 28 AC
    'سعر 100 مل (ر.س)',       // 29 AD
    'تكلفة الكرتون (أقل سعر)', // 30 AE
    'عدد المتاجر المتوفرة',   // 31 AF
    'دقة المطابقة',           // 32 AG
    'ملاحظات وتنبيهات',       // 33 AH
    'آخر تحديث',              // 34 AI
    'الدواء (ر.س)',           // 35 AJ
    'حالة الدواء',            // 36 AK
    'رابط الدواء',            // 37 AL
    'وايتس (ر.س)',            // 38 AM
    'حالة وايتس',             // 39 AN
    'رابط وايتس',             // 40 AO
    'المتحدة (ر.س)',          // 41 AP
    'حالة المتحدة',           // 42 AQ
    'رابط المتحدة',           // 43 AR
  ];

  const rows: (string | number)[][] = products.map((p) => {
    const rec = prices[p.id];
    const hasRec = Boolean(rec);
    const dar = rec?.stores.daralamirat;
    const nice = rec?.stores.niceone;
    const nahdi = rec?.stores.nahdi;
    const co = rec?.stores.careoutlet;
    const dawaa = rec?.stores.dawaa;
    const whites = rec?.stores.whites;
    const united = rec?.stores.united;

    const sizeMl = extractNumericSizeMl(p);
    const packQty = extractPackQty(p.name);
    const matchInfo = getMatchQualityLabel(rec);
    const spreadPct =
      rec?.spread !== null && rec?.spread !== undefined && rec?.highestPrice && rec.highestPrice > 0 && rec.availableCount >= 2
        ? rec.spread / rec.highestPrice
        : '';
    const unit100 = sizeMl && rec?.lowestPrice ? Math.round(((rec.lowestPrice / sizeMl) * 100) * 100) / 100 : '';
    const cartonEst = packQty && rec?.lowestPrice ? Math.round(rec.lowestPrice * packQty * 100) / 100 : '';

    return [
      safeExcelText(p.id),
      safeExcelText(p.name),
      safeExcelText(p.brand),
      safeExcelText(p.category),
      safeExcelText(p.size),
      sizeMl ?? '',
      packQty ?? '',
      dar?.found && dar.price !== null ? dar.price : '',
      getStoreStatusLabel(dar, hasRec),
      isSafeHttpUrl(dar?.url) ? 'فتح دار الأميرات' : '',
      nice?.found && nice.price !== null ? nice.price : '',
      nice?.found && nice.originalPrice ? nice.originalPrice : '',
      nice?.found && nice.discountPct ? nice.discountPct / 100 : '',
      getStoreStatusLabel(nice, hasRec),
      isSafeHttpUrl(nice?.url) ? 'فتح نايس ون' : '',
      nahdi?.found && nahdi.price !== null ? nahdi.price : '',
      nahdi?.found && nahdi.originalPrice ? nahdi.originalPrice : '',
      nahdi?.found && nahdi.discountPct ? nahdi.discountPct / 100 : '',
      getStoreStatusLabel(nahdi, hasRec),
      isSafeHttpUrl(nahdi?.url) ? 'فتح النهدي' : '',
      co?.found && co.price !== null ? co.price : '',
      co?.found && co.stockQty !== null ? co.stockQty : '',
      getStoreStatusLabel(co, hasRec),
      isSafeHttpUrl(co?.url) ? 'فتح أوت لت' : '',
      rec?.lowestStore ? STORE_META[rec.lowestStore].nameAr : '',
      rec?.lowestPrice !== null && rec?.lowestPrice !== undefined ? rec.lowestPrice : '',
      rec?.highestPrice !== null && rec?.highestPrice !== undefined ? rec.highestPrice : '',
      rec?.spread !== null && rec?.spread !== undefined && rec.availableCount >= 2 ? rec.spread : '',
      spreadPct,
      unit100,
      cartonEst,
      rec?.availableCount ?? 0,
      matchInfo.label,
      buildProductNotes(p, rec),
      rec?.updatedAt ? new Date(rec.updatedAt).toLocaleString('ar-SA') : '',
      dawaa?.found && dawaa.price !== null ? dawaa.price : '',
      getStoreStatusLabel(dawaa, hasRec),
      isSafeHttpUrl(dawaa?.url) ? 'فتح الدواء' : '',
      whites?.found && whites.price !== null ? whites.price : '',
      getStoreStatusLabel(whites, hasRec),
      isSafeHttpUrl(whites?.url) ? 'فتح وايتس' : '',
      united?.found && united.price !== null ? united.price : '',
      getStoreStatusLabel(united, hasRec),
      isSafeHttpUrl(united?.url) ? 'فتح المتحدة' : '',
    ];
  });

  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  ws['!views'] = [{ rightToLeft: true }];
  ws['!autofilter'] = {
    ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rows.length, c: headers.length - 1 } }),
  };
  ws['!cols'] = [
    { wch: 16 }, // A barcode
    { wch: 46 }, // B name
    { wch: 15 }, // C brand
    { wch: 13 }, // D category
    { wch: 9 },  // E size
    { wch: 10 }, // F size ml
    { wch: 11 }, // G pack qty
    { wch: 15 }, // H dar price
    { wch: 16 }, // I dar status
    { wch: 16 }, // J dar link
    { wch: 14 }, // K nice price
    { wch: 15 }, // L nice orig
    { wch: 12 }, // M nice disc
    { wch: 15 }, // N nice status
    { wch: 15 }, // O nice link
    { wch: 13 }, // P nahdi price
    { wch: 14 }, // Q nahdi orig
    { wch: 12 }, // R nahdi disc
    { wch: 15 }, // S nahdi status
    { wch: 14 }, // T nahdi link
    { wch: 16 }, // U co price
    { wch: 16 }, // V co stock
    { wch: 16 }, // W co status
    { wch: 14 }, // X co link
    { wch: 15 }, // Y cheapest
    { wch: 14 }, // Z min
    { wch: 14 }, // AA max
    { wch: 13 }, // AB spread
    { wch: 12 }, // AC spread %
    { wch: 14 }, // AD per 100ml
    { wch: 17 }, // AE carton est
    { wch: 15 }, // AF avail count
    { wch: 22 }, // AG match quality
    { wch: 36 }, // AH notes
    { wch: 20 }, // AI updatedAt
    { wch: 13 }, { wch: 15 }, { wch: 14 }, // AJ-AL dawaa
    { wch: 13 }, { wch: 15 }, { wch: 14 }, // AM-AO whites
    { wch: 13 }, { wch: 15 }, { wch: 14 }, // AP-AR united
  ];

  // Attach text barcode format, live Excel formulas, number formats, and clickable hyperlinks
  for (let i = 0; i < products.length; i++) {
    const r = i + 1;
    const xlRow = r + 1;
    const p = products[i];
    const rec = prices[p.id];

    // Force barcode text format
    const bcRef = XLSX.utils.encode_cell({ r, c: 0 });
    if (ws[bcRef]) {
      ws[bcRef].t = 's';
      ws[bcRef].z = '@';
    }

    // Hyperlinks
    setHyperlinkCell(ws, r, 9, rec?.stores.daralamirat?.url, 'فتح دار الأميرات');
    setHyperlinkCell(ws, r, 14, rec?.stores.niceone?.url, 'فتح نايس ون');
    setHyperlinkCell(ws, r, 19, rec?.stores.nahdi?.url, 'فتح النهدي');
    setHyperlinkCell(ws, r, 23, rec?.stores.careoutlet?.url, 'فتح أوت لت');
    setHyperlinkCell(ws, r, 37, rec?.stores.dawaa?.url, 'فتح الدواء');
    setHyperlinkCell(ws, r, 40, rec?.stores.whites?.url, 'فتح وايتس');
    setHyperlinkCell(ws, r, 43, rec?.stores.united?.url, 'فتح المتحدة');

    // Currency number format on prices
    for (const colIdx of [7, 10, 11, 15, 16, 20, 25, 26, 27, 29, 30, 35, 38, 41]) {
      const ref = XLSX.utils.encode_cell({ r, c: colIdx });
      if (ws[ref] && typeof ws[ref].v === 'number') ws[ref].z = '#,##0.00';
    }
    // Percent formats
    for (const colIdx of [12, 17, 28]) {
      const ref = XLSX.utils.encode_cell({ r, c: colIdx });
      if (ws[ref] && typeof ws[ref].v === 'number') ws[ref].z = '0.0%';
    }

    // Dynamic Excel Formulas (with cached values so previews and Excel both show results right away)
    const countRef = XLSX.utils.encode_cell({ r, c: 31 });
    ws[countRef] = {
      t: 'n',
      v: rec?.availableCount ?? 0,
      f: `COUNT(H${xlRow},K${xlRow},P${xlRow},U${xlRow},AJ${xlRow},AM${xlRow},AP${xlRow})`,
    };

    const minRef = XLSX.utils.encode_cell({ r, c: 25 });
    ws[minRef] = {
      t: rec?.lowestPrice != null ? 'n' : 's',
      v: rec?.lowestPrice != null ? rec.lowestPrice : '',
      f: `IF(AF${xlRow}>0,MIN(H${xlRow},K${xlRow},P${xlRow},U${xlRow},AJ${xlRow},AM${xlRow},AP${xlRow}),"")`,
      z: '#,##0.00',
    };

    const maxRef = XLSX.utils.encode_cell({ r, c: 26 });
    ws[maxRef] = {
      t: rec?.highestPrice != null ? 'n' : 's',
      v: rec?.highestPrice != null ? rec.highestPrice : '',
      f: `IF(AF${xlRow}>0,MAX(H${xlRow},K${xlRow},P${xlRow},U${xlRow},AJ${xlRow},AM${xlRow},AP${xlRow}),"")`,
      z: '#,##0.00',
    };

    const spreadVal = rec?.spread != null && (rec.availableCount ?? 0) >= 2 ? rec.spread : '';
    const spreadRef = XLSX.utils.encode_cell({ r, c: 27 });
    ws[spreadRef] = {
      t: typeof spreadVal === 'number' ? 'n' : 's',
      v: spreadVal,
      f: `IF(AF${xlRow}>=2,AA${xlRow}-Z${xlRow},"")`,
      z: '#,##0.00',
    };

    const pctVal =
      typeof spreadVal === 'number' && rec?.highestPrice && rec.highestPrice > 0
        ? spreadVal / rec.highestPrice
        : '';
    const pctRef = XLSX.utils.encode_cell({ r, c: 28 });
    ws[pctRef] = {
      t: typeof pctVal === 'number' ? 'n' : 's',
      v: pctVal,
      f: `IF(AND(AF${xlRow}>=2,AA${xlRow}>0),(AA${xlRow}-Z${xlRow})/AA${xlRow},"")`,
      z: '0.0%',
    };

    const sizeMl = extractNumericSizeMl(p);
    const unitVal = sizeMl && rec?.lowestPrice ? Math.round(((rec.lowestPrice / sizeMl) * 100) * 100) / 100 : '';
    const unitRef = XLSX.utils.encode_cell({ r, c: 29 });
    ws[unitRef] = {
      t: typeof unitVal === 'number' ? 'n' : 's',
      v: unitVal,
      f: `IF(AND(ISNUMBER(F${xlRow}),F${xlRow}>0,ISNUMBER(Z${xlRow})),ROUND((Z${xlRow}/F${xlRow})*100,2),"")`,
      z: '#,##0.00',
    };

    const packQty = extractPackQty(p.name);
    const cartonVal = packQty && rec?.lowestPrice ? Math.round(rec.lowestPrice * packQty * 100) / 100 : '';
    const cartonRef = XLSX.utils.encode_cell({ r, c: 30 });
    ws[cartonRef] = {
      t: typeof cartonVal === 'number' ? 'n' : 's',
      v: cartonVal,
      f: `IF(AND(ISNUMBER(G${xlRow}),G${xlRow}>0,ISNUMBER(Z${xlRow})),ROUND(Z${xlRow}*G${xlRow},2),"")`,
      z: '#,##0.00',
    };
  }

  // Sheet 2: Store Summary & Overall KPIs
  const totalProducts = products.length;
  const scrapedProducts = products.filter((p) => Boolean(prices[p.id])).length;
  const totalWins = products.filter((p) => Boolean(prices[p.id]?.lowestStore)).length;
  const fullCoverage = products.filter((p) => (prices[p.id]?.availableCount ?? 0) === 7).length;

  const summaryHeaders = [
    'المتجر',
    'النطاق',
    'المنتجات المتوفرة',
    'نسبة التغطية %',
    'متوسط السعر (ر.س)',
    'متوسط الخصم %',
    'عدد مرات الأرخص',
    'حصة الأرخص %',
    'أخطاء اتصال / 429',
  ];
  const summaryRows = STORE_KEYS.map((key: StoreKey) => {
    const foundPrices: number[] = [];
    const discounts: number[] = [];
    let wins = 0;
    let errors = 0;
    for (const p of products) {
      const rec = prices[p.id];
      if (!rec) continue;
      const s = rec.stores[key];
      if (s?.found && s.price !== null) {
        foundPrices.push(s.price);
        if (s.discountPct && s.discountPct > 0) discounts.push(s.discountPct / 100);
      } else if (s?.matchMethod === 'error') {
        errors += 1;
      }
      if (rec.lowestStore === key) wins += 1;
    }
    const avgPrice =
      foundPrices.length > 0
        ? Math.round((foundPrices.reduce((a, b) => a + b, 0) / foundPrices.length) * 100) / 100
        : '';
    const avgDisc =
      discounts.length > 0 ? discounts.reduce((a, b) => a + b, 0) / discounts.length : '';
    const coverage = totalProducts > 0 ? foundPrices.length / totalProducts : 0;
    const winShare = totalWins > 0 ? wins / totalWins : 0;

    return [
      STORE_META[key].nameAr,
      STORE_META[key].domain,
      foundPrices.length,
      coverage,
      avgPrice,
      avgDisc,
      wins,
      winShare,
      errors,
    ];
  });

  const summarySheetData = [
    summaryHeaders,
    ...summaryRows,
    [],
    ['مؤشر عام', 'القيمة'],
    ['إجمالي أصناف الشيت', totalProducts],
    ['الأصناف التي تم فحصها', scrapedProducts],
    ['أصناف متوفرة في جميع المتاجر (7/7)', fullCoverage],
    ['أصناف تحتاج مراجعة أو نواقص', products.filter((p) => {
      const r = prices[p.id];
      if (!r) return false;
      const m = getMatchQualityLabel(r);
      return r.availableCount === 0 || m.hasFuzzy || m.hasError;
    }).length],
    ['تاريخ التصدير', new Date().toLocaleString('ar-SA')],
  ];

  const wsSummary = XLSX.utils.aoa_to_sheet(summarySheetData);
  wsSummary['!views'] = [{ rightToLeft: true }];
  wsSummary['!cols'] = [
    { wch: 24 },
    { wch: 22 },
    { wch: 16 },
    { wch: 15 },
    { wch: 17 },
    { wch: 15 },
    { wch: 16 },
    { wch: 14 },
    { wch: 18 },
  ];
  for (let r = 1; r <= summaryRows.length; r++) {
    for (const c of [3, 5, 7]) {
      const ref = XLSX.utils.encode_cell({ r, c });
      if (wsSummary[ref] && typeof wsSummary[ref].v === 'number') wsSummary[ref].z = '0.0%';
    }
    const avgRef = XLSX.utils.encode_cell({ r, c: 4 });
    if (wsSummary[avgRef] && typeof wsSummary[avgRef].v === 'number') wsSummary[avgRef].z = '#,##0.00';
  }

  // Sheet 3: Top Price Gaps / Buying Opportunities
  const gapHeaders = [
    'الباركود',
    'اسم المنتج',
    'العلامة',
    'أرخص متجر',
    'أقل سعر (ر.س)',
    'أعلى سعر (ر.س)',
    'الفرق (ر.س)',
    'نسبة التوفير %',
    'دقة المطابقة',
    'رابط الأرخص',
  ];
  const gapItems = products
    .map((p) => ({ p, rec: prices[p.id] }))
    .filter((x) => x.rec && x.rec.availableCount >= 2 && (x.rec.spread ?? 0) > 0)
    .sort((a, b) => (b.rec?.spread ?? 0) - (a.rec?.spread ?? 0));

  const gapRows = gapItems.map(({ p, rec }) => {
    const lowestUrl = rec.lowestStore ? rec.stores[rec.lowestStore]?.url : null;
    const pct = rec.highestPrice && rec.highestPrice > 0 ? (rec.spread ?? 0) / rec.highestPrice : '';
    return [
      safeExcelText(p.id),
      safeExcelText(p.name),
      safeExcelText(p.brand),
      rec.lowestStore ? STORE_META[rec.lowestStore].nameAr : '',
      rec.lowestPrice ?? '',
      rec.highestPrice ?? '',
      rec.spread ?? '',
      pct,
      getMatchQualityLabel(rec).label,
      isSafeHttpUrl(lowestUrl) ? 'فتح الأرخص' : '',
    ];
  });
  const wsGaps = XLSX.utils.aoa_to_sheet([gapHeaders, ...gapRows]);
  wsGaps['!views'] = [{ rightToLeft: true }];
  wsGaps['!autofilter'] = {
    ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: gapRows.length, c: gapHeaders.length - 1 } }),
  };
  wsGaps['!cols'] = [
    { wch: 16 },
    { wch: 46 },
    { wch: 16 },
    { wch: 15 },
    { wch: 14 },
    { wch: 14 },
    { wch: 13 },
    { wch: 14 },
    { wch: 22 },
    { wch: 15 },
  ];
  for (let i = 0; i < gapItems.length; i++) {
    const r = i + 1;
    const bcRef = XLSX.utils.encode_cell({ r, c: 0 });
    if (wsGaps[bcRef]) {
      wsGaps[bcRef].t = 's';
      wsGaps[bcRef].z = '@';
    }
    for (const c of [4, 5, 6]) {
      const ref = XLSX.utils.encode_cell({ r, c });
      if (wsGaps[ref] && typeof wsGaps[ref].v === 'number') wsGaps[ref].z = '#,##0.00';
    }
    const pctRef = XLSX.utils.encode_cell({ r, c: 7 });
    if (wsGaps[pctRef] && typeof wsGaps[pctRef].v === 'number') wsGaps[pctRef].z = '0.0%';
    const lowestStore = gapItems[i].rec.lowestStore;
    setHyperlinkCell(wsGaps, r, 9, lowestStore ? gapItems[i].rec.stores[lowestStore]?.url : null, 'فتح الأرخص');
  }

  // Sheet 4: Review & Missing Queue
  const revHeaders = [
    'الباركود',
    'اسم المنتج',
    'العلامة',
    'السبب',
    'عدد المتوفرة',
    'دار الأميرات',
    'نايس ون',
    'النهدي',
    'أوت لت العناية',
    'الدواء',
    'وايتس',
    'المتحدة',
  ];
  const revItems = products
    .map((p) => {
      const rec = prices[p.id];
      if (!rec) return null;
      const m = getMatchQualityLabel(rec);
      if (rec.availableCount > 0 && !m.hasFuzzy && !m.hasError) return null;
      const reasons: string[] = [];
      if (rec.availableCount === 0) reasons.push('غير موجود في أي متجر');
      if (m.hasFuzzy) reasons.push('مطابقة تقريبية (تحتاج تأكيد)');
      if (m.hasError) reasons.push('خطأ اتصال أو تقييد 429');
      return { p, rec, reason: reasons.join(' + ') };
    })
    .filter((x): x is { p: ProductItem; rec: ProductPriceRecord; reason: string } => Boolean(x));

  const revRows = revItems.map(({ p, rec, reason }) => [
    safeExcelText(p.id),
    safeExcelText(p.name),
    safeExcelText(p.brand),
    reason,
    rec.availableCount,
    getStoreStatusLabel(rec.stores.daralamirat, true),
    getStoreStatusLabel(rec.stores.niceone, true),
    getStoreStatusLabel(rec.stores.nahdi, true),
    getStoreStatusLabel(rec.stores.careoutlet, true),
    getStoreStatusLabel(rec.stores.dawaa, true),
    getStoreStatusLabel(rec.stores.whites, true),
    getStoreStatusLabel(rec.stores.united, true),
  ]);
  const wsReview = XLSX.utils.aoa_to_sheet([revHeaders, ...revRows]);
  wsReview['!views'] = [{ rightToLeft: true }];
  wsReview['!autofilter'] = {
    ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: revRows.length, c: revHeaders.length - 1 } }),
  };
  wsReview['!cols'] = [
    { wch: 16 },
    { wch: 46 },
    { wch: 16 },
    { wch: 30 },
    { wch: 13 },
    { wch: 17 },
    { wch: 15 },
    { wch: 15 },
    { wch: 16 },
  ];
  for (let i = 0; i < revItems.length; i++) {
    const bcRef = XLSX.utils.encode_cell({ r: i + 1, c: 0 });
    if (wsReview[bcRef]) {
      wsReview[bcRef].t = 's';
      wsReview[bcRef].z = '@';
    }
  }

  const wb = XLSX.utils.book_new();
  wb.Workbook = { Views: [{ RTL: true }] };
  XLSX.utils.book_append_sheet(wb, ws, 'مقارنة الأسعار');
  XLSX.utils.book_append_sheet(wb, wsSummary, 'ملخص المتاجر');
  XLSX.utils.book_append_sheet(wb, wsGaps, 'فروقات الأسعار');
  XLSX.utils.book_append_sheet(wb, wsReview, 'المراجعة والنواقص');

  XLSX.writeFile(wb, filename);
}

export function exportPricesToCsv(
  products: ProductItem[],
  prices: Record<string, ProductPriceRecord>,
  filename = 'rasad-saudi-prices.csv'
): void {
  const headers = [
    'الباركود (My ID)',
    'اسم المنتج',
    'العلامة التجارية',
    'الفئة',
    'الحجم',
    'شد الكرتون',
    'دار الأميرات (ر.س)',
    'حالة دار الأميرات',
    'رابط دار الأميرات',
    'نايس ون (ر.س)',
    'سعر نايس ون الأصلي',
    'حالة نايس ون',
    'رابط نايس ون',
    'النهدي (ر.س)',
    'سعر النهدي الأصلي',
    'حالة النهدي',
    'رابط النهدي',
    'أوت لت العناية (ر.س)',
    'الكمية المتبقية - أوت لت العناية',
    'حالة أوت لت العناية',
    'رابط أوت لت العناية',
    'الدواء (ر.س)',
    'حالة الدواء',
    'رابط الدواء',
    'وايتس (ر.س)',
    'حالة وايتس',
    'رابط وايتس',
    'المتحدة (ر.س)',
    'حالة المتحدة',
    'رابط المتحدة',
    'أرخص متجر',
    'أقل سعر (ر.س)',
    'أعلى سعر (ر.س)',
    'الفرق (ر.س)',
    'نسبة الفرق %',
    'سعر 100 مل (ر.س)',
    'عدد المتاجر المتوفرة',
    'دقة المطابقة',
    'ملاحظات',
    'آخر تحديث',
  ];

  const rows = products.map((p) => {
    const rec = prices[p.id];
    const hasRec = Boolean(rec);
    const dar = rec?.stores.daralamirat;
    const nice = rec?.stores.niceone;
    const nahdi = rec?.stores.nahdi;
    const co = rec?.stores.careoutlet;
    const dawaa = rec?.stores.dawaa;
    const whites = rec?.stores.whites;
    const united = rec?.stores.united;
    const sizeMl = extractNumericSizeMl(p);
    const packQty = extractPackQty(p.name);
    const spreadPct =
      rec?.spread != null && rec?.highestPrice && rec.highestPrice > 0 && rec.availableCount >= 2
        ? `${((rec.spread / rec.highestPrice) * 100).toFixed(1)}%`
        : '';
    const unit100 = sizeMl && rec?.lowestPrice ? ((rec.lowestPrice / sizeMl) * 100).toFixed(2) : '';

    return [
      p.id,
      p.name,
      p.brand,
      p.category,
      p.size,
      packQty ?? '',
      dar?.found ? dar.price : '',
      getStoreStatusLabel(dar, hasRec),
      dar?.url || '',
      nice?.found ? nice.price : '',
      nice?.found && nice.originalPrice ? nice.originalPrice : '',
      getStoreStatusLabel(nice, hasRec),
      nice?.url || '',
      nahdi?.found ? nahdi.price : '',
      nahdi?.found && nahdi.originalPrice ? nahdi.originalPrice : '',
      getStoreStatusLabel(nahdi, hasRec),
      nahdi?.url || '',
      co?.found ? co.price : '',
      co?.found && co.stockQty !== null ? co.stockQty : '',
      getStoreStatusLabel(co, hasRec),
      co?.url || '',
      dawaa?.found ? dawaa.price : '',
      getStoreStatusLabel(dawaa, hasRec),
      dawaa?.url || '',
      whites?.found ? whites.price : '',
      getStoreStatusLabel(whites, hasRec),
      whites?.url || '',
      united?.found ? united.price : '',
      getStoreStatusLabel(united, hasRec),
      united?.url || '',
      rec?.lowestStore ? STORE_META[rec.lowestStore].nameAr : '',
      rec?.lowestPrice ?? '',
      rec?.highestPrice ?? '',
      rec?.spread != null && rec.availableCount >= 2 ? rec.spread : '',
      spreadPct,
      unit100,
      rec?.availableCount ?? 0,
      getMatchQualityLabel(rec).label,
      buildProductNotes(p, rec),
      rec?.updatedAt ? new Date(rec.updatedAt).toLocaleString('ar-SA') : '',
    ]
      .map(escapeCsvCell)
      .join(',');
  });

  // UTF-8 BOM guarantees proper Arabic rendering inside Microsoft Excel
  const csvContent = '\uFEFF' + [headers.map(escapeCsvCell).join(','), ...rows].join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function detectBrandQuick(name: string): string {
  const n = name.toLowerCase();
  if (/لوريال|l['’]?oreal|ماتريكس|فيتامينو|ابسوليت|ابسولت|انفورسر|سيري اكسبرت|جلايكو جلوس/.test(n)) return 'لوريال باريس';
  if (/بوكيه/.test(n)) return 'بوكيه جارنيه';
  if (/غارني|جارني|garnier|الترا دو|اولترا دو/.test(n)) return 'غارنييه';
  if (/هيربل|هربل|هيربال|هريل/.test(n)) return 'هيربل إيسنسز';
  if (/صن\s*سيلك|صنصيلك|صانسيلك|صنسيلك|sunsilk/.test(n)) return 'صانسيلك';
  if (/دوف|dove/.test(n)) return 'دوف';
  if (/هيد\s*(&|اند|ان|)?\s*شولدر/.test(n)) return 'هيد آند شولدرز';
  if (/بانتين|pantene/.test(n)) return 'بانتين';
  if (/كلير|clear/.test(n)) return 'كلير';
  if (/تريسم|ترسيم|تريسيم|tresemme/.test(n)) return 'تريسمي';
  if (/فاتيكا|vatika/.test(n)) return 'فاتيكا';
  if (/كريم\s*سيلك|كريم\s*سلك|cream silk/.test(n)) return 'كريم سيلك';
  if (/كاماي|camay/.test(n)) return 'كاماي';
  return 'أخرى';
}

function detectCategoryQuick(name: string): string {
  const n = name.toLowerCase();
  if (/شامبو.*بلسم|بلسم.*شامبو|2\s*[*في×x]\s*1|عرض/.test(n)) return 'مجموعة / 2×1';
  if (/بلسم|conditioner|balm|س-كوند/.test(n)) return 'بلسم';
  if (/شامبو|shampoo/.test(n)) return 'شامبو';
  if (/كريم|cream/.test(n)) return 'كريم شعر';
  if (/بخاخ|spray/.test(n)) return 'بخاخ';
  if (/زيت|oil/.test(n)) return 'زيت شعر';
  if (/غسول/.test(n)) return 'غسول جسم';
  return 'عناية بالشعر';
}

function detectSizeQuick(name: string): string {
  const liter = name.match(/(\d+(?:\.\d+)?)\s*(?:لتر|ل|l)\b/i);
  if (liter && parseFloat(liter[1]) <= 5) return `${Math.round(parseFloat(liter[1]) * 1000)}مل`;
  const m =
    name.match(/(\d{2,4})\s*(?:مل|ملي|ml)\b/i) ||
    name.match(/(?:مل|ملي|ml)\s*(\d{2,4})/i) ||
    name.match(/\b(1500|1000|900|828|750|700|600|590|540|500|473|425|400|390|375|360|350|340|330|320|300|270|200|190|180|170|150|145|89)\b/);
  if (m) return `${m[1]}مل`;
  const gm = name.match(/(\d{2,4})\s*(?:جم|جرام|غ|g)\b/i);
  if (gm) return `${gm[1]}جم`;
  return '';
}

export function parseCatalogText(raw: string): ProductItem[] {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const items: ProductItem[] = [];
  const seen = new Set<string>();

  for (const line of lines) {
    // Support TSV (tab), CSV (comma), or semicolon
    let parts: string[] = [];
    if (line.includes('\t')) {
      parts = line.split('\t');
    } else if (line.includes(';')) {
      parts = line.split(';');
    } else if (line.includes(',')) {
      const idx = line.indexOf(',');
      parts = [line.slice(0, idx), line.slice(idx + 1)];
    } else {
      continue;
    }

    const id = parts[0]?.replace(/^["']|["']$/g, '').trim() || '';
    const name = parts.slice(1).join(' ').replace(/^["']|["']$/g, '').trim() || '';

    // Skip header lines
    if (!id || !name) continue;
    if (/^(my\s*id|id|barcode|الباركود|كود|رقم)/i.test(id)) continue;
    if (seen.has(id)) continue;
    seen.add(id);

    items.push({
      id,
      name,
      brand: detectBrandQuick(name),
      category: detectCategoryQuick(name),
      size: detectSizeQuick(name),
    });
  }

  return items;
}

export function isPlaceholderBarcodeName(name: string, id: string): boolean {
  const trimmed = (name || '').trim();
  return !trimmed || trimmed === id || /^منتج\s*باركود\s*/i.test(trimmed);
}

/**
 * Download a ready-to-fill Arabic RTL Excel (.xlsx) template with barcode column forced to text.
 */
export function downloadExcelTemplate(filename = 'rasad-upload-template.xlsx'): void {
  const headers = ['الباركود (My ID)', 'اسم المنتج (اختياري)'];
  const sampleRows = [
    ['3610340673801', 'شامبو لوريال باريس جليكو جلوس 400 مل'],
    ['3610340670992', 'شامبو لوريال باريس الفيف هيالورون بيور 200 مل'],
    ['6281006438828', 'شامبو شعر كلير 700 مل لتساقط الشعر رجال'],
  ];
  const ws = XLSX.utils.aoa_to_sheet([headers, ...sampleRows]);
  ws['!views'] = [{ rightToLeft: true }];
  ws['!cols'] = [{ wch: 22 }, { wch: 48 }];

  // Force barcode column (A) to text so Excel preserves EAN-13 digits without scientific notation
  for (let r = 1; r <= sampleRows.length; r++) {
    const ref = XLSX.utils.encode_cell({ r, c: 0 });
    if (ws[ref]) {
      ws[ref].t = 's';
      ws[ref].z = '@';
    }
  }
  // Format extra empty template rows (rows 5..100) as text in column A too
  for (let r = sampleRows.length + 1; r < 100; r++) {
    const ref = XLSX.utils.encode_cell({ r, c: 0 });
    ws[ref] = { t: 's', v: '', z: '@' };
  }

  const wb = XLSX.utils.book_new();
  wb.Workbook = { Views: [{ RTL: true }] };
  XLSX.utils.book_append_sheet(wb, ws, 'نموذج الرفع');
  XLSX.writeFile(wb, filename);
}

function normalizeBarcodeCell(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'number' && Number.isFinite(val)) {
    return val.toLocaleString('fullwide', { useGrouping: false }).trim();
  }
  const s = String(val).replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).trim();
  // Convert scientific notation string like "3.61034E+12" if encountered
  if (/^\d+(?:\.\d+)?e\+\d+$/i.test(s)) {
    const n = Number(s);
    if (Number.isFinite(n)) return n.toLocaleString('fullwide', { useGrouping: false }).trim();
  }
  return s.replace(/^["']|["']$/g, '').trim();
}

/**
 * Parse uploaded .xlsx, .xls, .csv, or .tsv file into deduplicated ProductItem[].
 * Supports both 2-column (barcode + name) and 1-column (barcode-only) spreadsheets.
 */
export async function parseCatalogSpreadsheet(file: File): Promise<ProductItem[]> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array', raw: false });
  const firstSheetName = wb.SheetNames[0];
  if (!firstSheetName) return [];
  const ws = wb.Sheets[firstSheetName];
  const grid = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '', raw: false });
  if (grid.length === 0) return [];

  let idCol = 0;
  let nameCol = 1;
  let startRow = 0;

  // Auto-detect header row and column positions
  const firstRow = (grid[0] || []).map((c) => String(c || '').trim().toLowerCase());
  const detectedIdIdx = firstRow.findIndex((h) =>
    /barcode|ean|sku|gtin|my\s*id|^id$|الباركود|باركود|كود|الرمز|رقم/.test(h)
  );
  const detectedNameIdx = firstRow.findIndex((h) =>
    /product|title|name|الاسم|اسم|المنتج|الصنف|وصف/.test(h)
  );
  if (detectedIdIdx >= 0 || detectedNameIdx >= 0) {
    startRow = 1;
    if (detectedIdIdx >= 0) idCol = detectedIdIdx;
    if (detectedNameIdx >= 0) nameCol = detectedNameIdx;
    else if (detectedIdIdx === 0 && firstRow.length > 1) nameCol = 1;
    else nameCol = -1;
  } else if (firstRow.length === 1) {
    nameCol = -1;
  }

  const items: ProductItem[] = [];
  const seen = new Set<string>();

  for (let r = startRow; r < grid.length; r++) {
    const row = grid[r];
    if (!Array.isArray(row) || row.length === 0) continue;
    const id = normalizeBarcodeCell(row[idCol]);
    if (!id || id.length < 4) continue;
    if (/^(my\s*id|id|barcode|الباركود|باركود|كود|رقم)/i.test(id)) continue;
    if (seen.has(id)) continue;
    seen.add(id);

    const rawName = nameCol >= 0 ? String(row[nameCol] ?? '').trim() : '';
    const finalName = rawName || `منتج باركود ${id}`;

    items.push({
      id,
      name: finalName,
      brand: rawName ? detectBrandQuick(rawName) : 'غير محدد',
      category: rawName ? detectCategoryQuick(rawName) : 'عناية بالشعر',
      size: rawName ? detectSizeQuick(rawName) : '',
    });
  }

  return items;
}

/**
 * Parse manual bulk barcodes pasted into a textarea.
 * Accepts barcodes separated by newlines, spaces, commas, or semicolons,
 * optionally accompanied by a product name after a tab.
 */
export function parseBarcodesText(raw: string): ProductItem[] {
  const items: ProductItem[] = [];
  const seen = new Set<string>();
  const lines = (raw || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  for (const line of lines) {
    // Line contains tab => treat as "barcode \t name"
    if (line.includes('\t')) {
      const parts = line.split('\t');
      const id = normalizeBarcodeCell(parts[0]);
      const rawName = parts.slice(1).join(' ').trim();
      if (!id || id.length < 4 || /^(my\s*id|id|barcode|الباركود|باركود)/i.test(id) || seen.has(id)) continue;
      seen.add(id);
      items.push({
        id,
        name: rawName || `منتج باركود ${id}`,
        brand: rawName ? detectBrandQuick(rawName) : 'غير محدد',
        category: rawName ? detectCategoryQuick(rawName) : 'عناية بالشعر',
        size: rawName ? detectSizeQuick(rawName) : '',
      });
      continue;
    }

    // Otherwise split by comma, semicolon, or whitespace
    const tokens = line
      .split(/[\s,;،]+/)
      .map((t) => normalizeBarcodeCell(t))
      .filter((t) => t.length >= 4 && /^[A-Za-z0-9\-_]+$/.test(t));

    for (const id of tokens) {
      if (/^(myid|id|barcode|code|ean|sku)$/i.test(id) || seen.has(id)) continue;
      seen.add(id);
      items.push({
        id,
        name: `منتج باركود ${id}`,
        brand: 'غير محدد',
        category: 'عناية بالشعر',
        size: '',
      });
    }
  }

  return items;
}

export function formatSar(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return value.toFixed(2);
}

export function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return '';
  const diffSec = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return 'الآن';
  const min = Math.round(diffSec / 60);
  if (min < 60) return `منذ ${min} د`;
  const hr = Math.round(min / 60);
  if (hr < 24) return `منذ ${hr} س`;
  const days = Math.round(hr / 24);
  return `منذ ${days} ي`;
}

export { STORE_KEYS };
