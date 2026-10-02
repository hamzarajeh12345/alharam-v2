import { useState } from "react";
import { Link, useSearch } from "wouter";
import {
  ArrowDownLeft,
  ArrowUpRight,
  BarChart3,
  ClipboardList,
  Landmark,
  Plus,
  RefreshCw,
  Settings2,
  UserPlus,
  Users,
} from "lucide-react";
import {
  getGetAdminAccountsQueryKey,
  getGetAdminInventoryQueryKey,
  getGetAdminLedgerQueryKey,
  getGetAdminSettingsQueryKey,
  getGetBotStatusQueryKey,
  getGetSignupRequestsQueryKey,
  getGetTopupRequestsQueryKey,
  getHealthCheckQueryKey,
  useAddCaptainToGroup,
  useApproveSignupRequest,
  useApproveTopupRequest,
  useCreateAccountant,
  useCreateCaptain,
  useGetAdminInventory,
  useGetAdminLedger,
  useGetAdminSettings,
  useGetBotStatus,
  useGetTopupRequests,
  useDeleteAccount,
  useGetAdminAccounts,
  useGetSignupRequests,
  useHealthCheck,
  useRejectSignupRequest,
  useRejectTopupRequest,
  useRemoveCaptainFromGroup,
  useTopUpAccount,
  useUpdateAdminSettings,
  useWithdrawAccount,
} from "@workspace/api-client-react";
import type { Settings, TopupRequest } from "@workspace/api-client-react";
import { Shell } from "@/components/shell";
import {
  Button,
  CaptainTable,
  date,
  Empty,
  Field,
  Feedback,
  LedgerRows,
  Loading,
  Metric,
  money,
  Panel,
  QuickAction,
  SectionTitle,
  SettingsForm,
  SignupRow,
  TopupRow,
  AccountantTable,
} from "@/components/shahm-ui";

