# شهم — إدارة عمولات جروب واتساب

إدارة محافظ الكباتن ومطابقة عمولات الجروب، مع مساحات منفصلة للكابتن والمحاسب والإدارة.

## الصفحات

- `artifacts/shahm-passenger/src/pages/home.tsx` — تسجيل الدخول وطلب إنشاء الحساب.
- `artifacts/shahm-passenger/src/pages/admin.tsx` — إدارة الحسابات والعمولات ومحفظة الجروب والبوت.
- `artifacts/shahm-passenger/src/pages/accountant.tsx` — تحويل الأرصدة وتسجيل العمولة يدوياً.
- `artifacts/shahm-passenger/src/pages/captain.tsx` — محفظة الكابتن وسجل حركاته فقط.
- `artifacts/api-server/src/routes/shahm.ts` — واجهات API محمية حسب الدور.
- `artifacts/api-server/src/lib/inventory-bot.ts` — مطابقة رسائل الطلب والتأكيد ولايك المنتج.

## التشغيل محلياً

المتطلبات: Node.js 20 أو أحدث، pnpm 9 أو أحدث، وPostgreSQL.

```bash
pnpm install
pnpm --filter @workspace/db run push
pnpm --filter @workspace/api-spec run codegen
pnpm run typecheck
pnpm --filter @workspace/api-server run dev
pnpm --filter @workspace/shahm-passenger run dev
```

## إعدادات الخادم

ضع القيم في أسرار بيئة الخادم، وليس في ملفات المصدر أو واجهة المستخدم:

```env
DATABASE_URL=postgresql://...
PORT=5000
ADMIN_KEY=مفتاح-إدارة-عشوائي-وقوي
GREEN_API_URL=https://your-instance.api.greenapi.com
GREEN_API_INSTANCE_ID=your-instance-id
GREEN_API_TOKEN=your-instance-token
GREEN_API_WEBHOOK_TOKEN=secret-webhook-token
```

لا ترسل مفاتيح Green-API في المحادثات ولا ترفع ملف `.env` إلى GitHub. إذا انكشف مفتاح، ألغِه ودوّره من لوحة Green-API.

## النشر على Railway

تُبنى واجهة الويب والخادم من أوامر الجذر `build` و`start`، ويعمل فحص الصحة على `/api/healthz`. اربط الخدمة بقاعدة PostgreSQL الدائمة نفسها عبر `DATABASE_URL`، مع `ADMIN_KEY` ومتغيرات GREEN-API بعد تدوير أي رمز انكشف. عند التشغيل ينشئ الخادم جدول الحالة فقط إذا لم يكن موجوداً؛ لا يعيد إنشاء قاعدة البيانات ولا يمسح البيانات عند التحديث.

بعد إصدار النطاق العام للخدمة، سجّل Webhook على `https://<domain>/api/green-api/webhook`، واضبط رمز المصادقة نفسه في `GREEN_API_WEBHOOK_TOKEN`. يقبل إعداد المجموعة رقماً أو معرف WhatsApp كاملاً، ويحوّل الرقم إلى `@g.us`. لا يتعامل البوت مع الرسائل ولا يحذفها إلا عندما يطابق `chatId` معرف المجموعة المحفوظ حرفياً. لا يُفعّل البوت قبل التأكد من أن رمز API جديد وسري، وأن الإنستانس متصل والجروب مضبوط من لوحة الإدارة.

## تشغيل بوت الجرد

1. اربط رقم واتساب الأدمن بإنستانس GREEN-API واجعله مشرفاً في الجروب؛ صلاحية المشرف مطلوبة لحذف رسائل الأعضاء.
2. اضبط `GREEN_API_URL` و`GREEN_API_INSTANCE_ID` و`GREEN_API_TOKEN` و`GREEN_API_WEBHOOK_TOKEN` كأسرار على خادم API.
3. اضبط Webhook URL في لوحة GREEN-API على `https://<domain>/api/green-api/webhook`، واختر مصادقة Bearer باستخدام `GREEN_API_WEBHOOK_TOKEN`، وفعّل incoming-message webhooks.
4. من الإدارة، أدخل معرّف الجروب الذي ينتهي بـ `@g.us` ورقم واتساب الأدمن، ثم افحص حالة اتصال البوت.
5. اكتب نوع الطلب وسعره في رسالة المنتج، مثل `راكب 10` أو `أوردر 15`. إذا احتوت الرسالة أرقاماً أخرى، اكتب السعر بوضوح مثل `السعر 15`.
6. يرد المستهلك على رسالة الطلب بكلمة `تم`. يفحص البوت كفاية الرصيد؛ وإذا لم يكفِ يحذف الرد ويرسل تنبيه شحن في الجروب. عند وضع المنتج 👍 على رد المستهلك، يخصم النظام العمولة ويضيفها لمحفظة المنتج مرة واحدة.

العمولة محسوبة لكل 5 دنانير من السعر: الراكب والـ«برايفت» بسعر 0.75 د.أ، والأوردر بسعر 1 د.أ. الأسعار الافتراضية قابلة للتعديل من الإدارة. أرضية الجروب الافتراضية 0.50 د.أ، قابلة للتعديل، وتُخصم مرة أسبوعياً من محفظة الجروب يوم الخميس 11:59 مساءً بتوقيت عمّان.

GREEN-API يوثق حذف رسالة الجروب للجميع خلال 60 ساعة من إرسالها. يلزم أن تكون بيانات الحساب صحيحة والإنستانس متصلاً وأن يصل الـWebhook علناً عبر HTTPS؛ لوحة الحالة تتحقق من اتصال الإنستانس، لكنها لا تستطيع اختبار صلاحيات الجروب أو محاكاة رسالة حقيقية دون تشغيل الرقم.
