export type AppRole = 'admin' | 'accountant' | 'captain';

export function hasRoleAccess(role: AppRole): boolean {
  if (typeof window === 'undefined') return false;
  if (role === 'admin') return Boolean(sessionStorage.getItem('shahm_admin_key'));
  return sessionStorage.getItem('shahm_role') === role && Boolean(sessionStorage.getItem('shahm_token'));
}

export function clearSession(): void {
  sessionStorage.removeItem('shahm_token');
  sessionStorage.removeItem('shahm_role');
  sessionStorage.removeItem('shahm_admin_key');
}

export function startRoleSession(role: AppRole, value: string): void {
  clearSession();
  if (role === 'admin') {
    sessionStorage.setItem('shahm_admin_key', value);
  } else {
    sessionStorage.setItem('shahm_token', value);
    sessionStorage.setItem('shahm_role', role);
  }
}
