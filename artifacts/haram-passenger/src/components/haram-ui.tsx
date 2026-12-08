import { type ReactNode } from 'react';
import type { Accountant, AdminWithdrawalRequest, Captain, LedgerEntry, PaymentMethod, Settings, SignupRequest, TopupRequest, WithdrawalRequest } from '@workspace/api-client-react';
import {
  Activity, ArrowDownLeft, ArrowUpRight, BarChart3, Check, ChevronLeft, CircleDollarSign, FileDown,
  ClipboardList, KeyRound, Link2, Plus, RotateCcw, Trash2, Users, X, XCircle,
} from 'lucide-react';

export const money = (value = 0) =>
  `${new Intl.NumberFormat('ar-JO-u-nu-latn', { maximumFractionDigits: 2 }).format(value)} د.أ`;
export const date = (value?: string) =>
  value ? new Intl.DateTimeFormat('ar-JO-u-nu-latn', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Amman' }).format(new Date(value)) : '—';
/** The server's own Arabic error message when there is one. */
export function errorMessage(error: unknown, fallback: string): string {
  const data = error && typeof error === 'object' && 'data' in error ? (error as { data?: unknown }).data : null;
  const message = data && typeof data === 'object' && 'error' in data ? (data as { error?: unknown }).error : null;
  return typeof message === 'string' && message.trim() ? message : fallback;
}
const initials = (name = '') =>
  name.split(' ').slice(0, 2).map((part) => part[0]).join('').toUpperCase();

export function Button({
  children, variant = 'primary', className = '', ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'soft' | 'ghost' | 'danger';
}) {
  const styles = {
    primary: 'bg-primary text-primary-foreground hover:brightness-110',
    soft: 'bg-secondary text-secondary-foreground hover:bg-secondary/75',
    ghost: 'bg-transparent text-muted-foreground hover:bg-muted hover:text-foreground',
    danger: 'bg-destructive/10 text-destructive hover:bg-destructive/20',
  };
  return <button className={`btn-haram inline-flex min-h-10 items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold disabled:cursor-not-allowed disabled:opacity-50 ${styles[variant]} ${className}`} {...props}>{children}</button>;
}

export function Field({ label, ...props }: React.InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return <label className="grid gap-1.5 text-sm font-semibold text-foreground"><span>{label}</span><input className="h-11 rounded-xl border bg-background px-3 text-sm outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15" {...props} /></label>;
}

export function SelectField({ label, children, ...props }: React.SelectHTMLAttributes<HTMLSelectElement> & { label: string; children: ReactNode }) {
  return <label className="grid gap-1.5 text-sm font-semibold"><span>{label}</span><select className="h-11 rounded-xl border bg-background px-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15" {...props}>{children}</select></label>;
}

export function Panel({ children, className = '', ...props }: React.HTMLAttributes<HTMLElement>) {
  return <section className={`rounded-2xl border bg-card p-5 shadow-[var(--shadow-card)] ${className}`} {...props}>{children}</section>;
}

export function SectionTitle({ eyebrow, title, action }: { eyebrow?: string; title: string; action?: ReactNode }) {
  return <div className="mb-5 flex items-end justify-between gap-4"><div>{eyebrow && <p className="mb-1 text-xs font-bold tracking-[.18em] text-primary">{eyebrow}</p>}<h2 className="text-xl font-extrabold tracking-tight">{title}</h2></div>{action}</div>;
}

export function Feedback({ text, error = false }: { text?: string; error?: boolean }) {
  if (!text) return null;
  return <div data-testid="status-feedback" className={`mt-3 flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold ${error ? 'bg-destructive/10 text-destructive' : 'bg-primary/10 text-primary'}`}>{error ? <XCircle size={16} /> : <Check size={16} />}{text}</div>;
}

/** Floating status message that stays visible wherever the user scrolled. */
export function Toast({ text, error }: { text?: string; error?: boolean }) {
  if (!text) return null;
  const isError = error ?? /^(تعذر|لا يمكن|المتاح|الرصيد)/.test(text);
  return <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-5 z-50 flex justify-center px-4"><div className={`reveal pointer-events-auto flex max-w-lg items-center gap-2 rounded-2xl border px-4 py-3 text-sm font-bold shadow-[0_18px_50px_rgba(0,0,0,.55)] backdrop-blur ${isError ? 'border-destructive/40 bg-[#1a0b0b]/95 text-destructive' : 'border-primary/40 bg-[#14120a]/95 text-primary'}`}>{isError ? <XCircle size={18} /> : <Check size={18} />}<span>{text}</span></div></div>;
}

export function Empty({ text }: { text: string }) {
  return <div className="rounded-2xl border border-dashed p-8 text-center text-sm text-muted-foreground"><ClipboardList className="mx-auto mb-2 text-muted-foreground/60" size={24} />{text}</div>;
}

export function Loading({ lines = 3 }: { lines?: number }) {
  return <div className="space-y-3" aria-label="جاري التحميل">{Array.from({ length: lines }).map((_, i) => <div key={i} className="h-12 animate-pulse rounded-xl bg-muted" />)}</div>;
}

export function Avatar({ name }: { name: string }) {
  return <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-sm font-extrabold text-primary">{initials(name)}</div>;
}

export function Metric({ label, value, icon: Icon, tone = 'primary' }: { label: string; value: ReactNode; icon: typeof Activity; tone?: 'primary' | 'accent' | 'blue' }) {
  const color = tone === 'accent' ? 'bg-primary text-primary-foreground' : tone === 'blue' ? 'bg-secondary text-primary' : 'bg-primary/10 text-primary';
  return <div className="rounded-2xl border bg-card p-5 shadow-[var(--shadow-card)]"><div className="flex items-start justify-between gap-3"><div><p className="text-sm font-bold text-muted-foreground">{label}</p><p className="mt-2 text-2xl font-extrabold tracking-tight">{value}</p></div><span className={`grid h-10 w-10 place-items-center rounded-xl ${color}`}><Icon size={19} /></span></div></div>;
}

export function QuickAction({ icon: Icon, title, detail, href }: { icon: typeof Users; title: string; detail: string; href: string }) {
  return <a href={href} className="flex items-center gap-3 rounded-xl border p-3 transition hover:-translate-y-0.5 hover:border-primary/30 hover:bg-primary/5"><span className="grid h-10 w-10 place-items-center rounded-xl bg-secondary text-primary"><Icon size={18} /></span><span className="flex-1"><b className="block text-sm">{title}</b><small className="text-xs text-muted-foreground">{detail}</small></span><ChevronLeft size={16} className="text-muted-foreground" /></a>;
}

export function LedgerRows({ entries }: { entries: LedgerEntry[] }) {
  return <div className="divide-y">{entries.map((entry) => <div key={entry.id} data-testid={`row-ledger-${entry.id}`} className="flex items-center gap-3 py-3"><span className={`grid h-9 w-9 place-items-center rounded-xl ${entry.amount >= 0 ? 'bg-primary/10 text-primary' : 'bg-destructive/10 text-destructive'}`}>{entry.amount >= 0 ? <ArrowUpRight size={16} /> : <ArrowDownLeft size={16} />}</span><div className="min-w-0 flex-1"><p className="truncate text-sm font-bold">{entry.note || entry.type}</p><p className="font-mono text-[11px] text-muted-foreground">{entry.phone === 'group' ? 'محفظة الجروب' : entry.phone} · {date(entry.createdAt)}</p></div><span className={`font-mono text-sm font-bold ${entry.amount >= 0 ? 'text-primary' : 'text-destructive'}`}>{entry.amount >= 0 ? '+' : ''}{money(entry.amount)}</span></div>)}</div>;
}

export function CaptainAccountStatementButton({ captains }: { captains: Array<Pick<Captain, 'name' | 'phone' | 'balance'>> }) {
  const printStatement = () => {
    const reportWindow = window.open('', '_blank');
    if (!reportWindow) {
      window.alert('تعذر فتح كشف الحساب. اسمح بالنوافذ المنبثقة ثم حاول مرة أخرى.');
      return;
    }
    reportWindow.opener = null;
    reportWindow.onload = () => reportWindow.print();
    const escapeHtml = (value: string) =>
      value.replace(/[&<>"']/g, (character) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[character] ?? character);
    const rows = [...captains]
      .sort((left, right) => left.name.localeCompare(right.name, 'ar'))
      .map((captain, index) => `<tr><td>${index + 1}</td><td>${escapeHtml(captain.name || '—')}</td><td dir="ltr">${escapeHtml(captain.phone)}</td><td>${escapeHtml(money(captain.balance))}</td></tr>`)
      .join('');
    const totalBalance = money(captains.reduce((total, captain) => total + captain.balance, 0));
    const generatedAt = escapeHtml(new Intl.DateTimeFormat('ar-JO', {
      dateStyle: 'long',
      timeStyle: 'short',
      timeZone: 'Asia/Amman',
    }).format(new Date()));
    reportWindow.document.write(`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>كشف حساب الكباتن</title><style>
      @page{size:A4;margin:18mm}*{box-sizing:border-box}body{font-family:Arial,sans-serif;color:#172033;margin:0}
      h1{font-size:24px;margin:0 0 8px}.meta{color:#586174;font-size:13px;margin-bottom:22px}
      table{width:100%;border-collapse:collapse;font-size:13px}th,td{padding:10px 8px;border:1px solid #d7dce5;text-align:right}
      th{background:#eef2f8;font-weight:700}tfoot td{font-weight:700;background:#f6f8fb}
      .notice{margin-top:18px;color:#586174;font-size:11px}
      @media screen{body{max-width:900px;margin:32px auto;padding:24px;box-shadow:0 2px 18px #0002}}
    </style></head><body><h1>كشف حساب الكباتن</h1><div class="meta">تاريخ الإصدار: ${generatedAt} · عدد الكباتن: ${captains.length}</div>
      <table><thead><tr><th>#</th><th>اسم الكابتن</th><th>رقم الهاتف</th><th>الرصيد الحالي</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="4">لا توجد حسابات كباتن</td></tr>'}</tbody>
      <tfoot><tr><td colspan="3">مجموع الأرصدة</td><td>${escapeHtml(totalBalance)}</td></tr></tfoot></table>
      <p class="notice">هذا الكشف يعرض أرصدة الكباتن الحالية وقت إنشاء التقرير.</p></body></html>`);
    reportWindow.document.close();
    reportWindow.focus();
  };
  return <Button type="button" variant="soft" onClick={printStatement}><FileDown size={16} />كشف حساب</Button>;
}

export function CaptainTable({ captains, onRemove, onAdd, onDelete, onResetPassword }: { captains: Captain[]; onRemove: (phone: string) => void; onAdd: (phone: string) => void; onDelete: (phone: string) => void; onResetPassword: (captain: Captain) => void }) {
  if (!captains.length) return <Empty text="لا يوجد كباتن في المجموعة" />;
  return <div className="space-y-2">{captains.map((c) => <div key={c.id} className="flex flex-wrap items-center gap-3 rounded-xl border p-3"><Avatar name={c.name} /><div className="min-w-[150px] flex-1"><b className="block text-sm">{c.name}</b><span className="font-mono text-xs text-muted-foreground">{c.phone}</span></div><b className="min-w-24 text-left font-mono text-sm">{money(c.balance)}</b><div className="flex flex-wrap gap-1">{c.removedFromGroup ? <Button variant="soft" className="min-h-8 px-2 text-xs" onClick={() => onAdd(c.phone)}><Check size={14} />إعادة</Button> : <Button variant="ghost" className="min-h-8 px-2 text-xs" onClick={() => onRemove(c.phone)}><XCircle size={14} />إيقاف</Button>}<Button variant="soft" className="min-h-8 px-2 text-xs" onClick={() => onResetPassword(c)}><KeyRound size={14} />إعادة تعيين كلمة السر</Button><Button variant="danger" className="min-h-8 px-2" onClick={() => { if (window.confirm('حذف الحساب نهائياً؟')) onDelete(c.phone); }} aria-label={`حذف ${c.name}`}><Trash2 size={14} /></Button></div></div>)}</div>;
}

export function AccountantTable({ accountants, onDelete, onResetPassword, onResetData }: { accountants: Accountant[]; onDelete: (phone: string) => void; onResetPassword: (accountant: Accountant) => void; onResetData: (accountant: Accountant) => void }) {
  if (!accountants.length) return <Empty text="لا يوجد محاسبون" />;
  return <div className="space-y-2">{accountants.map((a) => <div key={a.id} className="flex flex-wrap items-center gap-3 rounded-xl border p-3"><Avatar name={a.name} /><div className="min-w-[150px] flex-1"><b className="block text-sm">{a.name}</b><span className="font-mono text-xs text-muted-foreground">{a.phone}</span></div><b className="font-mono text-sm">{money(a.balance)}</b><Button variant="danger" className="min-h-8 px-2 text-xs" onClick={() => onResetData(a)}><RotateCcw size={14} />تصفير كل شيء عدا الرصيد</Button><Button variant="soft" className="min-h-8 px-2 text-xs" onClick={() => onResetPassword(a)}><KeyRound size={14} />إعادة تعيين كلمة السر</Button><Button variant="danger" className="min-h-8 px-2" onClick={() => { if (window.confirm('حذف الحساب نهائياً؟')) onDelete(a.phone); }} aria-label={`حذف ${a.name}`}><Trash2 size={14} /></Button></div>)}</div>;
}

export function SettingsForm({ settings, form, setForm, onSubmit, pending }: { settings?: Settings; form: Partial<Settings>; setForm: (value: Partial<Settings>) => void; onSubmit: (event: React.FormEvent) => void; pending: boolean }) {
  const value = (key: keyof Settings) => form[key] ?? settings?.[key] ?? '';
  const paymentMethods = form.paymentMethods ?? settings?.paymentMethods ?? [];
  const updateMethod = (index: number, update: Partial<PaymentMethod>) => {
    setForm({
      ...form,
      paymentMethods: paymentMethods.map((method, methodIndex) =>
        methodIndex === index ? { ...method, ...update } : method,
      ),
    });
  };
  return (
    <form onSubmit={onSubmit} className="grid gap-4">
      <Field label="معرّف مجموعة واتساب" value={value('groupId') as string} onChange={(event) => setForm({ ...form, groupId: event.target.value })} placeholder="1203...@g.us" />
      <Field label="رابط المجموعة" type="url" value={value('groupLink') as string} onChange={(event) => setForm({ ...form, groupLink: event.target.value })} placeholder="https://chat.whatsapp.com/..." />
      <Field label="رقم واتساب الأدمن" value={value('whatsappNumber') as string} onChange={(event) => setForm({ ...form, whatsappNumber: event.target.value })} />
      <div className="rounded-xl border bg-muted/40 p-3 text-sm">
        <b>قواعد العمولة الثابتة</b>
        <p className="mt-1 text-muted-foreground">الراكب / برايفت والكرسي الخلفي: 0.75 د.أ لكل 5 د.أ بعد التقريب (5–8 تُحسب 5، و9–12 تُحسب 10، وهكذا). الأوردر: 1 د.أ لكل 5 د.أ من السعر بعد التقريب لأقرب مضاعف للخمسة (20 د.أ = 4 × 1 د.أ).</p>
      </div>
      <section className="grid gap-3 border-t pt-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold">طرق الدفع</h3>
            <p className="mt-1 text-xs text-muted-foreground">تظهر للكابتن عند طلب الشحن، ويصل التنبيه للأرقام المحددة.</p>
          </div>
          <Button type="button" variant="soft" onClick={() => setForm({ ...form, paymentMethods: [...paymentMethods, { id: crypto.randomUUID(), name: '', details: '', whatsappNumbers: [] }] })}><Plus size={16} />إضافة طريقة</Button>
        </div>
        {paymentMethods.map((method, index) => (
          <div key={method.id} className="grid gap-3 rounded-lg border p-3">
            <div className="flex items-center justify-between">
              <b className="text-sm">{method.name || `طريقة ${index + 1}`}</b>
              <Button type="button" variant="ghost" className="px-2" aria-label="حذف طريقة الدفع" onClick={() => setForm({ ...form, paymentMethods: paymentMethods.filter((_, methodIndex) => methodIndex !== index) })}><X size={16} /></Button>
            </div>
            <Field label="اسم الطريقة" value={method.name} onChange={(event) => updateMethod(index, { name: event.target.value })} required />
            <Field label="تفاصيل الحساب البنكي أو المحفظة" value={method.details} onChange={(event) => updateMethod(index, { details: event.target.value })} required />
            <Field label="أرقام واتساب الإشعار (افصل بفاصلة)" value={method.whatsappNumbers.join(', ')} onChange={(event) => updateMethod(index, { whatsappNumbers: event.target.value.split(/[\n,،]/).map((phone) => phone.trim()).filter(Boolean) })} placeholder="+9627...، 07..." required />
          </div>
        ))}
      </section>
      <Button type="submit" disabled={pending}>{pending ? 'جارٍ الحفظ...' : 'حفظ الإعدادات'}</Button>
    </form>
  );
}

export function SignupRow({ request, onApprove, onReject, disabled = false }: { request: SignupRequest; onApprove: () => void; onReject: () => void; disabled?: boolean }) {
  return <div className="flex flex-wrap items-center gap-3 rounded-xl border p-4"><Avatar name={request.name} /><div className="min-w-[180px] flex-1"><b className="block">{request.name}</b><span className="font-mono text-xs text-muted-foreground">{request.phone} · {request.email || 'بدون بريد'}</span></div><span className="text-xs text-muted-foreground">{date(request.createdAt)}</span><div className="flex gap-2"><Button className="min-h-9 px-3 text-xs" onClick={onApprove} disabled={disabled}><Check size={15} />اعتماد</Button><Button variant="danger" className="min-h-9 px-3 text-xs" onClick={onReject} disabled={disabled}><X size={15} />رفض</Button></div></div>;
}

export function TopupRow({ request, onApprove, onReject, disabled = false }: { request: TopupRequest; onApprove: () => void; onReject: () => void; disabled?: boolean }) {
  return <div className="flex flex-wrap items-center gap-3 rounded-xl border p-4"><Avatar name={request.name} /><div className="min-w-[180px] flex-1"><b className="block">{request.name}</b><span className="font-mono text-xs text-muted-foreground">{request.phone}{request.note ? ` · ${request.note}` : ''}</span><p className="mt-1 text-xs">{request.paymentMethodName}: {request.paymentMethodDetails}</p>{request.receiptUrl && <a className="mt-1 inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline" href={request.receiptUrl} target="_blank" rel="noreferrer"><Link2 size={13} />صورة الوصل</a>}</div><b className="font-mono text-sm text-primary">{money(request.amount)}</b><span className="text-xs text-muted-foreground">{date(request.createdAt)}</span><div className="flex gap-2"><Button className="min-h-9 px-3 text-xs" onClick={onApprove} disabled={disabled}><Check size={15} />اعتماد وشحن</Button><Button variant="danger" className="min-h-9 px-3 text-xs" onClick={onReject} disabled={disabled}><X size={15} />رفض</Button></div></div>;
}

export function AccountantCaptainRows({ accounts, onRemove }: { accounts: { name: string; phone: string; balance: number; stats: { totalCommission: number } }[]; onRemove: (phone: string) => void }) {
  return <div className="space-y-2">{accounts.map((account) => <div key={account.phone} className="flex items-center gap-3 rounded-xl border p-3"><Avatar name={account.name} /><div className="min-w-0 flex-1"><b className="block text-sm">{account.name}</b><span className="font-mono text-xs text-muted-foreground">{account.phone}</span><div className="mt-0.5 text-xs text-muted-foreground"><b className="font-mono">{money(account.balance)}</b><span> · إجمالي العمولة: {money(account.stats.totalCommission)}</span></div></div><Button variant="ghost" className="min-h-8 px-2 text-xs" onClick={() => { if (window.confirm('إخراج الكابتن من المجموعة؟')) onRemove(account.phone); }}><XCircle size={14} />إيقاف</Button></div>)}</div>;
}
const withdrawalStatus: Record<WithdrawalRequest['status'], { label: string; className: string }> = {
  pending: { label: 'بانتظار الإدارة', className: 'bg-primary/10 text-primary' },
  approved: { label: 'تم السحب', className: 'bg-secondary text-foreground' },
  rejected: { label: 'مرفوض', className: 'bg-destructive/10 text-destructive' },
};

export function WithdrawalStatusBadge({ status }: { status: WithdrawalRequest['status'] }) {
  const value = withdrawalStatus[status] ?? withdrawalStatus.pending;
  return <span className={`rounded-lg px-2 py-1 text-xs font-bold ${value.className}`}>{value.label}</span>;
}

export function WithdrawalRow({ request, onApprove, onReject, disabled = false }: { request: AdminWithdrawalRequest; onApprove: () => void; onReject: () => void; disabled?: boolean }) {
  const exceeds = request.status === 'pending' && request.amount > request.withdrawable;
  return <div className="flex flex-wrap items-center gap-3 rounded-xl border p-4"><Avatar name={request.name} /><div className="min-w-[180px] flex-1"><b className="block">{request.name}</b><span className="font-mono text-xs text-muted-foreground">{request.phone}{request.note ? ` · ${request.note}` : ''}</span><p className={`mt-1 text-xs ${exceeds ? 'font-bold text-destructive' : 'text-muted-foreground'}`}>الرصيد {money(request.balance)} · المتاح للسحب {money(request.withdrawable)}{exceeds ? ' — المبلغ أكبر من المتاح' : ''}</p></div><b className="font-mono text-sm text-primary">{money(request.amount)}</b><span className="text-xs text-muted-foreground">{date(request.createdAt)}</span>{request.status === 'pending' ? <div className="flex gap-2"><Button className="min-h-9 px-3 text-xs" onClick={onApprove} disabled={disabled || exceeds}><Check size={15} />اعتماد السحب</Button><Button variant="danger" className="min-h-9 px-3 text-xs" onClick={onReject} disabled={disabled}><X size={15} />رفض</Button></div> : <WithdrawalStatusBadge status={request.status} />}</div>;
}
