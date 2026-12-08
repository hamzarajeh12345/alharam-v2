import { type ReactNode, useState } from 'react';
import { Activity, ArrowDownLeft, ArrowUpRight, BarChart3, Calculator, CarFront, ClipboardList, LogOut, Menu, Plus, Scale, Settings2, ShieldCheck, UserPlus, Users, WalletCards, X } from 'lucide-react';
import { Link, useLocation, useSearch } from 'wouter';
import { Button } from '@/components/haram-ui';
import { BrandLogo, BrandMark } from '@/components/brand-logo';
import { clearSession, type AppRole } from '@/lib/access';

type NavItem = { href: string; label: string; icon: typeof BarChart3 };

const NAVIGATION: Record<AppRole, NavItem[]> = {
  admin: [
    { href: '/admin', label: 'نظرة عامة', icon: BarChart3 },
    { href: '/admin?view=accounts', label: 'الحسابات والأرصدة', icon: Users },
    { href: '/admin?view=approvals', label: 'الطلبات: انضمام وشحن وسحب', icon: UserPlus },
    { href: '/admin?view=inventory', label: 'جرد الجروب', icon: ClipboardList },
    { href: '/admin?view=rules', label: 'قواعد الجرد', icon: Scale },
    { href: '/admin?view=settings', label: 'العمولات والبوت', icon: Settings2 },
    { href: '/admin?view=ledger', label: 'سجل الحركة', icon: Activity },
  ],
  accountant: [
    { href: '/accountant', label: 'المحفظة', icon: WalletCards },
    { href: '/accountant#transfer', label: 'تحويل رصيد', icon: ArrowUpRight },
    { href: '/accountant#commission', label: 'إضافة عمولة', icon: Plus },
  ],
  captain: [
    { href: '/captain', label: 'ملفي المالي', icon: WalletCards },
    { href: '/captain#topup', label: 'طلب شحن رصيد', icon: Plus },
    { href: '/captain#withdraw', label: 'طلب سحب رصيد', icon: ArrowDownLeft },
    { href: '/captain#ledger', label: 'سجل العمليات', icon: Activity },
  ],
};

const ROLE_LABEL: Record<AppRole, string> = { admin: 'الإدارة', accountant: 'المحاسب', captain: 'الكابتن' };
const ROLE_ICON: Record<AppRole, typeof BarChart3> = { admin: ShieldCheck, accountant: Calculator, captain: CarFront };

function RoleIcon({ role }: { role: AppRole }) {
  const Icon = ROLE_ICON[role];
  return <div title={ROLE_LABEL[role]} className="grid h-10 w-10 place-items-center rounded-full border border-primary/30 bg-primary/10 text-primary"><Icon size={18} /></div>;
}

export function Shell({ children, role, title }: { children: ReactNode; role: AppRole; title: string }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [location, setLocation] = useLocation();
  const search = useSearch();
  const current = `${location}${search ? `?${search}` : ''}`;
  const isActive = (href: string) => !href.includes('#') && href === current;
  const logout = () => { clearSession(); setLocation(`/${role}/login`); };
  return <div className="haram-background min-h-[100dvh] bg-background">
    {mobileOpen && <button aria-label="إغلاق القائمة" className="fixed inset-0 z-20 bg-black/60 backdrop-blur-sm md:hidden" onClick={() => setMobileOpen(false)} />}
    <aside className={`fixed inset-y-0 right-0 z-30 flex w-72 flex-col border-l border-primary/15 bg-[#0d0d0e]/95 p-5 backdrop-blur transition-transform md:translate-x-0 ${mobileOpen ? 'translate-x-0' : 'translate-x-full'}`}>
      <div className="mb-6 flex items-start justify-between gap-3">
        <Link href="/" aria-label="الصفحة الرئيسية" className="block flex-1"><BrandLogo className="w-full rounded-2xl border border-primary/20 object-cover shadow-[0_10px_30px_rgba(255,196,0,.12)]" /></Link>
        <button className="rounded-lg p-1 text-muted-foreground hover:text-foreground md:hidden" onClick={() => setMobileOpen(false)} aria-label="إغلاق القائمة"><X size={20} /></button>
      </div>
      <p className="mb-3 px-3 text-xs font-bold tracking-[.17em] text-muted-foreground">مساحة العمل</p>
      <nav className="grid gap-1 overflow-y-auto">{NAVIGATION[role].map(({ href, label, icon: Icon }) => {
        const active = isActive(href);
        return <Link key={href} href={href} onClick={() => setMobileOpen(false)} aria-current={active ? 'page' : undefined} className={`flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-bold transition ${active ? 'bg-primary text-primary-foreground shadow-[0_8px_24px_rgba(255,196,0,.25)]' : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`}><Icon size={18} />{label}</Link>;
      })}</nav>
      <div className="mt-auto border-t pt-4"><Button variant="ghost" className="w-full justify-start" onClick={logout}><LogOut size={17} />تسجيل الخروج</Button></div>
    </aside>
    <main className="min-h-[100dvh] md:mr-72">
      <header className="sticky top-0 z-10 flex h-[76px] items-center justify-between border-b border-primary/10 bg-background/85 px-5 backdrop-blur md:px-10">
        <div className="flex items-center gap-3">
          <button className="rounded-xl p-2 hover:bg-muted md:hidden" onClick={() => setMobileOpen(true)} aria-label="فتح القائمة"><Menu size={20} /></button>
          <BrandMark className="h-10 w-10 rounded-xl" />
          <div><p className="text-xs font-bold text-primary">الهرم · {ROLE_LABEL[role]}</p><h1 className="text-lg font-extrabold">{title}</h1></div>
        </div>
        <RoleIcon role={role} />
      </header>
      <div className="mx-auto max-w-[1500px] p-5 md:p-10">{children}</div>
    </main>
  </div>;
}
