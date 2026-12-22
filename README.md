# رصد الأسعار

مقارنة أسعار منتجات العناية في دار الأميرات ونايس ون والنهدي وأوت لت العناية.

| | |
|---|---|
| `server/core.ts`, `server/scrapers.ts`, `server/matcher.ts` | المحرك (مشترك بين الويب والموبايل) |
| `server.ts` | نسخة الويب: Express وحفظ على القرص |
| `src/` | الواجهة (مشتركة) |
| `src/mobile/` | تشغيل المحرك داخل الهاتف، الحفظ المحلي، والتحديث التلقائي |

**الويب:** `npm install` ثم `npm run dev` (http://localhost:3000)، وللإنتاج `npm run build` ثم `NODE_ENV=production npm start`.

**الموبايل:** أي push على `main` يُختبر ثم يصل للهواتف كتحديث تلقائي. ملف APK جديد مطلوب فقط عند تغيير `android/` أو إضافة إضافة native، ووقتها ارفع `minApk` في `ota.json`.

**الاختبارات:** `npm test` للمحرك، `npm run test:phone` للواجهة، و`apk.yml` على محاكي أندرويد فعلي.
