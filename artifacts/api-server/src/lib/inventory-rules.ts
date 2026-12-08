import { money, normalizePhone, type Account, type HaramState } from "./haram-state";

/**
 * Inventory rules (قواعد الجرد):
 * 1. Every captain keeps a reserved floor of 1 JD (1000 fils) that can never
 *    be spent or withdrawn, so the weekly group subscription can always be paid.
 * 2. A captain may take a request (reply to it) only while ACTIVE and holding
 *    at least commission + reserve.
 * 3. The 👍 charge needs the same condition; otherwise the reply is REJECTED.
 * 5. Withdrawable = balance − reserve − pending withdrawals.
 */
export const CAPTAIN_RESERVED_BALANCE_FILS = 1000;
export const CAPTAIN_RESERVED_BALANCE = CAPTAIN_RESERVED_BALANCE_FILS / 1000;

/** The sweep looks back 60 hours (60 * 60 * 60 seconds). */
export const SWEEP_LOOKBACK_SECONDS = 60 * 60 * 60;
export const RECOVERY_LOOKBACK_SECONDS = 24 * 60 * 60;

export type ChargeOptions = { allowNegativeBalance?: boolean };

/** ACTIVE = a registered captain account that the administration has not suspended. */
export function isActiveCaptain(captain: Account | undefined): boolean {
  return Boolean(captain && !captain.removedFromGroup);
}

export function requiredBalanceFor(commission: number): number {
  return money(commission + CAPTAIN_RESERVED_BALANCE);
}

export function hasBalanceForCommission(balance: number, commission: number): boolean {
  return money(balance) >= requiredBalanceFor(commission);
}

export function pendingWithdrawalTotal(state: HaramState, phone: string, excludeId?: string): number {
  return money(
    state.withdrawalRequests
      .filter((request) => request.phone === phone && request.status === "pending" && request.id !== excludeId)
      .reduce((total, request) => total + request.amount, 0),
  );
}

export function withdrawableBalance(state: HaramState, captain: Account, excludeRequestId?: string): number {
  return Math.max(
    0,
    money(captain.balance - CAPTAIN_RESERVED_BALANCE - pendingWithdrawalTotal(state, captain.phone, excludeRequestId)),
  );
}

/**
 * The captain's balance at a past moment, rebuilt from the ledger: the current
 * balance minus every captain-wallet movement recorded after that moment.
 */
export function captainBalanceAt(state: HaramState, captain: Account, at: Date): number {
  const atMs = at.getTime();
  const hasAccountantRole = state.accountants.some((account) => account.phone === captain.phone);
  const later = state.ledger
    .filter((entry) =>
      entry.phone === captain.phone &&
      (entry.accountType === "captain" || (!entry.accountType && !hasAccountantRole)) &&
      Date.parse(entry.createdAt) > atMs,
    )
    .reduce((total, entry) => total + entry.amount, 0);
  return money(captain.balance - later);
}

/** Admin numbers listed in WHATSAPP_EXCLUDED_PHONES are never moderated. */
export function excludedPhones(): Set<string> {
  return new Set(
    String(process.env.WHATSAPP_EXCLUDED_PHONES || "")
      .split(/[\s,،;]+/u)
      .map((phone) => normalizePhone(phone))
      .filter(Boolean),
  );
}

export function isExcludedPhone(phone: string): boolean {
  return excludedPhones().has(normalizePhone(phone));
}

/** Keep a bounded list of message ids (newest first). */
export function rememberId(list: string[], id: string, limit = 10_000): void {
  if (list.includes(id)) return;
  list.unshift(id);
  if (list.length > limit) list.length = limit;
}
