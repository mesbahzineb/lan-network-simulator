# محاكي إعداد الشبكات المحلية — LAN Network Simulator (PWA)

إعداد: **الأستاذة مصباح زينب** — ثانوية الرياضيات - الصادق حماني -

## محتويات النسخة النهائية (PWA)
- `index.html`: الواجهة الرئيسية للمحاكي وبيئة Windows 11 Pro.
- `manifest.json`: بيانات تثبيت التطبيق (`display: standalone`) والأيقونات والاختصارات.
- `sw.js`: Service Worker للتخزين المؤقت (Cache API) والعمل الكامل دون إنترنت.
- `pwa-app.js`: تسجيل Service Worker، زر التثبيت لـ Edge/Android، إرشاد iOS Safari، التخزين الدائم عبر IndexedDB، ودعم اللمس والتكبير بإصبعين (Pinch-to-Zoom).
- `pwa-responsive.css`: التصميم المتجاوب للهواتف والأجهزة اللوحية والحواسيب وشاشة التشغيل.
- `icons/`: أيقونات التطبيق PNG بجميع المقاسات المطلوبة (بما فيها `192x192` و`512x512` و`apple-touch-icon.png`) و`icon.svg`.
- `.nojekyll`: لتعطيل معالجة Jekyll عند النشر على GitHub Pages.

## خطوات النشر المجاني على GitHub Pages (HTTPS)
1. أنشئ حساباً مجانياً على https://github.com ثم أنشئ مستودعاً جديداً (مثلاً `lan-network-simulator`).
2. ارفع جميع محتويات مجلد `netlab-pro-simulator-pwa` مباشرة إلى جذر المستودع (`index.html`, `manifest.json`, `sw.js`, `pwa-app.js`, `pwa-responsive.css`, `.nojekyll`, ومجلد `icons`).
3. ادخل إلى **Settings** ← **Pages**.
4. تحت **Build and deployment** اختر **Source: Deploy from a branch**، ثم اختر الفرع `main` والمجلد `/ (root)` واضغط **Save**.
5. بعد دقيقة واحدة سيظهر رابط التطبيق المجاني بصيغة HTTPS مثل:
   `https://<username>.github.io/lan-network-simulator/`

## التثبيت على الأجهزة المختلفة
- **Windows 7 / 10 / 11 (Microsoft Edge أو Chrome):** افتح الرابط ← اضغط زر **⬇ تثبيت التطبيق** في الشريط العلوي (أو أيقونة التثبيت في شريط العنوان) ← **Install**.
- **Android (Chrome):** افتح الرابط ← اضغط **⬇ تثبيت التطبيق** أو قائمة المتصفح `⋮` ← **Add to Home screen / Install app**.
- **iPhone وiPad (Safari):** افتح الرابط في Safari ← اضغط زر المشاركة **Share** ← اختر **Add to Home Screen**.
