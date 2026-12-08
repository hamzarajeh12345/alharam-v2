import { useState } from "react";
import { Link, useSearch } from "wouter";
import {
  ArrowDownLeft,
  ArrowUpRight,
  BarChart3,
  ClipboardList,
  History,
  KeyRound,
  Landmark,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Scale,
  Settings2,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  Wrench,
} from "lucide-react";
import {
  getGetAdminAccountsQueryKey,
  getGetAdminGroupMembersPreviewQueryKey,
  getGetAdminInventoryQueryKey,
  getGetAdminLedgerQueryKey,
  getGetAdminSettingsQueryKey,
  getGetBotStatusQueryKey,
  getGetSignupRequestsQueryKey,
  getGetTopupRequestsQueryKey,
  getGetInventoryRulesQueryKey,
  getGetWithdrawRequestsQueryKey,
  useApproveWithdrawRequest,
  useGetInventoryRules,
  useGetWithdrawRequests,
  useRecoverWhatsApp24h,
  useRejectWithdrawRequest,
  useRepairMissedCommissions,
  useRunReplySweep,
  getHealthCheckQueryKey,
  useAddCaptainToGroup,
  useApproveSignupRequest,
  useApproveTopupRequest,
  useCreateAccountant,
  useCreateCaptain,
  useGetAdminInventory,
  useGetAdminGroupMembersPreview,
  useImportGroupCaptains,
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
  useResetAccountPassword,
  useResetAccountantAccount,
  useResetAccountantLedger,
  useResetAllCaptainData,
  useResetInventoryStats,
  useTopUpAccount,
  useUpdateAdminSettings,
  useWithdrawAccount,
} from "@workspace/api-client-react";
import type { AdminWithdrawalRequest, Settings, TopupRequest } from "@workspace/api-client-react";
import { Shell } from "@/components/shell";
import {
  Button,
  CaptainAccountStatementButton,
  CaptainTable,
  date,
  Empty,
  errorMessage,
  Field,
  Toast,
  WithdrawalRow,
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
} from "@/components/haram-ui";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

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
  const [passwordTarget, setPasswordTarget] = useState<{
    name: string;
    phone: string;
    accountType: "captain" | "accountant";
  } | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const queryOpts = (queryKey: readonly unknown[]) => ({
    query: { queryKey, retry: 1 },
  });
  const accounts = useGetAdminAccounts(
    queryOpts(getGetAdminAccountsQueryKey()),
  );
  const groupMembersPreview = useGetAdminGroupMembersPreview({
    query: {
      queryKey: getGetAdminGroupMembersPreviewQueryKey(),
      enabled: false,
      retry: 1,
    },
  });
  const importGroupCaptains = useImportGroupCaptains();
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
  const withdrawRequests = useGetWithdrawRequests(
    queryOpts(getGetWithdrawRequestsQueryKey()),
  );
  const rules = useGetInventoryRules({
    query: {
      queryKey: getGetInventoryRulesQueryKey(),
      enabled: view === "rules",
      retry: 1,
    },
  });
  const approveWithdraw = useApproveWithdrawRequest();
  const rejectWithdraw = useRejectWithdrawRequest();
  const repairCommissions = useRepairMissedCommissions();
  const recover24h = useRecoverWhatsApp24h();
  const runSweep = useRunReplySweep();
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
  const resetInventory = useResetInventoryStats();
  const resetCaptainData = useResetAllCaptainData();
  const resetAccountantLedger = useResetAccountantLedger();
  const resetAccountantAccount = useResetAccountantAccount();
  const resetPassword = useResetAccountPassword();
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
  const createGroupCaptains = () => {
    const preview = groupMembersPreview.data;
    const phones = preview?.members.filter((member) => member.status === "unregistered").map((member) => member.phone) ?? [];
    const count = phones.length;
    if (!count) return;
    if (!window.confirm(`سيتم إنشاء ${count} حساب كابتن للأعضاء غير المسجلين الظاهرين في معاينة الجروب. كلمة المرور الأولية للجميع 123456، ويجب على كل كابتن إدخال اسمه قبل استخدام الحساب. هل تريد المتابعة؟`)) return;
    importGroupCaptains.mutate({ data: { phones } }, {
      onSuccess: (result) => {
        done(`تم إنشاء ${result.createdCount} حساب كابتن، وتم تجاوز ${result.skippedCount} حساب مسجل أو غير صالح`);
        void accounts.refetch();
        void groupMembersPreview.refetch();
      },
      onError: () => done("تعذر إنشاء حسابات أعضاء الجروب"),
    });
  };
  const invalidateAccounts = () => accounts.refetch();
  const openPasswordReset = (
    account: { name: string; phone: string },
    accountType: "captain" | "accountant",
  ) => {
    setPasswordTarget({ ...account, accountType });
    setNewPassword("");
  };
  const submitPasswordReset = (event: React.FormEvent) => {
    event.preventDefault();
    if (!passwordTarget) return;
    if (!newPassword.trim()) return;
    const password = newPassword;
    resetPassword.mutate(
      {
        data: {
          phone: passwordTarget.phone,
          accountType: passwordTarget.accountType,
          password,
        },
      },
      {
        onSuccess: () => {
          done(`تم تحديث كلمة سر ${passwordTarget.name}؛ سيحتاج للتسجيل الدخول من جديد`);
          setPasswordTarget(null);
          setNewPassword("");
        },
        onError: () => done("تعذر تحديث كلمة السر"),
      },
    );
  };
  const resetInventoryUnits = () => {
    if (!window.confirm("تصفير وحدات البرايف والكرسي الخلفي والأوردر للجميع؟ لن تتغير الأرصدة أو الحركات المالية.")) return;
    resetInventory.mutate(undefined, {
      onSuccess: () => {
        done("تم تصفير وحدات الجرد");
        invalidateAccounts();
        ledger.refetch();
      },
      onError: () => done("تعذر تصفير وحدات الجرد"),
    });
  };
  const resetAllCaptainData = () => {
    if (!window.confirm("سيتم تصفير أرصدة وإحصاءات جميع الكباتن، ومسح سجل حركاتهم وسجلات الجرد. ستبقى حساباتهم وكلمات المرور وطلبات الشحن المعلقة كما هي، ولن تتغير أرصدة المحاسبين. لا يمكن التراجع عن ذلك. هل تريد المتابعة؟")) return;
    resetCaptainData.mutate(undefined, {
      onSuccess: (result) => {
        done(result.message || "تم تصفير بيانات الكباتن");
        void accounts.refetch();
        void ledger.refetch();
        void inventory.refetch();
      },
      onError: () => done("تعذر تصفير بيانات الكباتن"),
    });
  };
  const clearAccountantLedger = () => {
    if (!window.confirm("سيتم حذف سجل الحركات المالية الخاص بالمحاسبين فقط. ستبقى جميع الأرصدة كما هي، وتبقى قيود الطرف المقابل للكابتن في سجله. هل تريد المتابعة؟")) return;
    resetAccountantLedger.mutate(undefined, {
      onSuccess: () => {
        done("تم تصفير حركات المحاسبين مع إبقاء الأرصدة كما هي");
        ledger.refetch();
      },
      onError: () => done("تعذر تصفير حركات المحاسبين"),
    });
  };
  const resetAccountantData = (accountant: { name: string; phone: string }) => {
    if (!window.confirm(`سيتم مسح سجل حركات ${accountant.name} فقط. سيبقى الرصيد والاسم ورقم الحساب وكلمة المرور كما هي، ولن تتغير سجلات الكباتن أو جردهم. هل تريد المتابعة؟`)) return;
    resetAccountantAccount.mutate(
      { data: { phone: accountant.phone, accountType: "accountant" } },
      {
        onSuccess: () => {
          done(`تم تصفير سجل ${accountant.name} مع إبقاء رصيده كما هو`);
          invalidateAccounts();
          ledger.refetch();
        },
        onError: () => done("تعذر تصفير سجل المحاسب"),
      },
    );
  };
  const resolveWithdraw = (request: AdminWithdrawalRequest, approveRequest: boolean) => {
    if (approveRequest && !window.confirm(`اعتماد سحب ${money(request.amount)} من ${request.name}؟ سيُخصم المبلغ من رصيده.`)) return;
    const mutation = approveRequest ? approveWithdraw : rejectWithdraw;
    mutation.mutate(
      { id: request.id },
      {
        onSuccess: () => {
          done(approveRequest ? `تم اعتماد سحب ${request.name}` : "تم رفض طلب السحب");
          void withdrawRequests.refetch();
          invalidateAccounts();
          void ledger.refetch();
        },
        onError: (error) => done(errorMessage(error, "تعذر تنفيذ طلب السحب")),
      },
    );
  };
  const runRepair = () => {
    if (!window.confirm("مراجعة العمولات الفائتة: سيتم خصم كل رد وضع عليه صاحب الطلب 👍 ولم يُحتسب، حتى لو أصبح رصيد الكابتن سالبًا. هل تريد المتابعة؟")) return;
    repairCommissions.mutate(undefined, {
      onSuccess: (result) => {
        done(result.repaired ? `تم احتساب ${result.repaired} عمولة فائتة بمجموع ${money(result.repairedCommission)}` : "لا توجد عمولات فائتة");
        void rules.refetch();
        invalidateAccounts();
        void ledger.refetch();
      },
      onError: (error) => done(errorMessage(error, "تعذر مراجعة العمولات")),
    });
  };
  const runRecovery = () => {
    if (!window.confirm("استرجاع آخر 24 ساعة من واتساب: سيُعاد تسجيل الطلبات والردود و👍 الفائتة ثم مراجعة العمولات (قد يصبح الرصيد سالبًا). لن يُحذف أي شيء ولن تُرسل رسائل. هل تريد المتابعة؟")) return;
    recover24h.mutate(undefined, {
      onSuccess: (result) => {
        done(`تمت مراجعة ${result.replayed} رسالة، واحتساب ${result.repair.repaired} عمولة فائتة`);
        void rules.refetch();
        invalidateAccounts();
        void ledger.refetch();
      },
      onError: (error) => done(errorMessage(error, "تعذر استرجاع رسائل واتساب")),
    });
  };
  const runSweepNow = () => {
    runSweep.mutate(undefined, {
      onSuccess: (result) => {
        done(!result.ran
          ? result.reason === "not-connected" || result.reason === "unconfigured"
            ? "تعذر الفحص: واتساب غير متصل"
            : result.reason === "busy" ? "الفحص يعمل حاليًا" : "تعذر الفحص: بوت الجرد متوقف"
          : `تم فحص ${result.scanned} رد، وحذف ${result.deleted}${result.failed ? `، وتعذر حذف ${result.failed}` : ""}`);
        void rules.refetch();
      },
      onError: (error) => done(errorMessage(error, "تعذر تشغيل فحص الردود")),
    });
  };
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
        onError: (error) => done(errorMessage(error, "تعذر تنفيذ طلب الشحن")),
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
        onError: (error) => done(errorMessage(error, "تعذر تنفيذ حركة الرصيد")),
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
        : view === "rules"
          ? "قواعد الجرد"
        : view === "approvals"
          ? "طلبات الانضمام والشحن والسحب"
          : view === "ledger"
            ? "سجل الحركة"
            : view === "inventory"
              ? "جرد الجروب"
              : "غرفة التحكم";
  const accountData = accounts.data;

  return <Shell role="admin" title={title}>{view === "overview" && <div className="mb-8 flex flex-wrap items-end justify-between gap-4"><div><p className="mb-1 text-sm font-bold text-primary">
            الهرم · غرفة الإدارة
          </p><h2 className="text-3xl font-extrabold tracking-tight">صورة المجموعة الآن</h2></div><div className="flex items-center gap-2 rounded-xl border bg-card px-3 py-2 text-xs font-bold text-muted-foreground"><span className={`h-2 w-2 rounded-full ${health.isSuccess ? 'bg-primary' : 'bg-destructive'}`} />{health.isSuccess ? 'الخدمة مستقرة' : 'تحقق من الخدمة'}</div></div>}
    {!accounts.isLoading && accounts.isError && <Panel><div className="flex items-center justify-between gap-4"><p className="font-bold text-destructive">تعذر تحميل بيانات الإدارة.</p><Button variant="soft" onClick={() => accounts.refetch()}><RefreshCw size={16} />إعادة المحاولة</Button></div></Panel>}
    {view === 'overview' && <><div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{accountData ? <><Metric label="الكباتن النشطون" value={accountData.captains.filter((c) => !c.removedFromGroup).length} icon={Users} /><Metric label="المحاسبون" value={accountData.accountants.length} icon={Landmark} tone="blue" /><Metric label="وحدات الطلبات المسجلة" value={accountData.totals.passengers + accountData.totals.rearSeats + accountData.totals.orders} icon={BarChart3} tone="accent" /><Metric label={`طلبات معلقة — انضمام ${requests.data?.length ?? 0} · شحن ${topupRequests.data?.length ?? 0} · سحب ${(withdrawRequests.data ?? []).filter((entry) => entry.status === "pending").length}`} value={(requests.data?.length ?? 0) + (topupRequests.data?.length ?? 0) + (withdrawRequests.data ?? []).filter((entry) => entry.status === "pending").length} icon={UserPlus} /></> : <Loading lines={4} />}</div><div className="mt-6 grid gap-6 xl:grid-cols-[1.15fr_.85fr]"><Panel><SectionTitle eyebrow="آخر النشاط" title="الحركة المالية" action={<Link href="/admin?view=ledger" className="text-sm font-bold text-primary">عرض السجل</Link>} />{ledger.isLoading ? <Loading /> : ledger.data?.length ? <LedgerRows entries={ledger.data.slice(0, 6)} /> : <Empty text="لا توجد حركات مالية بعد" />}</Panel><Panel><SectionTitle eyebrow="روابط المجموعة" title="التشغيل السريع" /><div className="grid gap-3"><QuickAction icon={Users} title="إدارة الحسابات" detail="إضافة وشحن وإيقاف" href="/admin?view=accounts" /><QuickAction icon={Settings2} title="العمولات والبوت" detail="تعديل الأسعار وربط واتساب" href="/admin?view=settings" /><QuickAction icon={ClipboardList} title="جرد الجروب" detail="طلبات المنتج وردود تم والعمولات" href="/admin?view=inventory" /><QuickAction icon={UserPlus} title="مراجعة الطلبات" detail={`${(requests.data?.length ?? 0) + (topupRequests.data?.length ?? 0) + (withdrawRequests.data ?? []).filter((entry) => entry.status === "pending").length} طلبات تنتظر قرارك`} href="/admin?view=approvals" /><QuickAction icon={Scale} title="قواعد الجرد" detail="الاحتياطي، فحص الردود، العمولات الفائتة" href="/admin?view=rules" /></div></Panel></div></>}
    {view === "accounts" && (
      <div className="grid gap-6 xl:grid-cols-[1.05fr_.95fr]">
        <Panel>
          <SectionTitle
            eyebrow="دليل الفريق"
            title="الحسابات"
            action={
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="danger"
                  className="min-h-9 px-3 text-xs"
                  onClick={resetInventoryUnits}
                  disabled={resetInventory.isPending}
                >
                  <RotateCcw size={14} />
                  {resetInventory.isPending ? "جارٍ التصفير..." : "تصفير وحدات الجرد"}
                </Button>
                {accountTab === "captain" && (
                  <Button
                    variant="danger"
                    className="min-h-9 px-3 text-xs"
                    onClick={resetAllCaptainData}
                    disabled={resetCaptainData.isPending}
                  >
                    <RotateCcw size={14} />
                    {resetCaptainData.isPending ? "جارٍ تصفير الكباتن..." : "تصفير حسابات الكباتن"}
                  </Button>
                )}
                {accountTab === "accountant" && (
                  <Button
                    variant="danger"
                    className="min-h-9 px-3 text-xs"
                    onClick={clearAccountantLedger}
                    disabled={resetAccountantLedger.isPending}
                  >
                    <RotateCcw size={14} />
                    {resetAccountantLedger.isPending ? "جارٍ التصفير..." : "تصفير حركات المحاسبين"}
                  </Button>
                )}
                <div className="flex rounded-lg bg-muted p-1">
                  <button onClick={() => setAccountTab("captain")} className={`rounded-md px-3 py-1.5 text-xs font-bold ${accountTab === "captain" ? "bg-card text-primary" : "text-muted-foreground"}`}>كباتن</button>
                  <button onClick={() => setAccountTab("accountant")} className={`rounded-md px-3 py-1.5 text-xs font-bold ${accountTab === "accountant" ? "bg-card text-primary" : "text-muted-foreground"}`}>محاسبون</button>
                </div>
              </div>
            }
          />
          {accounts.isLoading ? (
            <Loading lines={5} />
          ) : accountTab === "captain" ? (
            <>
              <CaptainTable
              captains={accountData?.captains ?? []}
              onRemove={(phone) => removeCaptain.mutate({ data: { phone } }, { onSuccess: () => { done("تم إخراج الكابتن من المجموعة"); invalidateAccounts(); }, onError: () => done("تعذر إخراج الكابتن") })}
              onAdd={(phone) => addCaptain.mutate({ data: { phone } }, { onSuccess: () => { done("تمت إعادة الكابتن إلى المجموعة"); invalidateAccounts(); }, onError: () => done("تعذر إعادة الكابتن") })}
              onDelete={(phone) => deleteAccount.mutate({ data: { phone, accountType: "captain" } }, { onSuccess: () => { done("تم حذف الحساب"); invalidateAccounts(); }, onError: () => done("تعذر حذف الحساب") })}
              onResetPassword={(captain) => openPasswordReset(captain, "captain")}
            />
            <div className="mt-5 border-t pt-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-bold">معاينة أعضاء الجروب غير المسجلين</h3>
                  <p className="mt-1 text-xs text-muted-foreground">راجع الأسماء والأرقام قبل إنشاء الحسابات؛ لا يحدث أي إنشاء إلا عند الضغط على زر الإنشاء وتأكيده.</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <CaptainAccountStatementButton captains={accountData?.captains ?? []} />
                  <Button
                    type="button"
                    variant="soft"
                    onClick={() => void groupMembersPreview.refetch()}
                    disabled={groupMembersPreview.isFetching || importGroupCaptains.isPending}
                  >
                    <Users size={16} />
                    {groupMembersPreview.isFetching ? "جارٍ جلب الأعضاء..." : "جلب أعضاء الجروب"}
                  </Button>
                  {groupMembersPreview.data && groupMembersPreview.data.unregisteredCount > 0 && (
                    <Button
                      type="button"
                      onClick={createGroupCaptains}
                      disabled={importGroupCaptains.isPending || groupMembersPreview.isFetching}
                    >
                      <UserPlus size={16} />
                      {importGroupCaptains.isPending
                        ? "جارٍ إنشاء الحسابات..."
                        : `إنشاء ${groupMembersPreview.data.unregisteredCount} كابتن`}
                    </Button>
                  )}
                </div>
              </div>
              {groupMembersPreview.data?.unregisteredCount ? (
                <p className="mt-2 text-xs leading-5 text-muted-foreground">كلمة المرور الأولية للجميع 123456. يلزم إدخال الاسم أول مرة؛ وتغيير كلمة المرور اختياري.</p>
              ) : null}
              {groupMembersPreview.isError && (
                <p role="alert" className="mt-3 text-sm font-bold text-destructive">تعذر جلب أعضاء الجروب. تأكد من اتصال البوت وإعداد الجروب ثم أعد المحاولة.</p>
              )}
              {groupMembersPreview.data && (
                <div className="mt-4">
                  <p className="mb-3 text-sm font-bold">
                    {groupMembersPreview.data.unregisteredCount} غير مسجل من أصل {groupMembersPreview.data.members.length} عضو ظاهر برقم هاتف.
                  </p>
                  <div className="max-h-80 overflow-auto rounded-xl border">
                    <table className="w-full text-sm">
                      <thead className="sticky top-0 bg-muted text-right">
                        <tr>
                          <th className="p-3">الاسم الظاهر</th>
                          <th className="p-3">رقم الهاتف</th>
                          <th className="p-3">الحالة</th>
                        </tr>
                      </thead>
                      <tbody>
                        {groupMembersPreview.data.members.map((member) => (
                          <tr key={member.phone} className="border-t">
                            <td className="p-3">{member.name || "لا يوجد اسم ظاهر"}</td>
                            <td className="p-3 font-mono" dir="ltr">{member.phone}</td>
                            <td className="p-3 font-bold">
                              {member.status === "unregistered" ? "غير مسجل" : member.status === "captain" ? "كابتن مسجل" : "محاسب مسجل"}
                            </td>
                          </tr>
                        ))}
                        {groupMembersPreview.data.members.length === 0 && (
                          <tr><td colSpan={3} className="p-4 text-center text-muted-foreground">لم يصل واتساب أعضاء بأرقام ظاهرة.</td></tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
            </>
          ) : (
            <AccountantTable
              accountants={accountData?.accountants ?? []}
              onDelete={(phone) => deleteAccount.mutate({ data: { phone, accountType: "accountant" } }, { onSuccess: () => { done("تم حذف الحساب"); invalidateAccounts(); }, onError: () => done("تعذر حذف الحساب") })}
              onResetPassword={(accountant) => openPasswordReset(accountant, "accountant")}
              onResetData={resetAccountantData}
            />
          )}
        </Panel>
        <div className="grid content-start gap-6">
          <Panel>
            <SectionTitle eyebrow="حساب جديد" title={`إضافة ${accountTab === "captain" ? "كابتن" : "محاسب"}`} />
            <form onSubmit={create} className="grid gap-3">
              <Field label="الاسم" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} required />
              <Field label="رقم الجوال" type="tel" value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} required />
              <Field label="البريد الإلكتروني" type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} />
              <Field label="كلمة المرور" type="password" autoComplete="new-password" value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} required />
              <Button type="submit" disabled={busy}><Plus size={17} />{busy ? "جارٍ الحفظ..." : "إنشاء الحساب"}</Button>
            </form>
          </Panel>
          <Panel>
            <SectionTitle eyebrow="حركة يدوية" title="تعديل رصيد" />
            <div className="grid gap-3">
              <Field label="رقم الحساب" value={moneyForm.phone} onChange={(event) => setMoneyForm({ ...moneyForm, phone: event.target.value })} placeholder="05xxxxxxxx" />
              <Field label="المبلغ" type="number" min="0.01" step="0.01" value={moneyForm.amount} onChange={(event) => setMoneyForm({ ...moneyForm, amount: event.target.value })} placeholder="0.00" />
              <div className="grid grid-cols-2 gap-2">
                <Button type="button" onClick={() => moneyAction("topup")} disabled={busy}><ArrowUpRight size={16} />شحن</Button>
                <Button type="button" variant="soft" onClick={() => moneyAction("withdraw")} disabled={busy}><ArrowDownLeft size={16} />سحب</Button>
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
              <p className="font-bold text-destructive">تعذر تحميل إعدادات العمولات والجروب.</p>
              <Button variant="soft" onClick={() => settings.refetch()} disabled={settings.isFetching}><RefreshCw size={16} />إعادة المحاولة</Button>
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
            <SectionTitle eyebrow="محفظة الجروب" title="أرضية الجروب" />
            <p className="text-sm text-muted-foreground">{botStatus.data?.groupFloorSchedulerEnabled ? "يُخصم مبلغ الأرضية مرة أسبوعياً يوم الخميس الساعة 11:59 مساءً بتوقيت عمّان تلقائيًا من محفظة الجروب." : "الخصم الأسبوعي التلقائي متوقف حالياً؛ لن تُخصم أرضية جديدة آلياً."}</p>
            <p className="mt-2 text-sm font-bold">الخصم الأسبوعي الأخير: {floorTotal ? money(floorTotal) : "لا يوجد بعد"}</p>
          </Panel>
          <Panel>
            <SectionTitle eyebrow="GREEN-API" title="بوت واتساب" action={<Button variant="soft" onClick={() => botStatus.refetch()} disabled={botStatus.isFetching}><RefreshCw size={16} />{botStatus.isFetching ? "جارٍ الفحص..." : "فحص الاتصال"}</Button>} />
            {botStatus.isError
              ? <p className="font-bold text-destructive">تعذر التحقق من اتصال Green-API.</p>
              : <p className={`text-sm font-bold ${botStatus.data?.enabled && botStatus.data.connected ? "text-primary" : "text-accent"}`}>{!botStatus.data?.enabled ? "معالجة بوت الجرد متوقفة حالياً." : !botStatus.data?.configured ? "بيانات الربط غير مهيأة على الخادم." : botStatus.data.connected ? "رقم واتساب متصل ومصرح." : `حالة instance: ${botStatus.data.status}`}</p>}
            <p className="mt-3 text-xs leading-6 text-muted-foreground">معالجة رسائل الجرد متوقفة افتراضياً. يعمل خصم أرضية الجروب أسبوعياً يوم الخميس الساعة 11:59 مساءً بتوقيت عمّان؛ يمكن إيقاف الجدولة عبر GROUP_FLOOR_SCHEDULER_ENABLED=false. تبقى السجلات والإدارة اليدوية متاحة.</p>
          </Panel>
        </div>
      </div>
    )}
    {view === 'inventory' && <Panel><SectionTitle eyebrow="الجرد من رسائل الجروب" title="طلبات المنتج وردود المستهلكين" action={<Button variant="soft" onClick={() => inventory.refetch()} disabled={inventory.isFetching}><RefreshCw size={16} />{inventory.isFetching ? 'جارٍ التحديث...' : 'تحديث الجرد'}</Button>} />{inventory.isLoading ? <Loading lines={5} /> : inventory.isError ? <p className="font-bold text-destructive">تعذر تحميل سجل الجرد.</p> : inventory.data?.requests.length ? <div className="space-y-3">{[...inventory.data.requests].reverse().map((request) => { const confirmations = inventory.data?.confirmations.filter((entry) => entry.requestMessageId === request.messageId) ?? []; const categoryLabels: Record<string, string> = { passengers: 'راكب / برايفت', rearSeats: 'كرسي خلفي', orders: 'أوردر' }; const categoryLabel = (request.categories ?? [request.category]).map((category) => categoryLabels[category] ?? category).join(' + '); return <article key={request.messageId} className="rounded-xl border p-4"><div className="flex flex-wrap items-center justify-between gap-2"><div><p className="font-bold">{categoryLabel} · المنتج {request.producerPhone}</p><p className="mt-1 text-xs text-muted-foreground">سعر الطلب {money(request.price)} · عمولة محسوبة {money(request.commission)} · {date(request.createdAt)}</p></div><span className="rounded-lg bg-secondary px-2 py-1 text-xs font-bold">{confirmations.length} ردود تم</span></div>{confirmations.length > 0 && <div className="mt-3 space-y-2 border-t pt-3">{confirmations.map((entry) => { const settled = entry.status === 'settled'; const reversed = entry.status === 'reversed'; const rejected = entry.status === 'rejected'; const statusLabel = settled ? 'تم الخصم والتحويل' : reversed ? 'تم عكس العمولة' : rejected ? (entry.rejectionReason === 'insufficient-balance' ? 'مرفوض — الرصيد أقل من العمولة + 1 د.أ' : entry.rejectionReason === 'inactive' ? 'مرفوض — الحساب غير مفعّل' : 'مرفوض — تعذر اعتماد الجرد') : entry.status === 'pending' ? 'بانتظار لايك المنتج' : 'قيد المعالجة'; return <div key={entry.messageId} className="flex flex-wrap items-center justify-between gap-2 text-sm"><span className="font-mono">{entry.consumerPhone} ← {entry.producerPhone}</span><span className={settled ? 'font-bold text-primary' : rejected ? 'font-bold text-destructive' : 'font-bold text-accent'}>{statusLabel} · {money(entry.commission)}</span></div>; })}</div>}</article>; })}</div> : <Empty text="لا توجد طلبات جرد مستلمة من الجروب بعد" />}</Panel>}
    {view === 'approvals' && <div className="grid gap-6">
      <Panel><SectionTitle eyebrow="شحن المحافظ" title="طلبات الشحن" action={<Button variant="soft" onClick={() => topupRequests.refetch()} disabled={topupRequests.isFetching}><RefreshCw size={16} />{topupRequests.isFetching ? 'جارٍ التحديث...' : 'تحديث'}</Button>} />{topupRequests.isLoading ? <Loading /> : topupRequests.isError ? <p className="font-bold text-destructive">تعذر تحميل طلبات الشحن.</p> : topupRequests.data?.length ? <div className="grid gap-3">{topupRequests.data.map((request) => <TopupRow key={request.id} request={request} disabled={approveTopup.isPending || rejectTopup.isPending} onApprove={() => resolveTopup(request, true)} onReject={() => resolveTopup(request, false)} />)}</div> : <Empty text="لا توجد طلبات شحن معلقة" />}</Panel>
      <Panel><SectionTitle eyebrow="المتاح = الرصيد − 1 د.أ − السحوبات المعلقة" title="طلبات السحب" action={<Button variant="soft" onClick={() => withdrawRequests.refetch()} disabled={withdrawRequests.isFetching}><RefreshCw size={16} />{withdrawRequests.isFetching ? 'جارٍ التحديث...' : 'تحديث'}</Button>} />{withdrawRequests.isLoading ? <Loading /> : withdrawRequests.isError ? <p className="font-bold text-destructive">تعذر تحميل طلبات السحب.</p> : withdrawRequests.data?.length ? <div className="grid gap-3">{withdrawRequests.data.slice(0, 50).map((request) => <WithdrawalRow key={request.id} request={request} disabled={approveWithdraw.isPending || rejectWithdraw.isPending} onApprove={() => resolveWithdraw(request, true)} onReject={() => resolveWithdraw(request, false)} />)}</div> : <Empty text="لا توجد طلبات سحب" />}</Panel>
      <Panel><SectionTitle eyebrow="مراجعة الوصول" title="طلبات الانضمام" action={<Button variant="soft" onClick={() => requests.refetch()} disabled={requests.isFetching}><RefreshCw size={16} />{requests.isFetching ? 'جارٍ التحديث...' : 'تحديث'}</Button>} />{requests.isLoading ? <Loading /> : requests.isError ? <div className="flex items-center justify-between gap-4"><p className="font-bold text-destructive">تعذر تحميل طلبات الانضمام.</p><Button variant="soft" onClick={() => requests.refetch()}><RefreshCw size={16} />إعادة المحاولة</Button></div> : requests.data?.length ? <div className="grid gap-3">{requests.data.map((request) => <SignupRow key={request.id} request={request} disabled={approve.isPending || reject.isPending} onApprove={() => approve.mutate({ id: request.id }, { onSuccess: () => { done('تم اعتماد الطلب وإنشاء حساب الكابتن'); requests.refetch(); invalidateAccounts(); }, onError: () => done('تعذر اعتماد الطلب') })} onReject={() => reject.mutate({ id: request.id }, { onSuccess: () => { done('تم رفض الطلب'); requests.refetch(); }, onError: () => done('تعذر رفض الطلب') })} />)}</div> : <Empty text="لا توجد طلبات معلقة" />}</Panel>
    </div>}
    {view === 'rules' && <div className="grid gap-6 xl:grid-cols-[1.1fr_.9fr]">
      <Panel>
        <SectionTitle eyebrow="تطبق تلقائيًا على كل رد و👍" title="قواعد الجرد الحالية" action={<Button variant="soft" onClick={() => rules.refetch()} disabled={rules.isFetching}><RefreshCw size={16} />{rules.isFetching ? 'جارٍ التحديث...' : 'تحديث'}</Button>} />
        {rules.isLoading ? <Loading lines={5} /> : rules.isError || !rules.data ? <p className="font-bold text-destructive">تعذر تحميل حالة القواعد.</p> : <>
          <div className="grid gap-3 sm:grid-cols-2">
            <Metric label={`الاحتياطي الثابت لكل كابتن (${rules.data.reservedBalanceFils} فلس)`} value={money(rules.data.reservedBalance)} icon={Lock} tone="accent" />
            <Metric label="ردود حُذفت تلقائيًا" value={rules.data.sweptReplies} icon={Trash2} />
            <Metric label="ردود مرفوضة" value={rules.data.rejectedReplies} icon={ShieldCheck} tone="blue" />
            <Metric label="عمولات فائتة قابلة للاحتساب" value={rules.data.missedCommissions.repaired} icon={Wrench} tone="blue" />
          </div>
          <ol className="mt-6 grid gap-3 text-sm leading-7">
            {[
              ['الاحتياطي', `كل كابتن يحتفظ دائمًا بـ ${money(rules.data.reservedBalance)} لا يمكن صرفها أو سحبها، لضمان خصم اشتراك الجروب الأسبوعي.`],
              ['شرط الرد على الطلب', `يُقبل الرد فقط إذا كان الحساب مفعّلًا ورصيده ≥ العمولة + ${money(rules.data.reservedBalance)}. غير ذلك يُرفض الرد ويُحذف بدون إرسال أي رسالة.`],
              ['الخصم عند 👍', 'عندما يضع صاحب الطلب 👍 تُخصم العمولة مرة واحدة لكل طلب وتُسجل في دفتر الحركات. إذا لم يكفِ الرصيد يصبح الرد مرفوضًا ولا يُحتسب حتى لو شحن لاحقًا.'],
              ['الحذف التلقائي', `كل 10 دقائق يُراجع آخر ${rules.data.sweepLookbackHours} ساعة: يُحذف أي رد على طلب من رقم بلا حساب مفعّل أو كان رصيده وقت الرد أقل من العمولة + ${money(rules.data.reservedBalance)}. لا يُحذف رد محتسب ولا منشورات الطلبات ولا الدردشة العادية، ولا يعمل إذا كان واتساب غير متصل.`],
              ['السحب', `المتاح للسحب = الرصيد − ${money(rules.data.reservedBalance)} − السحوبات المعلقة.`],
              ['الاسترجاع والتصحيح', 'أدوات الإدارة أدناه تحتسب العمولات الفائتة وتسمح بأن يصبح الرصيد سالبًا (للإدارة فقط).'],
            ].map(([heading, body], index) => <li key={heading} className="flex gap-3 rounded-xl border p-3"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-primary text-xs font-extrabold text-primary-foreground">{index + 1}</span><div><b className="block">{heading}</b><span className="text-muted-foreground">{body}</span></div></li>)}
          </ol>
          <div className="mt-5 rounded-xl border bg-muted/40 p-3 text-sm">
            <b>الأرقام المستثناة من الفحص (WHATSAPP_EXCLUDED_PHONES)</b>
            <p className="mt-1 font-mono text-muted-foreground" dir="ltr">{rules.data.excludedPhones.length ? rules.data.excludedPhones.join('، ') : 'لا يوجد — أضفها في متغيرات Railway مفصولة بفاصلة'}</p>
          </div>
        </>}
      </Panel>
      <div className="grid content-start gap-6">
        <Panel>
          <SectionTitle eyebrow="للإدارة فقط" title="أدوات الاسترجاع والتصحيح" />
          <div className="grid gap-3">
            <div className="rounded-xl border p-4"><b className="flex items-center gap-2"><Trash2 size={16} className="text-primary" />فحص الردود الآن</b><p className="mt-1 text-xs leading-6 text-muted-foreground">يشغّل الحذف التلقائي فورًا بدل انتظار الدورة القادمة.</p><Button className="mt-3 w-full" variant="soft" onClick={runSweepNow} disabled={runSweep.isPending}><Trash2 size={16} />{runSweep.isPending ? 'جارٍ الفحص...' : 'تشغيل الفحص'}</Button></div>
            <div className="rounded-xl border p-4"><b className="flex items-center gap-2"><Wrench size={16} className="text-primary" />مراجعة العمولات الفائتة</b><p className="mt-1 text-xs leading-6 text-muted-foreground">يحتسب الردود التي عليها 👍 ولم تُخصم، ويسمح بالرصيد السالب.{rules.data ? ` الآن: ${rules.data.missedCommissions.repaired} عمولة بمجموع ${money(rules.data.missedCommissions.repairedCommission)}.` : ''}</p><Button className="mt-3 w-full" onClick={runRepair} disabled={repairCommissions.isPending}><Wrench size={16} />{repairCommissions.isPending ? 'جارٍ المراجعة...' : 'مراجعة واحتساب'}</Button></div>
            <div className="rounded-xl border p-4"><b className="flex items-center gap-2"><History size={16} className="text-primary" />استرجاع آخر 24 ساعة من واتساب</b><p className="mt-1 text-xs leading-6 text-muted-foreground">يعيد قراءة رسائل الجروب لآخر 24 ساعة ويسجل ما فات (طلبات، ردود، 👍) ثم يراجع العمولات. لا يحذف ولا يرسل شيئًا.</p><Button className="mt-3 w-full" variant="soft" onClick={runRecovery} disabled={recover24h.isPending}><History size={16} />{recover24h.isPending ? 'جارٍ الاسترجاع...' : 'استرجاع'}</Button></div>
          </div>
        </Panel>
        {rules.data && rules.data.missedCommissions.details.some((entry) => entry.result === 'repaired') && <Panel>
          <SectionTitle eyebrow="معاينة" title="عمولات ستُحتسب" />
          <div className="space-y-2">{rules.data.missedCommissions.details.filter((entry) => entry.result === 'repaired').slice(0, 30).map((entry) => <div key={entry.messageId} className="flex items-center justify-between gap-2 rounded-xl border p-3 text-sm"><span className="font-mono">{entry.consumerPhone} ← {entry.producerPhone}</span><b className="font-mono text-primary">{money(entry.commission)}</b></div>)}</div>
        </Panel>}
      </div>
    </div>}
    {view === 'ledger' && <Panel><SectionTitle eyebrow="أثر مالي كامل" title="سجل الحركة" action={<Button variant="soft" onClick={() => ledger.refetch()} disabled={ledger.isFetching}><RefreshCw size={16} />{ledger.isFetching ? 'جارٍ التحديث...' : 'تحديث السجل'}</Button>} />{ledger.isLoading ? <Loading lines={8} /> : ledger.isError ? <div className="flex items-center justify-between gap-4"><p className="font-bold text-destructive">تعذر تحميل سجل الحركة.</p><Button variant="soft" onClick={() => ledger.refetch()}><RefreshCw size={16} />إعادة المحاولة</Button></div> : ledger.data?.length ? <LedgerRows entries={ledger.data} /> : <Empty text="السجل فارغ حالياً" />}</Panel>}
    <Dialog
      open={Boolean(passwordTarget)}
      onOpenChange={(open) => {
        if (!open && !resetPassword.isPending) {
          setPasswordTarget(null);
          setNewPassword("");
        }
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>إعادة تعيين كلمة السر</DialogTitle>
          <DialogDescription>
            {`أدخل كلمة سر جديدة لـ${passwordTarget?.name}. سيتم تسجيل خروجه من الأجهزة المسجلة.`}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submitPasswordReset} className="grid gap-4">
          <Field
            label="كلمة السر الجديدة"
            type="password"
            autoComplete="new-password"
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
            required
          />
          <DialogFooter>
            <Button type="button" variant="soft" onClick={() => setPasswordTarget(null)} disabled={resetPassword.isPending}>إلغاء</Button>
            <Button type="submit" disabled={resetPassword.isPending || !newPassword.trim()}>
              <KeyRound size={15} />
              {resetPassword.isPending ? "جارٍ التحديث..." : "حفظ كلمة السر"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
    <Toast text={feedback} />
  </Shell>;
}
