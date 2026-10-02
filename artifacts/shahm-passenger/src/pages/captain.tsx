import { useState } from 'react';
import { BarChart3, CircleDollarSign, RefreshCw, Users, WalletCards } from 'lucide-react';
import {
  getGetCaptainMeQueryKey,
  useCreateTopupRequest,
  useGetCaptainMe,
} from '@workspace/api-client-react';
import { Shell } from '@/components/shell';
import {
  Button, Empty, Field, Feedback, LedgerRows, Loading, Metric, money, Panel, SectionTitle,
  SelectField,
} from '@/components/shahm-ui';

export default function Captain() {
  const me = useGetCaptainMe({ query: { queryKey: getGetCaptainMeQueryKey(), retry: 1 } });
  const topupRequest = useCreateTopupRequest();
  const [topup, setTopup] = useState({ amount: '', note: '', receiptUrl: '' });
  const [paymentMethodId, setPaymentMethodId] = useState('');
  const [topupFeedback, setTopupFeedback] = useState('');
  const showTopupFeedback = (text: string) => {
    setTopupFeedback(text);
    window.setTimeout(() => setTopupFeedback(''), 4000);
  };

  if (me.isLoading) return <Shell role="captain" title="محفظتي"><Loading lines={6} /></Shell>;
  if (me.isError || !me.data) return <Shell role="captain" title="محفظتي"><Panel><p className="font-bold text-destructive">تعذر تحميل الملف المالي.</p><Button className="mt-3" onClick={() => me.refetch()}><RefreshCw size={16} />إعادة المحاولة</Button></Panel></Shell>;
  const data = me.data;
  const selectedPaymentMethod = data.paymentMethods.find((method) => method.id === paymentMethodId) ?? data.paymentMethods[0];
  const submitTopup = (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedPaymentMethod) {
      showTopupFeedback('لا توجد طريقة دفع متاحة، تواصل مع الإدارة');
      return;
    }
    topupRequest.mutate(
      { data: { amount: Number(topup.amount), note: topup.note.trim() || undefined, paymentMethodId: selectedPaymentMethod.id, receiptUrl: topup.receiptUrl.trim() } },
      {
        onSuccess: () => {
          showTopupFeedback('تم إرسال طلب الشحن إلى الإدارة والمحاسبة، بانتظار الموافقة.');
          setTopup({ amount: '', note: '', receiptUrl: '' });
          me.refetch();
        },
        onError: () => showTopupFeedback('تعذر إرسال طلب الشحن، حاول من جديد'),
      },
    );
  };
  return <Shell role="captain" title="محفظتي">
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div><p className="mb-1 text-sm font-bold text-primary">مساحة الكابتن</p><h2 className="text-3xl font-extrabold">{data.name}</h2><p className="mt-2 font-mono text-sm text-muted-foreground">{data.phone}</p></div>
      <span className={`rounded-xl px-3 py-2 text-xs font-bold ${data.removedFromGroup ? 'bg-destructive/10 text-destructive' : 'bg-primary/10 text-primary'}`}>{data.removedFromGroup ? 'خارج المجموعة' : 'داخل المجموعة'}</span>
    </div>
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <a href="#topup" className="block rounded-2xl transition hover:brightness-[.97] focus:outline-none focus:ring-2 focus:ring-primary/40" aria-label="اضغط لطلب شحن رصيد">
        <div className="relative">
          <Metric label="الرصيد الحالي — اضغط لطلب الشحن" value={money(data.balance)} icon={WalletCards} tone="accent" />
          <span className="absolute bottom-4 left-4 rounded-lg bg-primary px-2 py-1 text-[11px] font-bold text-primary-foreground shadow-sm">+ شحن رصيد</span>
        </div>
      </a>
      <Metric label="وحدات الركاب / برايفت" value={data.stats.passengers} icon={Users} />
      <Metric label="وحدات الأوردرات" value={data.stats.orders} icon={BarChart3} tone="blue" />
      <Metric label="إجمالي العمولات" value={money(data.stats.totalCommission)} icon={CircleDollarSign} />
    </div>
    <Panel id="topup" className="mt-6">
      <SectionTitle eyebrow="طلب شحن رصيد" title="اطلب شحن محفظتك" />
      <p className="mb-4 text-sm leading-6 text-muted-foreground">يُرسل طلبك إلى غرفة الإدارة والمحاسبة، ويُضاف الرصيد بعد الموافقة عليه.</p>
      <form onSubmit={submitTopup} className="grid max-w-md gap-3">
        <Field label="المبلغ المطلوب (د.أ)" type="number" min="0.01" step="0.01" value={topup.amount} onChange={(event) => setTopup({ ...topup, amount: event.target.value })} required />
        <SelectField label="طريقة الدفع" value={selectedPaymentMethod?.id ?? ''} onChange={(event) => setPaymentMethodId(event.target.value)} required disabled={!data.paymentMethods.length}>
          {!data.paymentMethods.length && <option value="">لا توجد طرق دفع متاحة</option>}
          {data.paymentMethods.map((method) => <option key={method.id} value={method.id}>{method.name}</option>)}
        </SelectField>
        {selectedPaymentMethod && <div className="rounded-lg border bg-muted/40 p-3 text-sm"><b className="block">{selectedPaymentMethod.name}</b><p className="mt-1 whitespace-pre-line text-muted-foreground">{selectedPaymentMethod.details}</p></div>}
        <Field label="رابط صورة الوصل (مطلوب)" type="url" value={topup.receiptUrl} onChange={(event) => setTopup({ ...topup, receiptUrl: event.target.value })} placeholder="https://... صورة الحوالة" required />
        <Field label="ملاحظة (اختياري)" value={topup.note} onChange={(event) => setTopup({ ...topup, note: event.target.value })} placeholder="مثال: شحن أسبوعي" />
        <Button type="submit" disabled={topupRequest.isPending || !selectedPaymentMethod}><CircleDollarSign size={17} />{topupRequest.isPending ? 'جارٍ الإرسال...' : 'إرسال طلب الشحن'}</Button>
        <Feedback text={topupFeedback} error={topupFeedback.startsWith('تعذر')} />
      </form>
    </Panel>
    <Panel id="ledger" className="mt-6">
      <SectionTitle eyebrow="سجل الحركات" title="عمليات الجرد والمحفظة" action={<span className="text-xs font-bold text-muted-foreground">{data.ledger.length} حركة</span>} />
      {data.ledger.length ? <LedgerRows entries={data.ledger} /> : <Empty text="لا توجد عمليات مسجلة على حسابك" />}
    </Panel>
  </Shell>;
}
