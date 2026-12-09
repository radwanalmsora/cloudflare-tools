# Cloudflare Tools لـ VS Code (الدليل بالعربية)

إضافة (غير رسمية) لإدارة حساب Cloudflare من داخل VS Code: **DNS وSSL/TLS والكاش والحماية وWorkers وPages وKV وD1 وR2**، مع معاينة للتغييرات وتحليل للمخاطر ونسخ احتياطية قبل أي عملية خطرة.

> الإضافة غير تابعة لشركة Cloudflare ولا مدعومة منها. الإصدار **0.1.0** كل أزراره تستدعي Cloudflare API أو Wrangler فعلياً. ما لم يُنفَّذ بعد مذكور في `ROADMAP.md` ولم أضع له أزراراً شكلية.

## طريقة الاستخدام
1. أنشئ **API Token** من: `dash.cloudflare.com ← My Profile ← API Tokens` بأقل صلاحيات تحتاجها (الجدول في `README.md`).
2. من شريط الأنشطة اختر أيقونة **Cloudflare** ثم **Add API Token**.
3. يُحفظ التوكن في **SecretStorage** (سلسلة مفاتيح نظام التشغيل)، ولا يُكتب في الإعدادات أو السجلات أو النسخ الاحتياطية.

## كيف تبني ملف VSIX وتنشره على GitHub Actions
1. أنشئ مستودعاً جديداً على GitHub، وارفع محتوى هذا المجلد كما هو (يجب أن يكون `package.json` في جذر المستودع).
2. افتح تبويب **Actions**، سيعمل workflow باسم **Build VSIX** تلقائياً عند أول `push` (أو شغّله يدوياً بزر *Run workflow*).
3. بعد نجاحه افتح التشغيل ← **Artifacts** ← حمّل `cloudflare-tools-vsix` وفك الضغط لتجد `cloudflare-tools.vsix`.
4. للحصول على **Release** تلقائي: أنشئ وسم `git tag v0.1.0 && git push origin v0.1.0` وسيُرفق الملف بالإصدار.
5. للتثبيت: في VS Code ← Extensions ← `...` ← **Install from VSIX**.
6. للنشر في Marketplace: غيّر `publisher` في `package.json` إلى اسم الناشر الذي أنشأته في Visual Studio Marketplace، ثم استخدم `vsce publish` برمز PAT الخاص بك.

## ما يعمل في 0.1.0
لوحة تحكم بصحة الحساب · إدارة DNS كاملة (إضافة/تعديل/حذف/نسخ، استيراد وتصدير CSV وJSON وBIND، فحص التكرار والقيم غير الصالحة، مقارنة نطاقين) · **Change Intelligence** قبل حذف السجلات · SSL/TLS مع فحص حي للشهادة · الكاش (Purge بكل الأنواع، إعدادات، Cache Inspector) · الحماية (IP Access Rules وBot Fight Mode ومحلل الإعدادات) · Workers (عرض/حذف/نشر/تشغيل محلي/Live Tail عبر Wrangler) · Pages (نشر، إعادة محاولة، Rollback، سجلات، متغيرات، نطاقات) · KV كامل · D1 مع محرر SQL وحماية DROP/DELETE · R2 (Buckets) · API Explorer · نسخ احتياطي واستعادة · محلل المشروع (أخطاء Wrangler والأسرار والـ Bindings) · عدة حسابات وملفات تعريف.

## ما لم يُنفَّذ بعد (بصراحة)
قواعد WAF وRate Limiting وCache Rules، لوحات Analytics، متصفح ملفات R2 (يحتاج S3 API)، Zero Trust، Audit Logs والتنبيهات، مساعد الذكاء الاصطناعي، وتلوين/إكمال تلقائي في محرر SQL. التفاصيل والجدول الكامل في `ROADMAP.md`.

## ملاحظات مهمة
* النسخ الاحتياطي **جزئي**: الشهادات وقواعد الـ WAF وأكواد Workers لا تُستعاد من JSON. الاستعادة تُنشئ سجلات DNS الناقصة فقط ولا تحذف شيئاً.
* بعض الميزات تعتمد على خطة الحساب وصلاحيات التوكن، وتظهر رسالة Cloudflare كما هي عند عدم التوفر.
* تعمل على Windows وmacOS وLinux وبيئات SSH وWSL وCodespaces. المتصفح (vscode.dev) غير مدعوم حالياً.
* الشعار تصميم أصلي مستوحى من فكرة السحابة، وليس شعار Cloudflare الرسمي، تجنباً لمخالفة العلامة التجارية.
