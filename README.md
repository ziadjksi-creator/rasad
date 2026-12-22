# رصد الأسعار — تطبيق الموبايل

التطبيق نفسه بيتعدّل في Google AI Studio (المستودع [rasad-studio](https://github.com/ziadjksi-creator/rasad-studio)). المستودع ده فيه طبقة الموبايل بس.

**إزاي التحديث بيوصل:** تعديل في AI Studio ثم Push to GitHub ← بناء واختبار تلقائي ← الموبايل ينزل الإصدار الجديد لوحده. لو الاختبار فشل، الموبايل يفضل على آخر إصدار سليم.

| | |
|---|---|
| `phone/engine.worker.ts`, `phone/shims/` | تشغيل `server.ts` بتاع AI Studio زي ما هو داخل الموبايل |
| `phone/overlay/` | البحث بالباركود المضبوط (نايس ون ودار الأميرات) وتشديد المطابقة بالاسم |
| `phone/ui.ts`, `phone/phone.css` | البطاقات، زر الرجوع، مشاركة الملفات |
| `phone/updates.ts` | التحديث التلقائي |

**تشغيل محلي:** `npm install`، `npm run studio`، `npm run build`، ثم `npm test` و`npm run test:phone`.

ملف APK جديد مطلوب فقط عند تغيير `android/` أو إضافة مكتبة native، ووقتها ارفع `minApk` في `ota.json`.
