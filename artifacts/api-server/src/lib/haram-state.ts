import { randomInt, randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, pool, haramStateTable } from "@workspace/db";
import { CAPTAIN_RESERVED_BALANCE, pendingWithdrawalTotal, withdrawableBalance, type ChargeOptions } from "./inventory-rules";

export type CommissionCategory = "passengers" | "rearSeats" | "orders";
export type Account = {
  id: string;
  name: string;
  phone: string;
  email: string;
  password: string;
  pin: string;
  balance: number;
  removedFromGroup: boolean;
  nameSetupRequired?: boolean;
  stats?: Stats;
  createdAt?: string;
};
export type Stats = {
  passengers: number;
  rearSeats: number;
  orders: number;
  totalCommission: number;
};
export type InventoryItem = {
  category: CommissionCategory;
  price: number;
};
export type InventorySettlement = InventoryItem & {
  referenceId: string;
  commission: number;
};
export type InventoryReconciliationRun = {
  startAt: string;
  appliedAt: string;
  historyMessageCount: number;
  planHash: string;
};
export type InventoryRequest = {
  messageId: string;
  chatId: string;
  producerPhone: string;
  category: CommissionCategory;
  categories?: CommissionCategory[];
  items?: InventoryItem[];
  commissionOverride?: number;
  price: number;
  commission: number;
  createdAt: string;
  settlementId?: string;
  settlementStatus?: "settled" | "reversed";
};
export type InventoryConfirmation = {
  messageId: string;
  requestMessageId: string;
  settlementId?: string;
  consumerPhone: string;
  producerPhone: string;
  approvalReactionBy?: string;
  category: CommissionCategory;
  categories?: CommissionCategory[];
  items?: InventoryItem[];
  commissionOverride?: number;
  price: number;
  commission: number;
  settlementIds?: Partial<Record<CommissionCategory, string>>;
  settlements?: InventorySettlement[];
  // settled = CHARGED, rejected = REJECTED (see inventory-rules.ts)
  status: "pending" | "settling" | "settled" | "rejecting" | "rejected" | "reversed";
  rejectionReason?: "inactive" | "insufficient-balance" | "missing-account";
  balanceAtReply?: number;
  deleteCompleted: boolean;
  notificationCompleted: boolean;
  rejectionMessage: string;
  createdAt: string;
};
export type PaymentMethod = {
  id: string;
  name: string;
  details: string;
  whatsappNumbers: string[];
};
export type LedgerEntry = {
  id: string;
  type: string;
  phone: string;
  amount: number;
  note: string;
  linkedPhone: string;
  createdAt: string;
  accountType?: "captain" | "accountant";
  category?: CommissionCategory;
  quantity?: number;
  price?: number;
  commissionReferenceId?: string;
};
export type HaramState = {
  settings: {
    groupId: string;
    groupLink: string;
    whatsappNumber: string;
    passengerCommission: number;
    orderCommission: number;
    groupFloorFee: number;
    lastGroupFloorChargeWeek: string;
    paymentMethods: PaymentMethod[];
  };
  accountants: Account[];
  captains: Account[];
  signupRequests: Array<{
    id: string;
    name: string;
    phone: string;
    email: string;
    password: string;
    status: "pending" | "approved" | "rejected";
    createdAt: string;
  }>;
  ledger: LedgerEntry[];
  inventoryRequests: InventoryRequest[];
  inventoryConfirmations: InventoryConfirmation[];
  inventoryReconciliationRuns: InventoryReconciliationRun[];
  sessions: Record<string, { phone: string; role: "captain" | "accountant"; createdAt: string }>;
  topupRequests: TopupRequest[];
  withdrawalRequests: WithdrawalRequest[];
  /** Reaction message ids already applied, so a replay never charges twice. */
  processedMessageIds: string[];
  /** Replies the automatic sweep already deleted. */
  sweptMessageIds: string[];
  receiptImages?: Record<string, string>;
};
export type WithdrawalRequest = {
  id: string;
  name: string;
  phone: string;
  amount: number;
  note: string;
  status: "pending" | "approved" | "rejected";
  createdAt: string;
  resolvedAt?: string;
};
export type TopupRequest = {
  id: string;
  name: string;
  phone: string;
  amount: number;
  note: string;
  receiptUrl?: string;
  paymentMethodId?: string;
  paymentMethodName?: string;
  paymentMethodDetails?: string;
  status: "pending" | "approved" | "rejected";
  createdAt: string;
};

export const GROUP_FLOOR_FEE_PER_CAPTAIN = 0.5;
export const PASSENGER_COMMISSION_PER_FIVE = 0.75;
export const ORDER_COMMISSION_PER_FIVE = 1;

