import { BarChart3, CircleDollarSign, RefreshCw, Users, WalletCards } from 'lucide-react';
import { getGetCaptainMeQueryKey, useGetCaptainMe } from '@workspace/api-client-react';
import { Shell } from '@/components/shell';
import { Button, Empty, LedgerRows, Loading, Metric, money, Panel, SectionTitle } from '@/components/shahm-ui';

export default function Captain() {
  const me = useGetCaptainMe({ query: { queryKey: getGetCaptainMeQueryKey(), retry: 1 } });
  if (me.isLoading) return <Shell role="captain" title="محفظتي"><Loading lines={6} /></Shell>;
  if (me.isError || !me.data) return <Shell role="captain" title="محفظتي"><Panel><p className="font-bold text-destructive">تعذر تحميل الملف المالي.</p><Button className="mt-3" onClick={() => me.refetch()}><RefreshCw size={16} />إعادة المحاولة</Button></Panel></Shell>;
  const data = me.data;
  return <Shell role="captain" title="محفظتي">
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div><p className="mb-1 text-sm font-bold text-primary">مساحة الكابتن</p><h2 className="text-3xl font-extrabold">{data.name}</h2><p className="mt-2 font-mono text-sm text-muted-foreground">{data.phone}</p></div>
      <span className={`rounded-xl px-3 py-2 text-xs font-bold ${data.removedFromGroup ? 'bg-destructive/10 text-destructive' : 'bg-primary/10 text-primary'}`}>{data.removedFromGroup ? 'خارج المجموعة' : 'داخل المجموعة'}</span>
    </div>
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <Metric label="الرصيد الحالي" value={money(data.balance)} icon={WalletCards} tone="accent" />
      <Metric label="وحدات الركاب / برايفت" value={data.stats.passengers} icon={Users} />
      <Metric label="وحدات الأوردرات" value={data.stats.orders} icon={BarChart3} tone="blue" />
      <Metric label="إجمالي العمولات" value={money(data.stats.totalCommission)} icon={CircleDollarSign} />
    </div>
    <Panel id="ledger" className="mt-6">
      <SectionTitle eyebrow="سجل المحفظة" title="كل الحركات المالية" action={<span className="text-xs font-bold text-muted-foreground">{data.ledger.length} حركة</span>} />
      {data.ledger.length ? <LedgerRows entries={data.ledger} /> : <Empty text="لا توجد عمليات مسجلة على حسابك" />}
    </Panel>
  </Shell>;
}
