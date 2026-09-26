import { useState } from 'react';
import { Link, useLocation } from 'wouter';
import { LockKeyhole, ShieldCheck, X } from 'lucide-react';
import { getHealthCheckQueryKey, useAccountantLogin, useCaptainLogin, useHealthCheck, useSubmitSignup } from '@workspace/api-client-react';
import { Button, Feedback, Field, Panel } from '@/components/shahm-ui';
import { startRoleSession } from '@/lib/access';

export default function Home() {
  const [, setLocation] = useLocation();
  const [role, setRole] = useState<'captain' | 'accountant' | 'admin'>('captain');
  const [login, setLogin] = useState({ phone: '', password: '', adminKey: '' });
  const [signup, setSignup] = useState({ name: '', phone: '', email: '', password: '' });
  const [message, setMessage] = useState('');
  const [showSignup, setShowSignup] = useState(false);
  const health = useHealthCheck({ query: { queryKey: getHealthCheckQueryKey(), retry: 1 } });
  const captainLogin = useCaptainLogin();
  const accountantLogin = useAccountantLogin();
  const submitSignup = useSubmitSignup();
  const signIn = (event: React.FormEvent) => {
    event.preventDefault(); setMessage('');
    if (role === 'admin') {
      if (!login.adminKey.trim()) return setMessage('أدخل مفتاح الإدارة للمتابعة');
      startRoleSession('admin', login.adminKey.trim()); setLocation('/admin'); return;
    }
    const mutation = role === 'captain' ? captainLogin : accountantLogin;
    mutation.mutate({ data: { phone: login.phone, password: login.password } }, {
      onSuccess: (data) => { startRoleSession(role, data.token); setLocation(`/${role}`); },
      onError: () => setMessage('تعذر تسجيل الدخول. راجع رقم الجوال وكلمة المرور.'),
    });
  };
  const requestSignup = (event: React.FormEvent) => {
    event.preventDefault(); setMessage('');
    submitSignup.mutate({ data: signup }, { onSuccess: () => { setMessage('تم استلام طلبك. سيظهر للمسؤول للمراجعة.'); setShowSignup(false); }, onError: () => setMessage('تعذر إرسال الطلب. تحقق من البيانات وحاول مرة أخرى.') });
  };
  const pending = captainLogin.isPending || accountantLogin.isPending;
  return <div className="shahm-background min-h-[100dvh] overflow-hidden bg-background">
    <div className="soft-grid absolute inset-0 opacity-50" /><div className="relative mx-auto flex min-h-[100dvh] max-w-7xl flex-col px-5 py-6 md:px-10">
      <header className="flex items-center justify-between"><Link href="/" className="flex items-center gap-3"><span className="grid h-11 w-11 place-items-center rounded-2xl bg-primary text-lg font-extrabold text-primary-foreground">ش</span><span><b className="block text-xl">شهم</b><small className="text-xs text-muted-foreground">إدارة العمولات والجروب</small></span></Link><span className="flex items-center gap-2 rounded-full border bg-card/70 px-3 py-2 text-xs font-bold text-muted-foreground"><span className={`h-2 w-2 rounded-full ${health.isSuccess ? 'bg-primary' : 'bg-accent'}`} />{health.isSuccess ? 'الخدمة تعمل' : 'فحص الخدمة'}</span></header>
      <div className="grid flex-1 items-center gap-12 py-14 lg:grid-cols-[1.05fr_.95fr] lg:gap-20">
        <div className="reveal"><p className="mb-5 inline-flex items-center gap-2 rounded-full border border-primary/20 bg-primary/5 px-3 py-1.5 text-xs font-bold text-primary"><ShieldCheck size={15} />دقة يومية. قرار أسرع.</p><h1 className="max-w-xl text-5xl font-extrabold leading-[1.12] tracking-tight md:text-7xl">كل رصيد في مكانه.<br /><span className="text-primary">كل عمولة محسوبة.</span></h1><p className="mt-6 max-w-lg text-base leading-8 text-muted-foreground md:text-lg">شهم مساحة تشغيل موحدة للكباتن والمحاسبين. تابع المحافظ، سجّل العمولات، وأبقِ المجموعة على صورة واحدة من أول تأكيد إلى آخر تحويل.</p></div>
        <Panel className="reveal reveal-delay-1 relative overflow-hidden p-0"><div className="border-b bg-secondary/45 p-6"><div className="mb-5 flex items-center justify-between"><div><p className="text-xs font-bold text-muted-foreground">دخول الفريق</p><h2 className="mt-1 text-2xl font-extrabold">مرحباً بك في شهم</h2></div><LockKeyhole className="text-primary" /></div><div className="grid grid-cols-3 gap-1 rounded-xl bg-muted p-1">{([['captain', 'كابتن'], ['accountant', 'محاسب'], ['admin', 'إدارة']] as const).map(([value, label]) => <button key={value} data-testid={`tab-role-${value}`} onClick={() => { setRole(value); setMessage(''); }} className={`rounded-lg py-2 text-sm font-bold transition ${role === value ? 'bg-card text-primary shadow-sm' : 'text-muted-foreground'}`}>{label}</button>)}</div></div><form onSubmit={signIn} className="grid gap-4 p-6">{role === 'admin' ? <Field label="مفتاح الإدارة" type="password" autoComplete="current-password" value={login.adminKey} onChange={(e) => setLogin({ ...login, adminKey: e.target.value })} placeholder="أدخل المفتاح" required /> : <><Field label="رقم الجوال" type="tel" autoComplete="username" value={login.phone} onChange={(e) => setLogin({ ...login, phone: e.target.value })} placeholder="05xxxxxxxx" required /><Field label="كلمة المرور" type="password" autoComplete="current-password" value={login.password} onChange={(e) => setLogin({ ...login, password: e.target.value })} placeholder="••••••••" required /></>}<Button data-testid="button-login" type="submit" className="mt-1 w-full" disabled={pending}>{pending ? 'جارٍ التحقق...' : role === 'admin' ? 'دخول لوحة الإدارة' : 'دخول آمن'}</Button><Feedback text={message} error={message.startsWith('تعذر') || message.startsWith('أدخل')} /></form>{role === 'captain' && <div className="border-t p-5 text-center text-sm text-muted-foreground">كابتن جديد؟ <button data-testid="button-open-signup" onClick={() => setShowSignup(true)} className="font-bold text-primary hover:underline">اطلب إنشاء حساب</button></div>}</Panel>
      </div>
      <footer className="flex flex-wrap items-center justify-between gap-3 border-t py-5 text-xs font-semibold text-muted-foreground"><span>لوحة تشغيل داخلية — شهم</span><span>البيانات الحساسة لا تظهر في قوائم الحسابات</span></footer>
    </div>
    {showSignup && <div className="fixed inset-0 z-50 grid place-items-center bg-foreground/30 p-5 backdrop-blur-sm"><Panel className="w-full max-w-lg"><div className="mb-6 flex items-start justify-between"><div><p className="text-xs font-bold tracking-[.15em] text-primary">طلب انضمام</p><h2 className="mt-1 text-2xl font-extrabold">إنشاء حساب كابتن</h2></div><button onClick={() => setShowSignup(false)} aria-label="إغلاق"><X /></button></div><form onSubmit={requestSignup} className="grid gap-4"><Field label="الاسم" value={signup.name} onChange={(e) => setSignup({ ...signup, name: e.target.value })} required /><Field label="رقم الجوال" type="tel" value={signup.phone} onChange={(e) => setSignup({ ...signup, phone: e.target.value })} required /><Field label="البريد الإلكتروني" type="email" value={signup.email} onChange={(e) => setSignup({ ...signup, email: e.target.value })} /><Field label="كلمة المرور" type="password" autoComplete="new-password" value={signup.password} onChange={(e) => setSignup({ ...signup, password: e.target.value })} required /><Button data-testid="button-submit-signup" type="submit" disabled={submitSignup.isPending}>{submitSignup.isPending ? 'جارٍ الإرسال...' : 'إرسال الطلب'}</Button></form></Panel></div>}
  </div>;
}