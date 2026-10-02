import { type ReactNode, useState } from 'react';
import { Activity, ArrowUpRight, BarChart3, CircleDollarSign, ClipboardList, Link2, LogOut, Menu, Plus, Settings2, UserPlus, Users, WalletCards, X } from 'lucide-react';
import { Link, useLocation } from 'wouter';
import { Button } from '@/components/shahm-ui';
import { BrandLogo, BrandMark } from '@/components/brand-logo';
import { clearSession, type AppRole } from '@/lib/access';

export function Shell({ children, role, title }: { children: ReactNode; role: AppRole; title: string }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [, setLocation] = useLocation();
  const navigation = role === 'admin'
    ? [{ href: '/admin', label: 'نظرة عامة', icon: BarChart3 }, { href: '/admin?view=accounts', label: 'الحسابات والأرصدة', icon: Users }, { href: '/admin?view=inventory', label: 'جرد الجروب', icon: ClipboardList }, { href: '/admin?view=settings', label: 'العمولات والبوت', icon: Settings2 }, { href: '/admin?view=approvals', label: 'طلبات الانضمام والشحن', icon: UserPlus }, { href: '/admin?view=ledger', label: 'سجل الحركة', icon: Activity }]
    : role === 'accountant'
      ? [{ href: '/accountant', label: 'المحفظة', icon: WalletCards }, { href: '/accountant#transfer', label: 'تحويل رصيد', icon: ArrowUpRight }, { href: '/accountant#commission', label: 'جرد', icon: Plus }]
      : [{ href: '/captain', label: 'ملفي المالي', icon: WalletCards }, { href: '/captain#topup', label: 'طلب شحن رصيد', icon: CircleDollarSign }, { href: '/captain#ledger', label: 'سجل العمليات', icon: Activity }];
  const logout = () => { clearSession(); setLocation(`/${role}/login`); };
  return <div className="shahm-background min-h-[100dvh] bg-background">
    <aside className={`fixed inset-y-0 right-0 z-30 w-72 max-w-[85vw] border-l bg-card p-5 transition-transform md:translate-x-0 ${mobileOpen ? 'translate-x-0' : 'translate-x-full'}`}>
      <div className="mb-10 flex items-center justify-between"><Link href="/" aria-label="الرئيسية" className="inline-flex items-center"><BrandLogo className="h-24 w-[4.5rem] rounded-xl object-cover shadow-sm" /></Link><button className="md:hidden" onClick={() => setMobileOpen(false)} aria-label="إغلاق القائمة"><X size={20} /></button></div>
      <p className="mb-3 px-3 text-xs font-bold tracking-[.17em] text-muted-foreground">مساحة العمل</p>
      <nav className="grid gap-1">{navigation.map(({ href, label, icon: Icon }) => <Link key={href} href={href} onClick={() => setMobileOpen(false)} className="flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-bold text-muted-foreground transition hover:bg-muted hover:text-foreground"><Icon size={18} />{label}</Link>)}</nav>
      <div className="absolute bottom-5 left-5 right-5 border-t pt-4"><Button variant="ghost" className="w-full justify-start" onClick={logout}><LogOut size={17} />تسجيل الخروج</Button></div>
    </aside>
    <main className="min-h-[100dvh] md:mr-72">
      <header className="sticky top-0 z-20 flex min-h-[60px] items-center justify-between border-b bg-background/90 px-4 py-2 backdrop-blur md:h-[76px] md:px-10 md:py-0"><div className="flex items-center gap-3"><button className="rounded-xl p-2 hover:bg-muted md:hidden" onClick={() => setMobileOpen(true)} aria-label="فتح القائمة"><Menu size={20} /></button><div><p className="flex items-center gap-2 text-xs font-bold text-muted-foreground"><BrandMark className="h-7 w-7 rounded-md object-cover" />{role === 'admin' ? 'الإدارة' : role === 'accountant' ? 'المحاسب' : 'الكابتن'}</p><h1 className="text-lg font-extrabold">{title}</h1></div></div><div className="hidden items-center gap-3 sm:flex"><span className="flex items-center gap-2 text-xs font-bold text-primary"><span className="h-2 w-2 rounded-full bg-primary" />النظام متصل</span><div className="grid h-9 w-9 place-items-center rounded-full bg-accent/20 text-sm font-extrabold text-accent-foreground">{role === 'admin' ? 'إ' : role === 'accountant' ? 'م' : 'ك'}</div></div></header>
      <div className="mx-auto w-full max-w-[1500px] p-4 md:p-10">{children}</div>
    </main>
  </div>;
}