export const money = (value: unknown): number =>
  Math.round(Number(value || 0) * 100) / 100;

export function normalizePhone(value: unknown): string {
  let digits = String(value || "").replace(/\D/g, "");
  if (digits.startsWith("00962")) digits = digits.slice(5);
  else if (digits.startsWith("962")) digits = digits.slice(3);
  else if (digits.startsWith("0")) digits = digits.slice(1);
  return digits ? `962${digits}` : "";
}

export function emptyStats(): Stats {
  return {
    passengers: 0,
    rearSeats: 0,
    orders: 0,
    totalCommission: 0,
  };
}

export function defaultState(): HaramState {
  return {
    settings: {
      groupId: "",
      groupLink: "",
      whatsappNumber: "",
      passengerCommission: PASSENGER_COMMISSION_PER_FIVE,
      orderCommission: ORDER_COMMISSION_PER_FIVE,
      groupFloorFee: GROUP_FLOOR_FEE_PER_CAPTAIN,
      lastGroupFloorChargeWeek: "",
      paymentMethods: [],
    },
    accountants: [],
    captains: [],
    signupRequests: [],
    ledger: [],
    inventoryRequests: [],
    inventoryConfirmations: [],
    inventoryReconciliationRuns: [],
    sessions: {},
    topupRequests: [],
    withdrawalRequests: [],
    processedMessageIds: [],
    sweptMessageIds: [],
  };
}

function normalizeStats(stats: unknown): Stats {
  if (!stats || typeof stats !== "object") return emptyStats();
  const value = stats as Record<string, unknown>;
  return {
    passengers: Number(value.passengers) || 0,
    rearSeats: Number(value.rearSeats) || 0,
    orders: Number(value.orders) || 0,
    totalCommission: money(value.totalCommission),
  };
}

function normalizeState(value: unknown): HaramState {
  const source = value && typeof value === "object"
    ? value as Partial<HaramState> & { pairs?: unknown }
    : {};
  const { pairs: _legacyPairs, ...stored } = source;
  const defaults = defaultState();
  return {
    ...defaults,
    ...stored,
    settings: {
      ...defaults.settings,
      ...(stored.settings || {}),
      passengerCommission: PASSENGER_COMMISSION_PER_FIVE,
      orderCommission: ORDER_COMMISSION_PER_FIVE,
      groupFloorFee: GROUP_FLOOR_FEE_PER_CAPTAIN,
      lastGroupFloorChargeWeek: stored.settings?.lastGroupFloorChargeWeek || "",
      paymentMethods: Array.isArray(stored.settings?.paymentMethods)
        ? stored.settings.paymentMethods
            .filter((method) => method && method.id && method.name && method.details)
            .map((method) => ({
              id: String(method.id),
              name: String(method.name),
              details: String(method.details),
              whatsappNumbers: Array.isArray(method.whatsappNumbers)
                ? method.whatsappNumbers.map(String).filter(Boolean)
                : [],
            }))
        : [],
    },
    accountants: Array.isArray(stored.accountants) ? stored.accountants : [],
    captains: Array.isArray(stored.captains)
      ? stored.captains.map((captain) => {
          const { role: _legacyRole, ...account } = captain as Account & { role?: unknown };
          return { ...account, stats: normalizeStats(account.stats) };
        })
      : [],
    signupRequests: Array.isArray(stored.signupRequests) ? stored.signupRequests : [],
    ledger: Array.isArray(stored.ledger) ? stored.ledger : [],
    inventoryRequests: Array.isArray(stored.inventoryRequests) ? stored.inventoryRequests : [],
    inventoryConfirmations: Array.isArray(stored.inventoryConfirmations) ? stored.inventoryConfirmations : [],
    inventoryReconciliationRuns: Array.isArray(stored.inventoryReconciliationRuns)
      ? stored.inventoryReconciliationRuns
      : [],
    sessions: stored.sessions && typeof stored.sessions === "object" ? stored.sessions : {},
    topupRequests: Array.isArray(stored.topupRequests) ? stored.topupRequests : [],
    withdrawalRequests: Array.isArray(stored.withdrawalRequests) ? stored.withdrawalRequests : [],
    processedMessageIds: Array.isArray(stored.processedMessageIds)
      ? stored.processedMessageIds.filter((id): id is string => typeof id === "string")
      : [],
    sweptMessageIds: Array.isArray(stored.sweptMessageIds)
      ? stored.sweptMessageIds.filter((id): id is string => typeof id === "string")
      : [],
    receiptImages: stored.receiptImages && typeof stored.receiptImages === "object"
      ? Object.fromEntries(
          Object.entries(stored.receiptImages)
            .filter(([id, value]) => typeof id === "string" && typeof value === "string" && value.startsWith("data:image/"))
            .slice(0, 500),
        )
      : {},
  };
}

