import { Link } from 'wouter';
import { Panel } from '@/components/haram-ui';
import { BrandBanner } from '@/components/brand-logo';

export default function CaptainHome() {
  return <main
    dir="rtl"
    className="haram-background relative grid min-h-[100dvh] place-items-center bg-background px-5 pb-16 pt-10"
  >
    <div className="w-full max-w-xl">
      <Panel className="text-center">
        <BrandBanner className="mb-6 aspect-video w-full rounded-2xl border border-primary/30 object-cover shadow-[0_18px_50px_rgba(255,196,0,.18)]" />
        <h1 className="text-3xl font-extrabold">أهلاً بك كابتن</h1>
        <p className="mt-3 text-sm text-muted-foreground">هذه مساحة الكباتن فقط</p>
        <Link
          href="/captain/login"
          className="mt-7 flex min-h-12 items-center justify-center rounded-xl bg-primary px-4 py-3 text-sm font-bold text-primary-foreground transition hover:opacity-90"
        >
          دخول الكابتن
        </Link>
        <p className="mt-5 text-sm text-muted-foreground">
          كابتن جديد؟{' '}
          <Link href="/captain/login#signup" className="font-bold text-primary hover:underline">
            اطلب إنشاء حساب
          </Link>
        </p>
      </Panel>
      <footer className="fixed inset-x-0 bottom-3 text-center text-xs text-muted-foreground/70">
        تم تطويره من قبل Hamza rajeh{' '}
        <a className="font-semibold text-primary hover:underline" href="tel:0790905611">
          0790905611
        </a>
      </footer>
    </div>
  </main>;
}