export default function Admin() {
  const search = useSearch();
  const view = new URLSearchParams(search).get("view") || "overview";
  const [accountTab, setAccountTab] = useState<"captain" | "accountant">(
    "captain",
  );
  const [form, setForm] = useState({
    name: "",
    phone: "",
    email: "",
    password: "",
  });
  const [moneyForm, setMoneyForm] = useState({ phone: "", amount: "" });
  const [settingsForm, setSettingsForm] = useState<Partial<Settings>>({});
  const [feedback, setFeedback] = useState("");
  const queryOpts = (queryKey: readonly unknown[]) => ({
    query: { queryKey, retry: 1 },
  });
  const accounts = useGetAdminAccounts(
    queryOpts(getGetAdminAccountsQueryKey()),
  );
  const ledger = useGetAdminLedger(queryOpts(getGetAdminLedgerQueryKey()));
  const inventory = useGetAdminInventory({
    query: {
      queryKey: getGetAdminInventoryQueryKey(),
      enabled: view === "inventory",
      retry: 1,
    },
  });
  const settings = useGetAdminSettings(
    queryOpts(getGetAdminSettingsQueryKey()),
  );
  const floorWeekKey = settings.data?.lastGroupFloorChargeWeek;
  const floorEntries = floorWeekKey
    ? (ledger.data ?? []).filter(
        (entry) =>
          entry.type === "groupFloor" &&
          entry.note.endsWith(`(${floorWeekKey})`),
      )
    : [];
  const floorTotal = floorEntries.reduce(
    (total, entry) => total + Math.abs(entry.amount),
    0,
  );
  const botStatus = useGetBotStatus({
    query: {
      queryKey: getGetBotStatusQueryKey(),
      enabled: view === "settings",
      retry: 1,
    },
  });
  const requests = useGetSignupRequests(
    queryOpts(getGetSignupRequestsQueryKey()),
  );
  const topupRequests = useGetTopupRequests(
    queryOpts(getGetTopupRequestsQueryKey()),
  );
  const health = useHealthCheck({
    query: { queryKey: getHealthCheckQueryKey(), enabled: true },
  });
  const createAccountant = useCreateAccountant();
  const createCaptain = useCreateCaptain();
  const topUp = useTopUpAccount();
  const withdraw = useWithdrawAccount();
  const deleteAccount = useDeleteAccount();
  const removeCaptain = useRemoveCaptainFromGroup();
  const addCaptain = useAddCaptainToGroup();
  const updateSettings = useUpdateAdminSettings();
  const approve = useApproveSignupRequest();
  const reject = useRejectSignupRequest();
  const approveTopup = useApproveTopupRequest();
  const rejectTopup = useRejectTopupRequest();
  const busy =
    createAccountant.isPending ||
    createCaptain.isPending ||
    topUp.isPending ||
    withdraw.isPending ||
    updateSettings.isPending;
  const done = (text: string) => {
    setFeedback(text);
    window.setTimeout(() => setFeedback(""), 3500);
  };
  const invalidateAccounts = () => accounts.refetch();

  const resolveTopup = (request: TopupRequest, approveRequest: boolean) => {
    const mutation = approveRequest ? approveTopup : rejectTopup;
    mutation.mutate(
      { id: request.id },
      {
        onSuccess: () => {
          done(
            approveRequest
              ? `تم اعتماد طلب شحن ${request.name}`
              : "تم رفض طلب الشحن",
          );
          topupRequests.refetch();
          invalidateAccounts();
          ledger.refetch();
        },
        onError: () => done("تعذر تنفيذ طلب الشحن"),
      },
    );
  };

  const create = (event: React.FormEvent) => {
    event.preventDefault();
    const data = {
      name: form.name,
      phone: form.phone,
      email: form.email,
      password: form.password,
    };
    const callbacks = {
      onSuccess: () => {
        done("تم إنشاء الحساب وتحديث القائمة");
        setForm({ name: "", phone: "", email: "", password: "" });
        invalidateAccounts();
      },
      onError: () => done("تعذر إنشاء الحساب، تحقق من عدم تكرار رقم الجوال"),
    };
    if (accountTab === "captain") createCaptain.mutate({ data }, callbacks);
    else createAccountant.mutate({ data }, callbacks);
  };

  const moneyAction = (type: "topup" | "withdraw") => {
    const mutation = type === "topup" ? topUp : withdraw;
    mutation.mutate(
      { data: { phone: moneyForm.phone, amount: Number(moneyForm.amount), accountType: accountTab } },
      {
        onSuccess: () => {
          done(type === "topup" ? "تم شحن الرصيد" : "تم سحب الرصيد");
          setMoneyForm({ phone: "", amount: "" });
          invalidateAccounts();
          ledger.refetch();
        },
        onError: () => done("تعذر تنفيذ حركة الرصيد"),
      },
    );
  };

  const saveSettings = (event: React.FormEvent) => {
    event.preventDefault();
    updateSettings.mutate(
      {
        data: {
          ...settingsForm,
          passengerCommission:
            settingsForm.passengerCommission ??
            settings.data?.passengerCommission ??
            0,
          orderCommission:
            settingsForm.orderCommission ?? settings.data?.orderCommission ?? 0,
          groupFloorFee:
            settingsForm.groupFloorFee ?? settings.data?.groupFloorFee ?? 0.5,
        },
      },
      {
        onSuccess: () => {
          done("تم حفظ إعدادات المجموعة");
          settings.refetch();
        },
        onError: () => done("تعذر حفظ الإعدادات"),
      },
    );
  };

  const title =
    view === "accounts"
      ? "الحسابات والأرصدة"
      : view === "settings"
        ? "العمولات والبوت"
        : view === "approvals"
          ? "طلبات الانضمام والشحن"
          : view === "ledger"
            ? "سجل الحركة"
            : view === "inventory"
              ? "جرد الجروب"
              : "غرفة التحكم";
  const accountData = accounts.data;

  return <Shell role="admin" title={title}><div className="mb-8 flex flex-wrap items-end justify-between gap-4"><div><p className="mb-1 text-sm font-bold text-primary">
            صباح التشغيل، إدارة المجموعة
          </p><h2 className="text-3xl font-extrabold tracking-tight">صورة المجموعة الآن</h2></div><div className="flex items-center gap-2 rounded-xl border bg-card px-3 py-2 text-xs font-bold text-muted-foreground"><span className={`h-2 w-2 rounded-full ${health.isSuccess ? 'bg-primary' : 'bg-destructive'}`} />{health.isSuccess ? 'الخدمة مستقرة' : 'تحقق من الخدمة'}</div></div>
    {!accounts.isLoading && accounts.isError && <Panel><div className="flex items-center justify-between gap-4"><p className="font-bold text-destructive">تعذر تحميل بيانات الإدارة.</p><Button variant="soft" onClick={() => accounts.refetch()}><RefreshCw size={16} />إعادة المحاولة</Button></div></Panel>}
    {view === 'overview' && <><div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{accountData ? <><Metric label="الكباتن النشطون" value={accountData.captains.filter((c) => !c.removedFromGroup).length} icon={Users} /><Metric label="المحاسبون" value={accountData.accountants.length} icon={Landmark} tone="blue" /><Metric label="وحدات الطلبات المسجلة" value={accountData.totals.passengers + accountData.totals.orders} icon={BarChart3} tone="accent" /><Metric label="طلبات انضمام معلقة" value={requests.data?.length ?? 0} icon={UserPlus} /></> : <Loading lines={4} />}</div><div className="mt-6 grid gap-6 xl:grid-cols-[1.15fr_.85fr]"><Panel><SectionTitle eyebrow="آخر النشاط" title="الحركة المالية" action={<Link href="/admin?view=ledger" className="text-sm font-bold text-primary">عرض السجل</Link>} />{ledger.isLoading ? <Loading /> : ledger.data?.length ? <LedgerRows entries={ledger.data.slice(0, 6)} /> : <Empty text="لا توجد حركات مالية بعد" />}</Panel><Panel><SectionTitle eyebrow="روابط المجموعة" title="التشغيل السريع" /><div className="grid gap-3"><QuickAction icon={Users} title="إدارة الحسابات" detail="إضافة وشحن وإيقاف" href="/admin?view=accounts" /><QuickAction icon={Settings2} title="العمولات والبوت" detail="تعديل الأسعار وربط واتساب" href="/admin?view=settings" /><QuickAction icon={ClipboardList} title="جرد الجروب" detail="طلبات المنتج وردود تم والعمولات" href="/admin?view=inventory" /><QuickAction icon={UserPlus} title="مراجعة الطلبات" detail={`${requests.data?.length ?? 0} طلبات تنتظر قرارك`} href="/admin?view=approvals" /></div></Panel></div></>}
    {view === 'accounts' && <div className="grid gap-6 xl:grid-cols-[1.05fr_.95fr]"><Panel><SectionTitle eyebrow="دليل الفريق" title="الحسابات" action={<div className="flex rounded-lg bg-muted p-1"><button onClick={() => setAccountTab('captain')} className={`rounded-md px-3 py-1.5 text-xs font-bold ${accountTab === 'captain' ? 'bg-card text-primary' : 'text-muted-foreground'}`}>كباتن</button><button onClick={() => setAccountTab('accountant')} className={`rounded-md px-3 py-1.5 text-xs font-bold ${accountTab === 'accountant' ? 'bg-card text-primary' : 'text-muted-foreground'}`}>محاسبون</button></div>} />{accounts.isLoading ? <Loading lines={5} /> : accountTab === 'captain' ? <CaptainTable captains={accountData?.captains ?? []} onRemove={(phone) => removeCaptain.mutate({ data: { phone } }, { onSuccess: () => { done('تم إخراج الكابتن من المجموعة'); invalidateAccounts(); }, onError: () => done('تعذر إخراج الكابتن') })} onAdd={(phone) => addCaptain.mutate({ data: { phone } }, { onSuccess: () => { done('تمت إعادة الكابتن إلى المجموعة'); invalidateAccounts(); }, onError: () => done('تعذر إعادة الكابتن') })} onDelete={(phone) => deleteAccount.mutate({ data: { phone } }, { onSuccess: () => { done('تم حذف الحساب'); invalidateAccounts(); }, onError: () => done('تعذر حذف الحساب') })} /> : <AccountantTable accountants={accountData?.accountants ?? []} onDelete={(phone) => deleteAccount.mutate({ data: { phone } }, { onSuccess: () => { done('تم حذف الحساب'); invalidateAccounts(); }, onError: () => done('تعذر حذف الحساب') })} />}</Panel><div className="grid content-start gap-6"><Panel><SectionTitle eyebrow="حساب جديد" title={`إضافة ${accountTab === 'captain' ? 'كابتن' : 'محاسب'}`} /><form onSubmit={create} className="grid gap-3"><Field label="الاسم" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /><Field label="رقم الجوال" type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} required /><Field label="البريد الإلكتروني" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /><Field label="كلمة المرور" type="password" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required /><Button type="submit" disabled={busy}><Plus size={17} />{busy ? 'جارٍ الحفظ...' : 'إنشاء الحساب'}</Button></form></Panel><Panel><SectionTitle eyebrow="حركة يدوية" title="تعديل رصيد" /><div className="grid gap-3"><Field label="رقم الحساب" value={moneyForm.phone} onChange={(e) => setMoneyForm({ ...moneyForm, phone: e.target.value })} placeholder="05xxxxxxxx" /><Field label="المبلغ" type="number" min="0.01" step="0.01" value={moneyForm.amount} onChange={(e) => setMoneyForm({ ...moneyForm, amount: e.target.value })} placeholder="0.00" /><div className="grid grid-cols-2 gap-2"><Button type="button" onClick={() => moneyAction('topup')} disabled={busy}><ArrowUpRight size={16} />شحن</Button><Button type="button" variant="soft" onClick={() => moneyAction('withdraw')} disabled={busy}><ArrowDownLeft size={16} />سحب</Button></div></div></Panel></div></div>}
    {view === 'settings' && <div className="grid gap-6 lg:grid-cols-2"><Panel><SectionTitle eyebrow="إعدادات التشغيل" title="العمولات والجروب" />{settings.isLoading ? <Loading lines={4} /> : settings.isError || !settings.data ? <div className="flex items-center justify-between gap-4"><p className="font-bold text-destructive">تعذر تحميل إعدادات العمولات والجروب.</p><Button variant="soft" onClick={() => settings.refetch()} disabled={settings.isFetching}><RefreshCw size={16} />إعادة المحاولة</Button></div> : <SettingsForm settings={settings.data} form={settingsForm} setForm={setSettingsForm} onSubmit={saveSettings} pending={updateSettings.isPending} />}</Panel><div className="grid content-start gap-6"><Panel><SectionTitle eyebrow="محفظة الجروب" title="رصيد أرضية الجروب" /><p className="mb-4 text-sm text-muted-foreground">يُخصم مبلغ الأرضية مرة أسبوعياً يوم الخميس الساعة 11:59 مساءً بتوقيت عمّان.</p><form onSubmit={chargeGroupWallet} className="grid gap-3"><Field label="إضافة رصيد للمحفظة (د.أ)" type="number" min="0.01" step="0.01" value={groupWalletAmount} onChange={(event) => setGroupWalletAmount(event.target.value)} required /><Button type="submit" disabled={topUpGroupWallet.isPending}><CircleDollarSign size={16} />{topUpGroupWallet.isPending ? 'جارٍ الشحن...' : 'شحن محفظة الجروب'}</Button></form></Panel><Panel><SectionTitle eyebrow="GREEN-API" title="بوت واتساب" action={<Button variant="soft" onClick={() => botStatus.refetch()} disabled={botStatus.isFetching}><RefreshCw size={16} />{botStatus.isFetching ? 'جارٍ الفحص...' : 'فحص الاتصال'}</Button>} />{botStatus.isError ? <p className="font-bold text-destructive">تعذر التحقق من اتصال Green-API.</p> : <p className={`text-sm font-bold ${botStatus.data?.connected ? 'text-primary' : 'text-accent'}`}>{!botStatus.data?.configured ? 'بيانات الربط غير مهيأة على الخادم.' : botStatus.data.connected ? 'رقم واتساب متصل ومصرح.' : `حالة instance: ${botStatus.data.status}`}</p>}<p className="mt-3 text-xs leading-6 text-muted-foreground">أضف بيانات GREEN_API_* إلى أسرار الخادم واضبط عنوان Webhook على /api/green-api/webhook. يجب أن يكون رقم البوت مشرفاً في الجروب.</p></Panel></div></div>}
    {view === 'inventory' && <Panel><SectionTitle eyebrow="الجرد من رسائل الجروب" title="طلبات المنتج وردود المستهلكين" action={<Button variant="soft" onClick={() => inventory.refetch()} disabled={inventory.isFetching}><RefreshCw size={16} />{inventory.isFetching ? 'جارٍ التحديث...' : 'تحديث الجرد'}</Button>} />{inventory.isLoading ? <Loading lines={5} /> : inventory.isError ? <p className="font-bold text-destructive">تعذر تحميل سجل الجرد.</p> : inventory.data?.requests.length ? <div className="space-y-3">{[...inventory.data.requests].reverse().map((request) => { const confirmations = inventory.data?.confirmations.filter((entry) => entry.requestMessageId === request.messageId) ?? []; return <article key={request.messageId} className="rounded-xl border p-4"><div className="flex flex-wrap items-center justify-between gap-2"><div><p className="font-bold">{request.category === 'passengers' ? 'راكب / برايفت' : 'أوردر'} · المنتج {request.producerPhone}</p><p className="mt-1 text-xs text-muted-foreground">سعر الطلب {money(request.price)} · عمولة محسوبة {money(request.commission)} · {date(request.createdAt)}</p></div><span className="rounded-lg bg-secondary px-2 py-1 text-xs font-bold">{confirmations.length} ردود تم</span></div>{confirmations.length > 0 && <div className="mt-3 space-y-2 border-t pt-3">{confirmations.map((entry) => { const settled = entry.status === 'settled'; const rejected = entry.status === 'rejected'; const statusLabel = settled ? 'تم الخصم والتحويل' : rejected ? 'مرفوض — الرصيد غير كافٍ' : entry.status === 'pending' ? 'بانتظار لايك المنتج' : 'قيد المعالجة'; return <div key={entry.messageId} className="flex flex-wrap items-center justify-between gap-2 text-sm"><span className="font-mono">{entry.consumerPhone} ← {entry.producerPhone}</span><span className={settled ? 'font-bold text-primary' : rejected ? 'font-bold text-destructive' : 'font-bold text-accent'}>{statusLabel} · {money(entry.commission)}</span></div>; })}</div>}</article>; })}</div> : <Empty text="لا توجد طلبات جرد مستلمة من الجروب بعد" />}</Panel>}
    {view === 'approvals' && <Panel><SectionTitle eyebrow="مراجعة الوصول" title="طلبات الانضمام" action={<Button variant="soft" onClick={() => requests.refetch()} disabled={requests.isFetching}><RefreshCw size={16} />{requests.isFetching ? 'جارٍ التحديث...' : 'تحديث'}</Button>} />{requests.isLoading ? <Loading /> : requests.isError ? <div className="flex items-center justify-between gap-4"><p className="font-bold text-destructive">تعذر تحميل طلبات الانضمام.</p><Button variant="soft" onClick={() => requests.refetch()}><RefreshCw size={16} />إعادة المحاولة</Button></div> : requests.data?.length ? <div className="grid gap-3">{requests.data.map((request) => <SignupRow key={request.id} request={request} disabled={approve.isPending || reject.isPending} onApprove={() => approve.mutate({ id: request.id }, { onSuccess: () => { done('تم اعتماد الطلب وإنشاء حساب الكابتن'); requests.refetch(); invalidateAccounts(); }, onError: () => done('تعذر اعتماد الطلب') })} onReject={() => reject.mutate({ id: request.id }, { onSuccess: () => { done('تم رفض الطلب'); requests.refetch(); }, onError: () => done('تعذر رفض الطلب') })} />)}</div> : <Empty text="لا توجد طلبات معلقة" />}</Panel>}
    {view === 'ledger' && <Panel><SectionTitle eyebrow="أثر مالي كامل" title="سجل الحركة" action={<Button variant="soft" onClick={() => ledger.refetch()} disabled={ledger.isFetching}><RefreshCw size={16} />{ledger.isFetching ? 'جارٍ التحديث...' : 'تحديث السجل'}</Button>} />{ledger.isLoading ? <Loading lines={8} /> : ledger.isError ? <div className="flex items-center justify-between gap-4"><p className="font-bold text-destructive">تعذر تحميل سجل الحركة.</p><Button variant="soft" onClick={() => ledger.refetch()}><RefreshCw size={16} />إعادة المحاولة</Button></div> : ledger.data?.length ? <LedgerRows entries={ledger.data} /> : <Empty text="السجل فارغ حالياً" />}</Panel>}
    <Feedback text={feedback} />
  </Shell>;
}
  return (
    <Shell role="admin" title={title}>
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-1 text-sm font-bold text-primary">
            صباح التشغيل، إدارة المجموعة
          </p>
          <h2 className="text-3xl font-extrabold tracking-tight">
            صورة المجموعة الآن
          </h2>
        </div>
        <div className="flex items-center gap-2 rounded-xl border bg-card px-3 py-2 text-xs font-bold text-muted-foreground">
          <span
            className={`h-2 w-2 rounded-full ${health.isSuccess ? "bg-primary" : "bg-destructive"}`}
          />
          {health.isSuccess ? "الخدمة مستقرة" : "تحقق من الخدمة"}
        </div>
      </div>
      {!accounts.isLoading && accounts.isError && (
        <Panel>
          <div className="flex items-center justify-between gap-4">
            <p className="font-bold text-destructive">
              تعذر تحميل بيانات الإدارة.
            </p>
            <Button variant="soft" onClick={() => accounts.refetch()}>
              <RefreshCw size={16} />
              إعادة المحاولة
            </Button>
          </div>
        </Panel>
      )}
      {view === "overview" && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {accountData ? (
              <>
                <Metric
                  label="الكباتن النشطون"
                  value={
                    accountData.captains.filter((c) => !c.removedFromGroup)
                      .length
                  }
                  icon={Users}
                />
                <Metric
                  label="المحاسبون"
                  value={accountData.accountants.length}
                  icon={Landmark}
                  tone="blue"
                />
                <Metric
                  label="وحدات الطلبات المسجلة"
                  value={
                    accountData.totals.passengers + accountData.totals.orders
                  }
                  icon={BarChart3}
                  tone="accent"
                />
                <Metric
                  label="طلبات انضمام معلقة"
                  value={requests.data?.length ?? 0}
                  icon={UserPlus}
                />
              </>
            ) : (
              <Loading lines={4} />
            )}
          </div>
          <div className="mt-6 grid gap-6 xl:grid-cols-[1.15fr_.85fr]">
            <Panel>
              <SectionTitle
                eyebrow="آخر النشاط"
                title="الحركة المالية"
                action={
                  <Link
                    href="/admin?view=ledger"
                    className="text-sm font-bold text-primary"
                  >
                    عرض السجل
                  </Link>
                }
              />
              {ledger.isLoading ? (
                <Loading />
              ) : ledger.data?.length ? (
                <LedgerRows entries={ledger.data.slice(0, 6)} />
              ) : (
                <Empty text="لا توجد حركات مالية بعد" />
              )}
            </Panel>
            <Panel>
              <SectionTitle eyebrow="روابط المجموعة" title="التشغيل السريع" />
              <div className="grid gap-3">
                <QuickAction
                  icon={Users}
                  title="إدارة الحسابات"
                  detail="إضافة وشحن وإيقاف"
                  href="/admin?view=accounts"
                />
                <QuickAction
                  icon={Settings2}
                  title="العمولات والبوت"
                  detail="تعديل الأسعار وربط واتساب"
                  href="/admin?view=settings"
                />
                <QuickAction
                  icon={ClipboardList}
                  title="جرد الجروب"
                  detail="طلبات المنتج وردود تم والعمولات"
                  href="/admin?view=inventory"
                />
                <QuickAction
                  icon={UserPlus}
                  title="مراجعة الطلبات"
                  detail={`${requests.data?.length ?? 0} طلبات تنتظر قرارك`}
                  href="/admin?view=approvals"
                />
              </div>
            </Panel>
          </div>
        </>
      )}
      {view === "accounts" && (
        <div className="grid gap-6 xl:grid-cols-[1.05fr_.95fr]">
          <Panel>
            <SectionTitle
              eyebrow="دليل الفريق"
              title="الحسابات"
              action={
                <div className="flex rounded-lg bg-muted p-1">
                  <button
                    onClick={() => setAccountTab("captain")}
                    className={`rounded-md px-3 py-1.5 text-xs font-bold ${accountTab === "captain" ? "bg-card text-primary" : "text-muted-foreground"}`}
                  >
                    كباتن
                  </button>
                  <button
                    onClick={() => setAccountTab("accountant")}
                    className={`rounded-md px-3 py-1.5 text-xs font-bold ${accountTab === "accountant" ? "bg-card text-primary" : "text-muted-foreground"}`}
                  >
                    محاسبون
                  </button>
                </div>
              }
            />
            {accounts.isLoading ? (
              <Loading lines={5} />
            ) : accountTab === "captain" ? (
              <CaptainTable
                captains={accountData?.captains ?? []}
                onRemove={(phone) =>
                  removeCaptain.mutate(
                    { data: { phone } },
                    {
                      onSuccess: () => {
                        done("تم إخراج الكابتن من المجموعة");
                        invalidateAccounts();
                      },
                      onError: () => done("تعذر إخراج الكابتن"),
                    },
                  )
                }
                onAdd={(phone) =>
                  addCaptain.mutate(
                    { data: { phone } },
                    {
                      onSuccess: () => {
                        done("تمت إعادة الكابتن إلى المجموعة");
                        invalidateAccounts();
                      },
                      onError: () => done("تعذر إعادة الكابتن"),
                    },
                  )
                }
                onDelete={(phone) =>
                  deleteAccount.mutate(
                    { data: { phone, accountType: "captain" } },
                    {
                      onSuccess: () => {
                        done("تم حذف الحساب");
                        invalidateAccounts();
                      },
                      onError: () => done("تعذر حذف الحساب"),
                    },
                  )
                }
              />
            ) : (
              <AccountantTable
                accountants={accountData?.accountants ?? []}
                onDelete={(phone) =>
                  deleteAccount.mutate(
                    { data: { phone, accountType: "accountant" } },
                    {
                      onSuccess: () => {
                        done("تم حذف الحساب");
                        invalidateAccounts();
                      },
                      onError: () => done("تعذر حذف الحساب"),
                    },
                  )
                }
              />
            )}
          </Panel>
          <div className="grid content-start gap-6">
            <Panel>
              <SectionTitle
                eyebrow="حساب جديد"
                title={`إضافة ${accountTab === "captain" ? "كابتن" : "محاسب"}`}
              />
              <form onSubmit={create} className="grid gap-3">
                <Field
                  label="الاسم"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  required
                />
                <Field
                  label={accountTab === "accountant" ? "رقم الجوال المستخدم للدخول" : "رقم الجوال"}
                  type="tel"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  required
                />
                <Field
                  label="البريد الإلكتروني"
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                />
                <Field
                  label={accountTab === "accountant" ? "كلمة مرور دخول المحاسب" : "كلمة المرور"}
                  type="password"
                  autoComplete="new-password"
                  value={form.password}
                  onChange={(e) =>
                    setForm({ ...form, password: e.target.value })
                  }
                  required
                />
                {accountTab === "accountant" ? (
                  <p className="text-xs leading-5 text-muted-foreground">
                    يمكن أن يكون الرقم نفسه لكابتن ومحاسب، ولكل دور محفظته وصفحة دخوله. يدخل المحاسب من <a className="font-bold text-primary underline" href="/accountant/login">صفحة دخول المحاسب</a> باستخدام كلمة المرور أعلاه.
                  </p>
                ) : (
                  <p className="text-xs leading-5 text-muted-foreground">
                    يمكن إنشاء حساب محاسب لاحقًا بنفس رقم الجوال؛ لكل دور محفظة وصفحة دخول منفصلتان.
                  </p>
                )}
                <Button type="submit" disabled={busy}>
                  <Plus size={17} />
                  {busy ? "جارٍ الحفظ..." : "إنشاء الحساب"}
                </Button>
              </form>
            </Panel>
            <Panel>
              <SectionTitle eyebrow="حركة يدوية" title="تعديل رصيد" />
              <div className="grid gap-3">
                <Field
                  label={`رقم ${accountTab === "captain" ? "الكابتن" : "المحاسب"}`}
                  value={moneyForm.phone}
                  onChange={(e) =>
                    setMoneyForm({ ...moneyForm, phone: e.target.value })
                  }
                  placeholder="05xxxxxxxx"
                />
                <Field
                  label="المبلغ"
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={moneyForm.amount}
                  onChange={(e) =>
                    setMoneyForm({ ...moneyForm, amount: e.target.value })
                  }
                  placeholder="0.00"
                />
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    type="button"
                    onClick={() => moneyAction("topup")}
                    disabled={busy}
                  >
                    <ArrowUpRight size={16} />
                    شحن
                  </Button>
                  <Button
                    type="button"
                    variant="soft"
                    onClick={() => moneyAction("withdraw")}
                    disabled={busy}
                  >
                    <ArrowDownLeft size={16} />
                    سحب
                  </Button>
                </div>
              </div>
            </Panel>
          </div>
        </div>
      )}
      {view === "settings" && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Panel>
            <SectionTitle eyebrow="إعدادات التشغيل" title="العمولات والجروب" />
            {settings.isLoading ? (
              <Loading lines={4} />
            ) : settings.isError || !settings.data ? (
              <div className="flex items-center justify-between gap-4">
                <p className="font-bold text-destructive">
                  تعذر تحميل إعدادات العمولات والجروب.
                </p>
                <Button
                  variant="soft"
                  onClick={() => settings.refetch()}
                  disabled={settings.isFetching}
                >
                  <RefreshCw size={16} />
                  إعادة المحاولة
                </Button>
              </div>
            ) : (
              <SettingsForm
                settings={settings.data}
                form={settingsForm}
                setForm={setSettingsForm}
                onSubmit={saveSettings}
                pending={updateSettings.isPending}
              />
            )}
          </Panel>
          <div className="grid content-start gap-6">
            <Panel>
              <SectionTitle
                eyebrow="خصومات الكباتن"
                title="أرضية الجروب الأسبوعية"
              />
              <p className="mb-4 text-sm text-muted-foreground">
                يُخصم 0.50 د.أ من كل كابتن نشط يوم الخميس الساعة 11:59 مساءً
                بتوقيت عمّان.
              </p>
              <div className="flex items-center justify-between border-t pt-3">
                <span className="text-sm text-muted-foreground">
                  إجمالي الخصم هذا الأسبوع
                </span>
                <b className="font-mono text-lg">{money(floorTotal)} د.أ</b>
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                {floorEntries.length} كابتن · الأسبوع المنتهي {floorWeekKey || "لم يبدأ"}
              </p>
            </Panel>
            <Panel>
              <SectionTitle
                eyebrow="GREEN-API"
                title="بوت واتساب"
                action={
                  <Button
                    variant="soft"
                    onClick={() => botStatus.refetch()}
                    disabled={botStatus.isFetching}
                  >
                    <RefreshCw size={16} />
                    {botStatus.isFetching ? "جارٍ الفحص..." : "فحص الاتصال"}
                  </Button>
                }
              />
              {botStatus.isError ? (
                <p className="font-bold text-destructive">
                  تعذر التحقق من اتصال Green-API.
                </p>
              ) : (
                <p
                  className={`text-sm font-bold ${botStatus.data?.connected ? "text-primary" : "text-accent"}`}
                >
                  {!botStatus.data?.configured
                    ? "بيانات الربط غير مهيأة على الخادم."
                    : botStatus.data.connected
                      ? "رقم واتساب متصل ومصرح."
                      : `حالة instance: ${botStatus.data.status}`}
                </p>
              )}
              <p className="mt-3 text-xs leading-6 text-muted-foreground">
                أضف بيانات GREEN_API_* إلى أسرار الخادم واضبط عنوان Webhook على
                /api/green-api/webhook. يجب أن يكون رقم البوت مشرفاً في الجروب.
              </p>
            </Panel>
          </div>
        </div>
      )}
      {view === "inventory" && (
        <Panel>
          <SectionTitle
            eyebrow="الجرد من رسائل الجروب"
            title="طلبات المنتج وردود المستهلكين"
            action={
              <Button
                variant="soft"
                onClick={() => inventory.refetch()}
                disabled={inventory.isFetching}
              >
                <RefreshCw size={16} />
                {inventory.isFetching ? "جارٍ التحديث..." : "تحديث الجرد"}
              </Button>
            }
          />
          {inventory.isLoading ? (
            <Loading lines={5} />
          ) : inventory.isError ? (
            <p className="font-bold text-destructive">تعذر تحميل سجل الجرد.</p>
          ) : inventory.data?.requests.length ? (
            <div className="space-y-3">
              {[...inventory.data.requests].reverse().map((request) => {
                const confirmations =
                  inventory.data?.confirmations.filter(
                    (entry) => entry.requestMessageId === request.messageId,
                  ) ?? [];
                return (
                  <article
                    key={request.messageId}
                    className="rounded-xl border p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-bold">
                          {request.category === "passengers"
                            ? "راكب / برايفت"
                            : "أوردر"}{" "}
                          · المنتج {request.producerPhone}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          سعر الطلب {money(request.price)} · عمولة محسوبة{" "}
                          {money(request.commission)} ·{" "}
                          {date(request.createdAt)}
                        </p>
                      </div>
                      <span className="rounded-lg bg-secondary px-2 py-1 text-xs font-bold">
                        {confirmations.length} ردود تم
                      </span>
                    </div>
                    {confirmations.length > 0 && (
                      <div className="mt-3 space-y-2 border-t pt-3">
                        {confirmations.map((entry) => {
                          const settled = entry.status === "settled";
                          const rejected = entry.status === "rejected";
                          const statusLabel = settled
                            ? "تم الخصم والتحويل"
                            : rejected
                              ? "مرفوض — الرصيد غير كافٍ"
                              : entry.status === "pending"
                                ? "بانتظار لايك المنتج"
                                : "قيد المعالجة";
                          return (
                            <div
                              key={entry.messageId}
                              className="flex flex-wrap items-center justify-between gap-2 text-sm"
                            >
                              <span className="font-mono">
                                {entry.consumerPhone} ← {entry.producerPhone}
                              </span>
                              <span
                                className={
                                  settled
                                    ? "font-bold text-primary"
                                    : rejected
                                      ? "font-bold text-destructive"
                                      : "font-bold text-accent"
                                }
                              >
                                {statusLabel} · {money(entry.commission)}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          ) : (
            <Empty text="لا توجد طلبات جرد مستلمة من الجروب بعد" />
          )}
        </Panel>
      )}
      {view === "approvals" && (
        <div className="grid gap-6 xl:grid-cols-2">
          <Panel>
            <SectionTitle
              eyebrow="مراجعة الوصول"
              title="طلبات الانضمام"
              action={
                <Button
                  variant="soft"
                  onClick={() => requests.refetch()}
                  disabled={requests.isFetching}
                >
                  <RefreshCw size={16} />
                  {requests.isFetching ? "جارٍ التحديث..." : "تحديث"}
                </Button>
              }
            />
            {requests.isLoading ? (
              <Loading />
            ) : requests.isError ? (
              <div className="flex items-center justify-between gap-4">
                <p className="font-bold text-destructive">
                  تعذر تحميل طلبات الانضمام.
                </p>
                <Button variant="soft" onClick={() => requests.refetch()}>
                  <RefreshCw size={16} />
                  إعادة المحاولة
                </Button>
              </div>
            ) : requests.data?.length ? (
              <div className="grid gap-3">
                {requests.data.map((request) => (
                  <SignupRow
                    key={request.id}
                    request={request}
                    disabled={approve.isPending || reject.isPending}
                    onApprove={() =>
                      approve.mutate(
                        { id: request.id },
                        {
                          onSuccess: () => {
                            done("تم اعتماد الطلب وإنشاء حساب الكابتن");
                            requests.refetch();
                            invalidateAccounts();
                          },
                          onError: () => done("تعذر اعتماد الطلب"),
                        },
                      )
                    }
                    onReject={() =>
                      reject.mutate(
                        { id: request.id },
                        {
                          onSuccess: () => {
                            done("تم رفض الطلب");
                            requests.refetch();
                          },
                          onError: () => done("تعذر رفض الطلب"),
                        },
                      )
                    }
                  />
                ))}
              </div>
            ) : (
              <Empty text="لا توجد طلبات معلقة" />
            )}
          </Panel>
          <Panel id="topup-requests">
            <SectionTitle
              eyebrow="طلبات المحافظ"
              title="طلبات شحن الرصيد"
              action={
                <Button
                  variant="soft"
                  onClick={() => topupRequests.refetch()}
                  disabled={topupRequests.isFetching}
                >
                  <RefreshCw size={16} />
                  {topupRequests.isFetching ? "جارٍ التحديث..." : "تحديث"}
                </Button>
              }
            />
            {topupRequests.isLoading ? (
              <Loading />
            ) : topupRequests.isError ? (
              <div className="flex items-center justify-between gap-4">
                <p className="font-bold text-destructive">
                  تعذر تحميل طلبات الشحن.
                </p>
                <Button variant="soft" onClick={() => topupRequests.refetch()}>
                  <RefreshCw size={16} />
                  إعادة المحاولة
                </Button>
              </div>
            ) : topupRequests.data?.length ? (
              <div className="grid gap-3">
                {topupRequests.data.map((request) => (
                  <TopupRow
                    key={request.id}
                    request={request}
                    disabled={approveTopup.isPending || rejectTopup.isPending}
                    onApprove={() => resolveTopup(request, true)}
                    onReject={() => resolveTopup(request, false)}
                  />
                ))}
              </div>
            ) : (
              <Empty text="لا توجد طلبات شحن معلقة" />
            )}
          </Panel>
        </div>
      )}
      {view === "ledger" && (
        <Panel>
          <SectionTitle
            eyebrow="أثر مالي كامل"
            title="سجل الحركة"
            action={
              <Button
                variant="soft"
                onClick={() => ledger.refetch()}
                disabled={ledger.isFetching}
              >
                <RefreshCw size={16} />
                {ledger.isFetching ? "جارٍ التحديث..." : "تحديث السجل"}
              </Button>
            }
          />
          {ledger.isLoading ? (
            <Loading lines={8} />
          ) : ledger.isError ? (
            <div className="flex items-center justify-between gap-4">
              <p className="font-bold text-destructive">
                تعذر تحميل سجل الحركة.
              </p>
              <Button variant="soft" onClick={() => ledger.refetch()}>
                <RefreshCw size={16} />
                إعادة المحاولة
              </Button>
            </div>
          ) : ledger.data?.length ? (
            <LedgerRows entries={ledger.data} />
          ) : (
            <Empty text="السجل فارغ حالياً" />
          )}
        </Panel>
      )}
      <Feedback text={feedback} />
    </Shell>
  );
}
