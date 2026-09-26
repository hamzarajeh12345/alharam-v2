export type AppRole = 'admin' | 'accountant' | 'captain';

export function hasRoleAccess(role: AppRole): boolean {
  if (typeof window === 'undefined') return false;
  if (role === 'admin') return Boolean(localStorage.getItem('shahm_admin_key'));
  return localStorage.getItem('shahm_role') === role && Boolean(localStorage.getItem('shahm_token'));
}

export function clearSession(): void {
  localStorage.removeItem('shahm_token');
  localStorage.removeItem('shahm_role');
  localStorage.removeItem('shahm_admin_key');
}

export function startRoleSession(role: AppRole, value: string): void {
  clearSession();
  if (role === 'admin') {
    localStorage.setItem('shahm_admin_key', value);
  } else {
    localStorage.setItem('shahm_token', value);
    localStorage.setItem('shahm_role', role);
  }
}