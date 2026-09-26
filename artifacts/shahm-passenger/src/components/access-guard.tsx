import { useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'wouter';
import { ShieldCheck } from 'lucide-react';
import { hasRoleAccess, type AppRole } from '@/lib/access';
import { Panel } from '@/components/shahm-ui';

export function AccessGuard({ role, children }: { role: AppRole; children: ReactNode }) {
  const [, setLocation] = useLocation();
  const [allowed, setAllowed] = useState(() => hasRoleAccess(role));
  const loginPath = `/${role}/login`;
  useEffect(() => {
    const nextAllowed = hasRoleAccess(role);
    setAllowed(nextAllowed);
    if (!nextAllowed) setLocation(loginPath);
  }, [loginPath, role, setLocation]);
  if (allowed) return <>{children}</>;
  return <div className="shahm-background grid min-h-[100dvh] place-items-center bg-background p-5"><Panel className="w-full max-w-md text-center"><ShieldCheck className="mx-auto mb-4 text-primary" size={36} /><h1 className="text-2xl font-extrabold">هذه الصفحة غير متاحة</h1><p className="my-3 text-sm text-muted-foreground">ليس لديك صلاحية للوصول إلى هذه المساحة.</p><Link href={loginPath} className="font-bold text-primary">تسجيل الدخول إلى المساحة</Link></Panel></div>;
}