export async function getState(): Promise<HaramState> {
  const rows = await db
    .select({ data: haramStateTable.data })
    .from(haramStateTable)
    .where(eq(haramStateTable.id, 1))
    .limit(1);
  if (rows[0]?.data) {
    return normalizeState(rows[0].data);
  }
  const state = defaultState();
  await db.insert(haramStateTable).values({ id: 1, data: state });
  return state;
}

export async function saveState(state: HaramState): Promise<void> {
  await db
    .insert(haramStateTable)
    .values({ id: 1, data: state })
    .onConflictDoUpdate({
      target: haramStateTable.id,
      set: { data: state },
    });
}

export async function updateStateAtomically<T>(
  update: (state: HaramState) => T,
): Promise<T> {
  await getState();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock($1)", [71620931]);
    const result = await client.query<{ data: unknown }>(
      "SELECT data FROM haram_state WHERE id = 1 FOR UPDATE",
    );
    if (!result.rows[0]) throw new Error("Haram state row is missing");
    const state = normalizeState(result.rows[0].data);
    const value = update(state);
    await client.query("UPDATE haram_state SET data = $1 WHERE id = 1", [
      JSON.stringify(state),
    ]);
    await client.query("COMMIT");
    return value;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

export function findCaptain(state: HaramState, phone: unknown): Account | undefined {
  const normalized = normalizePhone(phone);
  return state.captains.find((captain) => captain.phone === normalized);
}

export function findAccountant(state: HaramState, phone: unknown): Account | undefined {
  const normalized = normalizePhone(phone);
  return state.accountants.find((accountant) => accountant.phone === normalized);
}

export function createId(): string {
  return randomUUID();
}

export function createPin(): string {
  return String(randomInt(1000, 10000));
}

export function addLedger(
  state: HaramState,
  entry: Omit<LedgerEntry, "id" | "createdAt">,
): void {
  const isCaptain = state.captains.some((account) => account.phone === entry.phone);
  const isAccountant = state.accountants.some((account) => account.phone === entry.phone);
  const accountType = "accountType" in entry
    ? entry.accountType
    : isCaptain !== isAccountant
      ? isCaptain ? "captain" : "accountant"
      : undefined;
  state.ledger.unshift({
    ...entry,
    ...(accountType ? { accountType } : {}),
    id: createId(),
    amount: money(entry.amount),
    createdAt: new Date().toISOString(),
  });
}

export function commissionFor(
  state: HaramState,
  category: CommissionCategory,
  price: number,
): number {
  if (category === "orders") {
    return money((roundedOrderQuantity(price) / 5) * state.settings.orderCommission);
  }
  return money((roundedCommissionQuantity(price) / 5) * state.settings.passengerCommission);
}

export function roundedCommissionQuantity(price: number): number {
  return Math.max(5, Math.round(price / 5) * 5);
}

export function roundedOrderQuantity(price: number): number {
  return Math.max(5, Math.round(price / 5) * 5);
}

function roundedQuantityForCategory(category: CommissionCategory, price: number): number {
  return category === "orders"
    ? roundedOrderQuantity(price)
    : roundedCommissionQuantity(price);
}

export function recordCommission(
  state: HaramState,
  consumer: Account,
  producer: Account,
  category: CommissionCategory,
  price: number,
  source: "automatic" | "manual",
  referenceId?: string,
  commissionOverride?: number,
  options: ChargeOptions = {},
): number {
  if (consumer.phone === producer.phone) {
    throw new Error("المستهلك والمنتج يجب أن يكونا رقمين مختلفين");
  }
  const amount = commissionOverride ?? commissionFor(state, category, price);
  // The 1 JD reserve can never be spent; only the admin repair tools may
  // charge past it (allowNegativeBalance).
  if (!options.allowNegativeBalance && money(consumer.balance - amount) < CAPTAIN_RESERVED_BALANCE) {
    throw new InsufficientBalanceError(consumer.balance, amount);
  }
  const quantity = roundedQuantityForCategory(category, price);
  consumer.balance = money(consumer.balance - amount);
  producer.balance = money(producer.balance + amount);
  consumer.stats = normalizeStats(consumer.stats);
  producer.stats = normalizeStats(producer.stats);
  consumer.stats[category] = money(consumer.stats[category] + quantity);
  producer.stats[category] = money(producer.stats[category] + quantity);
  consumer.stats.totalCommission = money(consumer.stats.totalCommission + amount);
  producer.stats.totalCommission = money(producer.stats.totalCommission + amount);

  const label = category === "passengers"
    ? "برايفت"
    : category === "rearSeats"
      ? "كرسي خلفي"
      : "أوردر";
  const note = `جرد ${label} بسعر ${money(price)} د.أ — عمولة ${amount} د.أ`;
  addLedger(state, {
    type: "consumption",
    accountType: "captain",
    phone: consumer.phone,
    amount: -amount,
    note,
    linkedPhone: producer.phone,
    category,
    quantity,
    price: money(price),
    ...(referenceId ? { commissionReferenceId: referenceId } : {}),
  });
  addLedger(state, {
    type: "production",
    accountType: "captain",
    phone: producer.phone,
    amount,
    note: `عمولة من ${consumer.phone} — ${note}`,
    linkedPhone: consumer.phone,
    category,
    quantity,
    price: money(price),
    ...(referenceId ? { commissionReferenceId: referenceId } : {}),
  });
  return amount;
}

export class InsufficientBalanceError extends Error {
  constructor(readonly balance: number, readonly commission: number) {
    super(`الرصيد ${money(balance)} د.أ لا يكفي للعمولة ${money(commission)} د.أ مع الاحتياطي ${CAPTAIN_RESERVED_BALANCE} د.أ`);
    this.name = "InsufficientBalanceError";
  }
}

export function canReverseCommission(
  state: HaramState,
  referenceId: string,
  consumer: Account,
  producer: Account,
  category: CommissionCategory,
  price: number,
): boolean {
  if (state.ledger.some((entry) =>
    entry.commissionReferenceId === referenceId && entry.type === "commissionReversal",
  )) {
    return false;
  }
  const consumerEntry = state.ledger.find((entry) =>
    entry.commissionReferenceId === referenceId &&
    entry.type === "consumption" &&
    entry.phone === consumer.phone &&
    entry.linkedPhone === producer.phone,
  );
  const producerEntry = state.ledger.find((entry) =>
    entry.commissionReferenceId === referenceId &&
    entry.type === "production" &&
    entry.phone === producer.phone &&
    entry.linkedPhone === consumer.phone,
  );
  if (
    !consumerEntry ||
    !producerEntry ||
    consumerEntry.amount >= 0 ||
    producerEntry.amount <= 0 ||
    money(-consumerEntry.amount) !== money(producerEntry.amount) ||
    consumerEntry.category !== category ||
    producerEntry.category !== category ||
    money(consumerEntry.price) !== money(price) ||
    money(producerEntry.price) !== money(price)
  ) {
    return false;
  }
  return true;
}

export function reverseCommission(
  state: HaramState,
  referenceId: string,
  consumer: Account,
  producer: Account,
  category: CommissionCategory,
  price: number,
): boolean {
  if (!canReverseCommission(state, referenceId, consumer, producer, category, price)) return false;
  const producerEntry = state.ledger.find((entry) =>
    entry.commissionReferenceId === referenceId &&
    entry.type === "production" &&
    entry.phone === producer.phone &&
    entry.linkedPhone === consumer.phone,
  );
  if (!producerEntry) return false;
  const amount = money(producerEntry.amount);
  const quantity = producerEntry.quantity === undefined
    ? roundedQuantityForCategory(category, price)
    : money(producerEntry.quantity);
  consumer.balance = money(consumer.balance + amount);
  producer.balance = money(producer.balance - amount);
  consumer.stats = normalizeStats(consumer.stats);
  producer.stats = normalizeStats(producer.stats);
  consumer.stats[category] = money(consumer.stats[category] - quantity);
  producer.stats[category] = money(producer.stats[category] - quantity);
  consumer.stats.totalCommission = money(consumer.stats.totalCommission - amount);
  producer.stats.totalCommission = money(producer.stats.totalCommission - amount);

  const label = category === "passengers"
    ? "برايفت"
    : category === "rearSeats"
      ? "كرسي خلفي"
      : "أوردر";
  const note = `عكس عمولة جرد ${label} — التأكيد ${referenceId}`;
  addLedger(state, {
    type: "commissionReversal",
    accountType: "captain",
    phone: consumer.phone,
    amount,
    note,
    linkedPhone: producer.phone,
    category,
    quantity: -quantity,
    price: money(price),
    commissionReferenceId: referenceId,
  });
  addLedger(state, {
    type: "commissionReversal",
    accountType: "captain",
    phone: producer.phone,
    amount: -amount,
    note,
    linkedPhone: consumer.phone,
    category,
    quantity: -quantity,
    price: money(price),
    commissionReferenceId: referenceId,
  });
  return true;
}

export async function chargeGroupFloorFee(weekKey: string): Promise<boolean> {
  return updateStateAtomically((state) => {
    if (
      state.settings.lastGroupFloorChargeWeek &&
      state.settings.lastGroupFloorChargeWeek >= weekKey
    ) {
      return false;
    }
    const fee = GROUP_FLOOR_FEE_PER_CAPTAIN;
    for (const captain of state.captains) {
      if (captain.removedFromGroup) continue;
      captain.balance = money(captain.balance - fee);
      addLedger(state, {
        type: "groupFloor",
        accountType: "captain",
        phone: captain.phone,
        amount: -fee,
        note: `خصم أرضية الجروب الأسبوعية (${weekKey})`,
        linkedPhone: "group",
      });
    }
    state.settings.groupFloorFee = fee;
    state.settings.lastGroupFloorChargeWeek = weekKey;
    return true;
  });
}

export function publicCaptain(account: Account): Omit<Account, "password"> {
  const { password: _password, ...publicAccount } = account;
  return publicAccount;
}

export function captainProfile(state: HaramState, captain: Account) {
  const hasAccountantRole = state.accountants.some((account) => account.phone === captain.phone);
  const entries = state.ledger.filter(
    (entry) =>
      entry.phone === captain.phone &&
      (entry.accountType === "captain" || (!entry.accountType && !hasAccountantRole)),
  );
  return {
    name: captain.name,
    phone: captain.phone,
    email: captain.email,
    pin: captain.pin,
    balance: captain.balance,
    removedFromGroup: captain.removedFromGroup,
    nameSetupRequired: captain.nameSetupRequired === true,
    stats: captain.stats || emptyStats(),
    reservedBalance: CAPTAIN_RESERVED_BALANCE,
    pendingWithdrawals: pendingWithdrawalTotal(state, captain.phone),
    withdrawableBalance: withdrawableBalance(state, captain),
    withdrawalRequests: state.withdrawalRequests
      .filter((request) => request.phone === captain.phone)
      .slice(0, 50),
    ledger: entries,
    paymentMethods: state.settings.paymentMethods.map(({ id, name, details }) => ({
      id,
      name,
      details,
    })),
  };
}

function ammanDateKey(value: string | Date): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Amman",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(value));
  const values = Object.fromEntries(parts.map(({ type, value: part }) => [type, part]));
  return `${values.year}-${values.month}-${values.day}`;
}

