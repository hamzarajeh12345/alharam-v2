import { Link } from 'wouter';
import { BriefcaseBusiness, Calculator, UserPlus } from 'lucide-react';
import { Panel } from '@/components/haram-ui';
import { BrandBanner } from '@/components/brand-logo';
const workspaces = [
  { href: '/admin/login', label: 'دخول الإدارة', icon: BriefcaseBusiness },
  { href: '/accountant/login', label: 'دخول المحاسب', icon: Calculator },
  { href: '/admin/login#signup', label: 'طلب انضمام كابتن', icon: UserPlus },
];

export default function Home() {
  return <main
    dir="rtl"
    className="haram-background relative grid min-h-[100dvh] place-items-center bg-background px-5 pb-16 pt-10"
  >
    <div className="w-full max-w-xl">
      <Panel className="text-center">
        <BrandBanner className="mb-6 aspect-video w-full rounded-2xl border border-primary/30 object-cover shadow-[0_18px_50px_rgba(255,196,0,.18)]" />
        <h1 className="text-3xl font-extrabold">أهلاً بك</h1>
        <p className="mt-3 text-sm text-muted-foreground">مساحة الإدارة والمحاسبة</p>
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
