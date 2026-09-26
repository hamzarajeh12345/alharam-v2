import { Link } from 'wouter';
import { BriefcaseBusiness, Calculator, CarFront } from 'lucide-react';
import { Panel } from '@/components/shahm-ui';

const workspaces = [
  { href: '/captain/login', label: 'دخول الكابتن', icon: CarFront },
  { href: '/accountant/login', label: 'دخول المحاسب', icon: Calculator },
  { href: '/admin/login', label: 'دخول الإدارة', icon: BriefcaseBusiness },
];

export default function Home() {
  return <main
    dir="rtl"
    className="shahm-background relative grid min-h-[100dvh] place-items-center bg-background px-5 pb-16 pt-10"
  >
    <div className="w-full max-w-xl">
      <Panel className="text-center">
        <span className="mx-auto mb-5 grid h-14 w-14 place-items-center rounded-2xl bg-primary text-2xl font-extrabold text-primary-foreground">
          ش
        </span>
        <h1 className="text-3xl font-extrabold">أهلاً بك في شهم</h1>
        <p className="mt-3 text-sm text-muted-foreground">اختر مساحة الدخول الخاصة بك</p>
        <nav aria-label="مساحات الدخول" className="mt-7 grid gap-3 sm:grid-cols-3">
          {workspaces.map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              className="flex min-h-14 items-center justify-center gap-2 rounded-xl border border-primary/20 bg-card px-3 py-3 text-sm font-bold transition hover:border-primary hover:bg-primary/10"
            >
              <Icon size={18} aria-hidden="true" />
              {label}
            </Link>
          ))}
        </nav>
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
