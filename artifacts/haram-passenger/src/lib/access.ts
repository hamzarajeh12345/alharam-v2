export type AppRole = 'admin' | 'accountant' | 'captain';

export function hasRoleAccess(role: AppRole): boolean {
  if (typeof window === 'undefined') return false;
  if (role === 'admin') return Boolean(sessionStorage.getItem('haram_admin_key'));
  return sessionStorage.getItem('haram_role') === role && Boolean(sessionStorage.getItem('haram_token'));
}

export function clearSession(): void {
  sessionStorage.removeItem('haram_token');
  sessionStorage.removeItem('haram_role');
  sessionStorage.removeItem('haram_admin_key');
}

export function startRoleSession(role: AppRole, value: string): void {
  clearSession();
  if (role === 'admin') {
    sessionStorage.setItem('haram_admin_key', value);
  } else {
    sessionStorage.setItem('haram_token', value);
    sessionStorage.setItem('haram_role', role);
  }
}
