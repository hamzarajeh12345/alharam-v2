import { useState } from 'react';
import { ArrowUpRight, BarChart3, CircleDollarSign, Plus, RefreshCw, Users } from 'lucide-react';
import {
  getGetAccountantMeQueryKey,
  useAccountantRemoveFromGroup,
  useCreateCommissionEntry,
  useGetAccountantMe,
  useSendAccountantBalance,
} from '@workspace/api-client-react';
import { Shell } from '@/components/shell';
import {
  AccountantCaptainRows,
  Button,
  Empty,
  Feedback,
  Field,
  Loading,
  Metric,
  money,
  Panel,
  SectionTitle,
  SelectField,
} from '@/components/shahm-ui';

export default function Accountant() {
  const me = useGetAccountantMe({ query: { queryKey: getGetAccountantMeQueryKey(), retry: 1 } });
  const send = useSendAccountantBalance();
  const commission = useCreateCommissionEntry();
  const remove = useAccountantRemoveFromGroup();
  const [transfer, setTransfer] = useState({ phone: '', amount: '' });
  const [entry, setEntry] = useState({
    consumerPhone: '',
    producerPhone: '',
    category: 'passengers' as 'passengers' | 'orders',
    price: '',
  });
  const [feedback, setFeedback] = useState('');
  const done = (text: string) => {
    setFeedback(text);
    window.setTimeout(() => setFeedback(''), 3500);
  };

  if (me.isLoading) return <Shell role="accountant" title="محفظة المحاسب"><Loading lines={6} /></Shell>;
  if (me.isError || !me.data) {
    return <Shell role="accountant" title="محفظة المحاسب"><Panel>
      <p className="font-bold text-destructive">تعذر تحميل محفظة المحاسب.</p>
      <Button className="mt-3" onClick={() => me.refetch()}><RefreshCw size={16} />إعادة المحاولة</Button>
    </Panel></Shell>;
  }

  const data = me.data;
  const submitTransfer = (event: React.FormEvent) => {
    event.preventDefault();
    send.mutate(
      { data: { phone: transfer.phone, amount: Number(transfer.amount) } },
      {
        onSuccess: () => {
          done('تم إرسال الرصيد وتحديث المحفظة');
          setTransfer({ phone: '', amount: '' });
          me.refetch();
        },
        onError: () => done('تعذر تحويل الرصيد'),
      },
    );
  };
  const submitEntry = (event: React.FormEvent) => {
    event.preventDefault();
    commission.mutate(
      {
        data: {
          consumerPhone: entry.consumerPhone,
          producerPhone: entry.producerPhone,
          category: entry.category,
          price: Number(entry.price),
        },
      },
      {
        onSuccess: (result) => {
          done(`تم تسجيل عمولة ${money(result.amount)}`);
          setEntry({ consumerPhone: '', producerPhone: '', category: 'passengers', price: '' });
          me.refetch();
        },
        onError: () => done('تعذر تسجيل العمولة، تحقق من الرصيد والأرقام'),
      },
    );
  };
  const removeCaptain = (phone: string) => remove.mutate(
    { data: { phone } },
    {
      onSuccess: () => { done('تم إخراج الكابتن من المجموعة'); me.refetch(); },
      onError: () => done('تعذر إخراج الكابتن'),
    },
  );

  return <Shell role="accountant" title="محفظة المحاسب">
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div><p className="mb-1 text-sm font-bold text-primary">مساحة المحاسب</p><h2 className="text-3xl font-extrabold">أهلاً، {data.name}</h2><p className="mt-2 text-sm text-muted-foreground">تابع المحافظ وسجّل تحويل العمولة بين الكابتنين.</p></div>
      <span className="rounded-xl border bg-card px-3 py-2 font-mono text-xs text-muted-foreground">{data.phone}</span>
    </div>
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <Metric label="الرصيد المتاح" value={money(data.balance)} icon={CircleDollarSign} tone="accent" />
      <Metric label="وحدات الركاب / برايفت" value={data.totals.passengers} icon={Users} />
      <Metric label="وحدات الأوردرات" value={data.totals.orders} icon={BarChart3} tone="blue" />
      <Metric label="عدد الكباتن" value={data.captains.length} icon={Users} />
    </div>
    <div className="mt-6 grid gap-6 xl:grid-cols-[1.15fr_.85fr]">
      <Panel>
        <SectionTitle eyebrow="المحافظ" title="كباتن الجروب" />
        {data.captains.length
          ? <AccountantCaptainRows accounts={data.captains} onRemove={removeCaptain} />
          : <Empty text="لا توجد حسابات كباتن" />}
      </Panel>
      <div className="grid content-start gap-6">
        <Panel>
          <SectionTitle eyebrow="تحويل مباشر" title="إرسال رصيد" />
          <form id="transfer" onSubmit={submitTransfer} className="grid gap-3">
            <Field label="رقم الكابتن" value={transfer.phone} onChange={(event) => setTransfer({ ...transfer, phone: event.target.value })} required />
            <Field label="المبلغ (د.أ)" type="number" min="0.01" step="0.01" value={transfer.amount} onChange={(event) => setTransfer({ ...transfer, amount: event.target.value })} required />
            <Button type="submit" disabled={send.isPending}><ArrowUpRight size={17} />{send.isPending ? 'جارٍ التحويل...' : 'إرسال الرصيد'}</Button>
          </form>
        </Panel>
        <Panel>
          <SectionTitle eyebrow="تسجيل يدوي" title="إضافة عمولة" />
          <p className="mb-4 text-sm leading-6 text-muted-foreground">تحسب العمولة لكل 5 د.أ من السعر، ثم تُخصم من المستهلك وتُضاف للمنتج.</p>
          <form id="commission" onSubmit={submitEntry} className="grid gap-3">
            <Field label="رقم المستهلك" type="tel" value={entry.consumerPhone} onChange={(event) => setEntry({ ...entry, consumerPhone: event.target.value })} required />
            <Field label="رقم المنتج" type="tel" value={entry.producerPhone} onChange={(event) => setEntry({ ...entry, producerPhone: event.target.value })} required />
            <SelectField label="نوع الطلب" value={entry.category} onChange={(event) => setEntry({ ...entry, category: event.target.value as typeof entry.category })}>
              <option value="passengers">راكب / برايفت</option>
              <option value="orders">أوردر</option>
            </SelectField>
            <Field label="سعر الطلب (د.أ)" type="number" min="0.01" step="0.01" value={entry.price} onChange={(event) => setEntry({ ...entry, price: event.target.value })} required />
            <Button type="submit" disabled={commission.isPending}><Plus size={17} />{commission.isPending ? 'جارٍ التسجيل...' : 'حفظ العمولة'}</Button>
          </form>
        </Panel>
      </div>
    </div>
    <Feedback text={feedback} />
  </Shell>;
}