function ammanWeekStartKey(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Amman",
    weekday: "short",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(values.weekday);
  const localDay = Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day));
  return new Date(localDay - weekday * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export function accountantProfile(state: HaramState, accountant: Account) {
  const hasCaptainRole = state.captains.some((account) => account.phone === accountant.phone);
  const ledger = state.ledger.filter(
    (entry) =>
      entry.phone === accountant.phone &&
      (entry.accountType === "accountant" || (!entry.accountType && !hasCaptainRole)),
  );
  const weekStart = ammanWeekStartKey();
  const weeklyTopupOutflow = money(
    ledger
      .filter(
        (entry) =>
          (entry.type === "topup" || entry.type === "transfer") &&
          entry.amount < 0 &&
          ammanDateKey(entry.createdAt) >= weekStart,
      )
      .reduce((total, entry) => total + Math.abs(entry.amount), 0),
  );
  const captains = state.captains.map((captain) => ({
    name: captain.name,
    phone: captain.phone,
    balance: captain.balance,
    stats: captain.stats || emptyStats(),
  }));
  return {
    name: accountant.name,
    phone: accountant.phone,
    email: accountant.email,
    pin: accountant.pin,
    balance: accountant.balance,
    removedFromGroup: accountant.removedFromGroup,
    ledger,
    weeklyTopupOutflow,
    captains,
    totals: {
      passengers: commissionQuantity(state, "passengers"),
      rearSeats: commissionQuantity(state, "rearSeats"),
      orders: commissionQuantity(state, "orders"),
    },
  };
}

export function commissionQuantity(
  state: HaramState,
  category: CommissionCategory,
): number {
  return money(
    state.ledger
      .filter((entry) =>
        entry.category === category &&
        (entry.type === "consumption" ||
          (entry.type === "commissionReversal" && entry.amount > 0)),
      )
      .reduce((total, entry) => total + (entry.quantity || 0), 0),
  );
}
