import { useState, type FormEvent } from 'react';
import { Link, useLocation } from 'wouter';
import { ArrowRight, LockKeyhole, X } from 'lucide-react';
import {
  useAccountantLogin,
  useCaptainLogin,
  useSubmitSignup,
} from '@workspace/api-client-react';
import { Button, Feedback, Field, Panel } from '@/components/haram-ui';
import { BrandLogo } from '@/components/brand-logo';
import { startRoleSession, type AppRole } from '@/lib/access';

const roleContent = {
  captain: { title: 'دخول الكابتن', submit: 'دخول مساحة الكابتن' },
  accountant: { title: 'دخول المحاسب', submit: 'دخول مساحة المحاسب' },
  admin: { title: 'دخول الإدارة', submit: 'دخول لوحة الإدارة' },
} satisfies Record<AppRole, { title: string; submit: string }>;

function getApiErrorMessage(error: unknown): string | undefined {
  if (
    !error ||
    typeof error !== 'object' ||
    !('data' in error) ||
    !error.data ||
    typeof error.data !== 'object' ||
    !('error' in error.data) ||
    typeof error.data.error !== 'string'
  ) {
    return undefined;
  }
  return error.data.error;
}

export default function RoleLogin({ role }: { role: AppRole }) {
  const [, setLocation] = useLocation();
  const [credentials, setCredentials] = useState({ phone: '', password: '', adminKey: '' });
  const [signup, setSignup] = useState({ name: '', phone: '', email: '', password: '' });
  const [message, setMessage] = useState('');
  const [checkingAdminKey, setCheckingAdminKey] = useState(false);
  const [showSignup, setShowSignup] = useState(
    () =>
      role === 'captain' &&
      (window.location.hash === '#signup' ||
        window.location.hash === '#join'),
  );
  const captainLogin = useCaptainLogin();
  const accountantLogin = useAccountantLogin();
  const submitSignup = useSubmitSignup();
  const content = roleContent[role];

  const signIn = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setMessage('');

    if (role === 'admin') {
      if (!credentials.adminKey.trim()) {
        setMessage('أدخل مفتاح الإدارة للمتابعة');
        return;
      }
      setCheckingAdminKey(true);
      try {
        const response = await fetch('/api/admin/accounts', {
          headers: { 'x-admin-key': credentials.adminKey.trim() },
        });
        if (!response.ok) {
          const body: unknown = await response.json();
          setMessage(getApiErrorMessage({ data: body }) ?? 'مفتاح الإدارة غير صحيح');
          return;
        }
      } catch {
        setMessage('تعذر الاتصال بالخادم للتحقق من مفتاح الإدارة');
        return;
      } finally {
        setCheckingAdminKey(false);
      }
      startRoleSession('admin', credentials.adminKey.trim());
      setLocation('/admin');
      return;
    }

    const mutation = role === 'captain' ? captainLogin : accountantLogin;
    mutation.mutate(
      { data: { phone: credentials.phone, password: credentials.password } },
      {
        onSuccess: (data) => {
          startRoleSession(role, data.token);
          setLocation(`/${role}`);
        },
        onError: () => setMessage('تعذر تسجيل الدخول. راجع رقم الجوال وكلمة المرور.'),
      },
    );
  };

  const pending = checkingAdminKey || captainLogin.isPending || accountantLogin.isPending;

  return <main
    dir="rtl"
    className="haram-background grid min-h-[100dvh] place-items-center bg-background px-5 py-10"
  >
    <div className="w-full max-w-md">
      <Panel className="overflow-hidden p-0">
        <div className="border-b bg-secondary/45 p-6">
          <BrandLogo className="mx-auto mb-5 w-full max-w-[18rem] rounded-2xl border border-primary/25 object-cover shadow-[0_14px_40px_rgba(255,196,0,.15)]" />
          <Link href="/" className="mb-5 inline-flex items-center gap-2 text-sm font-semibold text-muted-foreground hover:text-primary">
            <ArrowRight size={16} aria-hidden="true" />
            الرئيسية
          </Link>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-bold text-muted-foreground">مساحة خاصة</p>
              <h1 className="mt-1 text-2xl font-extrabold">{content.title}</h1>
            </div>
            <LockKeyhole className="text-primary" aria-hidden="true" />
          </div>
        </div>
        <form onSubmit={signIn} className="grid gap-4 p-6">
          {role === 'admin' ? (
            <Field
              label="مفتاح الإدارة"
              type="password"
              autoComplete="current-password"
              value={credentials.adminKey}
              onChange={(event) => setCredentials({ ...credentials, adminKey: event.target.value })}
              placeholder="أدخل المفتاح"
              required
            />
          ) : (
            <>
              <Field
                label="رقم الجوال"
                type="tel"
                autoComplete="username"
                value={credentials.phone}
                onChange={(event) => setCredentials({ ...credentials, phone: event.target.value })}
                placeholder="05xxxxxxxx"
                required
              />
              <Field
                label="كلمة المرور"
                type="password"
                autoComplete="current-password"
                value={credentials.password}
                onChange={(event) => setCredentials({ ...credentials, password: event.target.value })}
                placeholder="••••••••"
                required
              />
            </>
          )}
          <Button data-testid="button-login" type="submit" className="mt-1 w-full" disabled={pending}>
            {pending ? 'جارٍ التحقق...' : content.submit}
          </Button>
          <Feedback text={message} error={message.startsWith('تعذر') || message.startsWith('أدخل')} />
        </form>
      </Panel>
      {message.startsWith('تم') && (
        <div className="mt-4">
          <Feedback text={message} />
        </div>
      )}
      {role === 'captain' && (
        <p className="mt-5 text-center text-sm text-muted-foreground">
          كابتن جديد؟{' '}
          <button onClick={() => setShowSignup(true)} className="font-bold text-primary hover:underline">
            اطلب إنشاء حساب
          </button>
        </p>
      )}
      <footer className="mt-6 text-center text-xs text-muted-foreground">
        تم تطويره من قبل Hamza rajeh{' '}
        <a className="font-semibold text-primary hover:underline" href="tel:0790905611">
          0790905611
        </a>
      </footer>
      {showSignup && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-foreground/30 p-5 backdrop-blur-sm">
          <Panel className="w-full max-w-lg">
            <div className="mb-6 flex items-start justify-between">
              <div>
                <p className="text-xs font-bold tracking-[.15em] text-primary">طلب انضمام</p>
                <h2 className="mt-1 text-2xl font-extrabold">إنشاء حساب كابتن</h2>
              </div>
              <button onClick={() => setShowSignup(false)} aria-label="إغلاق"><X /></button>
            </div>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                setMessage('');
                submitSignup.mutate({
                  data: {
                    ...signup,
                    email: signup.email.trim() || undefined,
                  },
                }, {
                  onSuccess: () => {
                    setMessage('تم استلام طلبك. سيظهر للمسؤول للمراجعة.');
                    setShowSignup(false);
                  },
                  onError: (error) => setMessage(
                    getApiErrorMessage(error) ?? 'تعذر إرسال الطلب. تحقق من البيانات وحاول مرة أخرى.',
                  ),
                });
              }}
              className="grid gap-4"
            >
              <Field label="الاسم" value={signup.name} onChange={(event) => setSignup({ ...signup, name: event.target.value })} required />
              <Field label="رقم الجوال" type="tel" value={signup.phone} onChange={(event) => setSignup({ ...signup, phone: event.target.value })} required />
              <Field label="البريد الإلكتروني (اختياري)" type="email" value={signup.email} onChange={(event) => setSignup({ ...signup, email: event.target.value })} />
              <Field label="كلمة المرور" type="password" autoComplete="new-password" value={signup.password} onChange={(event) => setSignup({ ...signup, password: event.target.value })} required />
              <Button data-testid="button-submit-signup" type="submit" disabled={submitSignup.isPending}>
                {submitSignup.isPending ? 'جارٍ الإرسال...' : 'إرسال الطلب'}
              </Button>
              <Feedback text={message} error={message.startsWith('تعذر')} />
            </form>
          </Panel>
        </div>
      )}
    </div>
  </main>;
}
