import { useState } from 'react';
import { ArrowUpRight, BarChart3, CircleDollarSign, Plus, RefreshCw, Users } from 'lucide-react';
import {
  getGetAccountantMeQueryKey,
  getGetAccountantSignupRequestsQueryKey,
  getGetAccountantTopupRequestsQueryKey,
  useAccountantApproveSignupRequest,
  useAccountantApproveTopupRequest,
  useAccountantRejectSignupRequest,
  useAccountantRejectTopupRequest,
  useAccountantRemoveFromGroup,
  useCreateCommissionEntry,
  useGetAccountantMe,
  useGetAccountantSignupRequests,
  useGetAccountantTopupRequests,
  useSendAccountantBalance,
} from '@workspace/api-client-react';
import { Shell } from '@/components/shell';
import {
  AccountantCaptainRows,
  Button,
  CaptainAccountStatementButton,
  Empty,
  errorMessage,
  Toast,
  Field,
  LedgerRows,
  Loading,
  Metric,
  money,
  Panel,
  SectionTitle,
  SelectField,
  TopupRow,
} from '@/components/haram-ui';
import type { TopupRequest } from '@workspace/api-client-react';
import { SignupRow } from '@/components/haram-ui';

export default function Accountant() {
  const me = useGetAccountantMe({ query: { queryKey: getGetAccountantMeQueryKey(), retry: 1 } });
  const send = useSendAccountantBalance();
  const commission = useCreateCommissionEntry();
  const remove = useAccountantRemoveFromGroup();
  const topupRequests = useGetAccountantTopupRequests({ query: { queryKey: getGetAccountantTopupRequestsQueryKey(), retry: 1 } });
  const signupRequests = useGetAccountantSignupRequests({ query: { queryKey: getGetAccountantSignupRequestsQueryKey(), retry: 1 } });
  const approveTopup = useAccountantApproveTopupRequest();
  const rejectTopup = useAccountantRejectTopupRequest();
  const approveSignup = useAccountantApproveSignupRequest();
  const rejectSignup = useAccountantRejectSignupRequest();
  const resolveSignup = (id: string, approveRequest: boolean) => {
    const mutation = approveRequest ? approveSignup : rejectSignup;
    mutation.mutate({ id }, {
      onSuccess: () => {
        done(approveRequest ? 'تم قبول انضمام الكابتن' : 'تم رفض طلب الانضمام');
        signupRequests.refetch();
        me.refetch();
      },
      onError: (error) => done(errorMessage(error, 'تعذر تنفيذ طلب الانضمام')),
    });
  };
  const resolveTopup = (request: TopupRequest, approveRequest: boolean) => {
    const mutation = approveRequest ? approveTopup : rejectTopup;
    mutation.mutate({ id: request.id }, {
      onSuccess: () => {
        done(approveRequest ? `تم اعتماد طلب شحن ${request.name}` : 'تم رفض طلب الشحن');
        topupRequests.refetch();
        me.refetch();
      },
      onError: (error) => done(errorMessage(error, 'تعذر تنفيذ طلب الشحن')),
    });
  };
  const [transfer, setTransfer] = useState({ phone: '', amount: '' });
  const [entry, setEntry] = useState({
    consumerPhone: '',
    producerPhone: '',
    category: 'passengers' as 'passengers' | 'rearSeats' | 'orders',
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
        onError: (error) => done(errorMessage(error, 'تعذر تحويل الرصيد')),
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
        onError: (error) => done(errorMessage(error, 'تعذر تسجيل العمولة، تحقق من الرصيد والأرقام')),
      },
    );
  };
  const removeCaptain = (phone: string) => remove.mutate(
    { data: { phone } },
    {
      onSuccess: () => { done('تم إخراج الكابتن من المجموعة'); me.refetch(); },
      onError: (error) => done(errorMessage(error, 'تعذر إخراج الكابتن')),
    },
  );

  return <Shell role="accountant" title="محفظة المحاسب">
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div><p className="mb-1 text-sm font-bold text-primary">مساحة المحاسب</p><h2 className="text-3xl font-extrabold">أهلاً، {data.name}</h2><p className="mt-2 text-sm text-muted-foreground">تابع المحافظ وسجّل تحويل العمولة بين الكابتنين.</p></div>
      <span className="rounded-xl border bg-card px-3 py-2 font-mono text-xs text-muted-foreground">{data.phone}</span>
    </div>
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-6">
      <Metric label="الرصيد المتاح" value={money(data.balance)} icon={CircleDollarSign} tone="accent" />
      <Metric label="وحدات الركاب / برايفت" value={data.totals.passengers} icon={Users} />
      <Metric label="وحدات الكراسي الخلفية" value={data.totals.rearSeats} icon={Users} tone="blue" />
      <Metric label="وحدات الأوردرات" value={data.totals.orders} icon={BarChart3} tone="blue" />
      <Metric label="عدد الكباتن" value={data.captains.length} icon={Users} />
      <Metric label="شحنات هذا الأسبوع" value={money(data.weeklyTopupOutflow)} icon={CircleDollarSign} />
    </div>
    <Panel className="mt-6">
      <SectionTitle eyebrow="حركات محفظتك" title="سجل المحاسب" />
      {data.ledger.length ? <LedgerRows entries={data.ledger} /> : <Empty text="لا توجد حركات على محفظتك بعد" />}
    </Panel>
    <div className="mt-6 grid gap-6 xl:grid-cols-[1.15fr_.85fr]">
      <Panel>
        <SectionTitle
          eyebrow="المحافظ"
          title="كباتن الجروب"
          action={<CaptainAccountStatementButton captains={data.captains} />}
        />
        {data.captains.length
          ? <AccountantCaptainRows accounts={data.captains} onRemove={removeCaptain} />
          : <Empty text="لا توجد حسابات كباتن" />}
      </Panel>
      <div className="grid content-start gap-6">
        <Panel>
          <SectionTitle eyebrow="طلبات المحافظ" title="طلبات شحن الرصيد" action={<Button variant="soft" onClick={() => topupRequests.refetch()} disabled={topupRequests.isFetching}><RefreshCw size={16} />{topupRequests.isFetching ? 'جارٍ التحديث...' : 'تحديث'}</Button>} />
          {topupRequests.isLoading ? <Loading /> : topupRequests.isError ? <div className="flex items-center justify-between gap-4"><p className="font-bold text-destructive">تعذر تحميل طلبات الشحن.</p><Button variant="soft" onClick={() => topupRequests.refetch()}><RefreshCw size={16} />إعادة المحاولة</Button></div> : topupRequests.data?.length ? <div className="grid gap-3">{topupRequests.data.map((request) => <TopupRow key={request.id} request={request} disabled={approveTopup.isPending || rejectTopup.isPending} onApprove={() => resolveTopup(request, true)} onReject={() => resolveTopup(request, false)} />)}</div> : <Empty text="لا توجد طلبات شحن معلقة" />}
          <p className="mt-3 text-xs leading-6 text-muted-foreground">طلبات الشحن تظهر للإدارة والمحاسب. إذا اعتمدها المحاسب يُخصم المبلغ من محفظته ويُسجل بالسالب؛ اعتماد الإدارة لا يخصم من محفظة المحاسب.</p>
        </Panel>
        <Panel>
          <SectionTitle eyebrow="طلبات الانضمام" title="انضمام كباتن جدد" action={<Button variant="soft" onClick={() => signupRequests.refetch()} disabled={signupRequests.isFetching}><RefreshCw size={16} />{signupRequests.isFetching ? 'جارٍ التحديث...' : 'تحديث'}</Button>} />
          {signupRequests.isLoading ? <Loading /> : signupRequests.isError ? <div className="flex items-center justify-between gap-4"><p className="font-bold text-destructive">تعذر تحميل طلبات الانضمام.</p><Button variant="soft" onClick={() => signupRequests.refetch()}><RefreshCw size={16} />إعادة المحاولة</Button></div> : signupRequests.data?.length ? <div className="grid gap-3">{signupRequests.data.map((request) => <SignupRow key={request.id} request={request} onApprove={() => resolveSignup(request.id, true)} onReject={() => resolveSignup(request.id, false)} disabled={approveSignup.isPending || rejectSignup.isPending} />)}</div> : <Empty text="لا توجد طلبات انضمام معلقة" />}
          <p className="mt-3 text-xs leading-6 text-muted-foreground">يعتمد إنشاء حساب الكابتن على قبول طلب الانضمام؛ يظهر بعدها ضمن قائمة الكباتن.</p>
        </Panel>
        <Panel>
          <SectionTitle eyebrow="تحويل مباشر" title="إرسال رصيد" />
          <form id="transfer" onSubmit={submitTransfer} className="grid gap-3">
            <Field label="رقم الكابتن" value={transfer.phone} onChange={(event) => setTransfer({ ...transfer, phone: event.target.value })} required />
            <Field label="المبلغ (د.أ)" type="number" min="0.01" step="0.01" value={transfer.amount} onChange={(event) => setTransfer({ ...transfer, amount: event.target.value })} required />
            <Button type="submit" disabled={send.isPending}><ArrowUpRight size={17} />{send.isPending ? 'جارٍ التحويل...' : 'إرسال الرصيد'}</Button>
          </form>
        </Panel>
        <Panel>
          <SectionTitle eyebrow="للمحاسب" title="جرد" />
          <p className="mb-4 text-sm leading-6 text-muted-foreground">أدخل رقم المنتج ورقم المستهلك وسعر الطلب. تُحسب العمولة تلقائيًا، وتُخصم من المستهلك وتُضاف للمنتج، وتظهر العملية في سجل الكابتنين.</p>
          <form id="commission" onSubmit={submitEntry} className="grid gap-3">
            <Field label="رقم المنتج (صاحب الطلب)" type="tel" value={entry.producerPhone} onChange={(event) => setEntry({ ...entry, producerPhone: event.target.value })} required />
            <Field label="رقم المستهلك" type="tel" value={entry.consumerPhone} onChange={(event) => setEntry({ ...entry, consumerPhone: event.target.value })} required />
            <SelectField label="نوع الطلب" value={entry.category} onChange={(event) => setEntry({ ...entry, category: event.target.value as typeof entry.category })}>
              <option value="passengers">راكب / برايفت / شب / بنت / إرسال / استقبال / حمل</option>
              <option value="rearSeats">كرسي خلفي</option>
              <option value="orders">أوردر</option>
            </SelectField>
            <Field label="سعر الطلب (د.أ)" type="number" min="0.01" step="0.01" value={entry.price} onChange={(event) => setEntry({ ...entry, price: event.target.value })} required />
            <Button type="submit" disabled={commission.isPending}><Plus size={17} />{commission.isPending ? 'جارٍ التسجيل...' : 'تسجيل الجرد'}</Button>
          </form>
        </Panel>
      </div>
    </div>
    <Toast text={feedback} />
  </Shell>;
}
