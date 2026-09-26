import { randomInt, randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, pool, shahmStateTable } from "@workspace/db";

export type CommissionCategory = "passengers" | "orders";
export type Account = {
  id: string;
  name: string;
  phone: string;
  email: string;
  password: string;
  pin: string;
  balance: number;
  removedFromGroup: boolean;
  stats?: Stats;
  createdAt?: string;
};
export type Stats = {
  passengers: number;
  orders: number;
  totalCommission: number;
};
export type InventoryRequest = {
  messageId: string;
  chatId: string;
  producerPhone: string;
  category: CommissionCategory;
  price: number;
  commission: number;
  createdAt: string;
};
export type InventoryConfirmation = {
  messageId: string;
  requestMessageId: string;
  consumerPhone: string;
  producerPhone: string;
  category: CommissionCategory;
  price: number;
  commission: number;
  status: "pending" | "settling" | "settled" | "rejecting" | "rejected";
  deleteCompleted: boolean;
  notificationCompleted: boolean;
  rejectionMessage: string;
  createdAt: string;
};
export type LedgerEntry = {
  id: string;
  type: string;
  phone: string;
  amount: number;
  note: string;
  linkedPhone: string;
  createdAt: string;
  category?: CommissionCategory;
  quantity?: number;
  price?: number;
};
export type ShahmState = {
  settings: {
    groupId: string;
    groupLink: string;
    whatsappNumber: string;
    passengerCommission: number;
    orderCommission: number;
    groupFloorFee: number;
    groupWalletBalance: number;
    lastGroupFloorChargeWeek: string;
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
  sessions: Record<string, { phone: string; role: "captain" | "accountant"; createdAt: string }>;
};

let cachedState: ShahmState | null = null;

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
    orders: 0,
    totalCommission: 0,
  };
}

export function defaultState(): ShahmState {
  return {
    settings: {
      groupId: "",
      groupLink: "",
      whatsappNumber: "",
      passengerCommission: 0.75,
      orderCommission: 1,
      groupFloorFee: 0.5,
      groupWalletBalance: 0,
      lastGroupFloorChargeWeek: "",
    },
    accountants: [],
    captains: [],
    signupRequests: [],
    ledger: [],
    inventoryRequests: [],
    inventoryConfirmations: [],
    sessions: {},
  };
}

function normalizeStats(stats: unknown): Stats {
  if (!stats || typeof stats !== "object") return emptyStats();
  const value = stats as Record<string, unknown>;
  return {
    passengers: Number(value.passengers) || 0,
    orders: Number(value.orders) || 0,
    totalCommission: money(value.totalCommission),
  };
}

function normalizeState(value: unknown): ShahmState {
  const source = value && typeof value === "object"
    ? value as Partial<ShahmState> & { pairs?: unknown }
    : {};
  const { pairs: _legacyPairs, ...stored } = source;
  const defaults = defaultState();
  return {
    ...defaults,
    ...stored,
    settings: {
      ...defaults.settings,
      ...(stored.settings || {}),
      passengerCommission: money(stored.settings?.passengerCommission ?? defaults.settings.passengerCommission),
      orderCommission: money(stored.settings?.orderCommission ?? defaults.settings.orderCommission),
      groupFloorFee: money(stored.settings?.groupFloorFee ?? defaults.settings.groupFloorFee),
      groupWalletBalance: money(stored.settings?.groupWalletBalance ?? defaults.settings.groupWalletBalance),
      lastGroupFloorChargeWeek: stored.settings?.lastGroupFloorChargeWeek || "",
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
    sessions: stored.sessions && typeof stored.sessions === "object" ? stored.sessions : {},
  };
}

export async function getState(): Promise<ShahmState> {
  if (cachedState) return cachedState;
  const rows = await db
    .select({ data: shahmStateTable.data })
    .from(shahmStateTable)
    .where(eq(shahmStateTable.id, 1))
    .limit(1);
  if (rows[0]?.data) {
    cachedState = normalizeState(rows[0].data);
    return cachedState;
  }
  cachedState = defaultState();
  await db.insert(shahmStateTable).values({ id: 1, data: cachedState });
  return cachedState;
}

export async function saveState(state: ShahmState): Promise<void> {
  await db
    .insert(shahmStateTable)
    .values({ id: 1, data: state })
    .onConflictDoUpdate({
      target: shahmStateTable.id,
      set: { data: state },
    });
  cachedState = state;
}

export async function updateStateAtomically<T>(
  update: (state: ShahmState) => T,
): Promise<T> {
  await getState();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock($1)", [71620931]);
    const result = await client.query<{ data: unknown }>(
      "SELECT data FROM shahm_state WHERE id = 1 FOR UPDATE",
    );
    if (!result.rows[0]) throw new Error("Shahm state row is missing");
    const state = normalizeState(result.rows[0].data);
    const value = update(state);
    await client.query("UPDATE shahm_state SET data = $1 WHERE id = 1", [
      JSON.stringify(state),
    ]);
    await client.query("COMMIT");
    cachedState = state;
    return value;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

export function findCaptain(state: ShahmState, phone: unknown): Account | undefined {
  const normalized = normalizePhone(phone);
  return state.captains.find((captain) => captain.phone === normalized);
}

export function findAccountant(state: ShahmState, phone: unknown): Account | undefined {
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
  state: ShahmState,
  entry: Omit<LedgerEntry, "id" | "createdAt">,
): void {
  state.ledger.unshift({
    ...entry,
    id: createId(),
    amount: money(entry.amount),
    createdAt: new Date().toISOString(),
  });
}

export function commissionFor(
  state: ShahmState,
  category: CommissionCategory,
  price: number,
): number {
  const rate =
    category === "passengers"
      ? state.settings.passengerCommission
      : state.settings.orderCommission;
  return money((price / 5) * rate);
}

export function recordCommission(
  state: ShahmState,
  consumer: Account,
  producer: Account,
  category: CommissionCategory,
  price: number,
): number {
  if (consumer.phone === producer.phone) {
    throw new Error("المستهلك والمنتج يجب أن يكونا رقمين مختلفين");
  }
  const amount = commissionFor(state, category, price);
  if (consumer.balance < amount) {
    throw new Error("رصيد المستهلك لا يغطي قيمة العمولة");
  }
  const quantity = money(price / 5);
  consumer.balance = money(consumer.balance - amount);
  producer.balance = money(producer.balance + amount);
  consumer.stats = normalizeStats(consumer.stats);
  producer.stats = normalizeStats(producer.stats);
  consumer.stats[category] = money(consumer.stats[category] + quantity);
  producer.stats[category] = money(producer.stats[category] + quantity);
  consumer.stats.totalCommission = money(consumer.stats.totalCommission + amount);
  producer.stats.totalCommission = money(producer.stats.totalCommission + amount);

  const label = category === "passengers" ? "راكب / برايفت" : "أوردر";
  const note = `${label} بسعر ${money(price)} د.أ — عمولة ${amount} د.أ`;
  addLedger(state, {
    type: "consumption",
    phone: consumer.phone,
    amount: -amount,
    note,
    linkedPhone: producer.phone,
    category,
    quantity,
    price: money(price),
  });
  addLedger(state, {
    type: "production",
    phone: producer.phone,
    amount,
    note: `عمولة من ${consumer.phone} — ${note}`,
    linkedPhone: consumer.phone,
    category,
    quantity,
    price: money(price),
  });
  if (consumer.balance <= 0) consumer.removedFromGroup = true;
  return amount;
}

export async function chargeGroupFloorFee(weekKey: string): Promise<boolean> {
  return updateStateAtomically((state) => {
    if (
      state.settings.lastGroupFloorChargeWeek &&
      state.settings.lastGroupFloorChargeWeek >= weekKey
    ) {
      return false;
    }
    const fee = money(Math.max(0, state.settings.groupFloorFee));
    state.settings.groupWalletBalance = money(state.settings.groupWalletBalance - fee);
    state.settings.lastGroupFloorChargeWeek = weekKey;
    addLedger(state, {
      type: "groupFloor",
      phone: "group",
      amount: -fee,
      note: "خصم أرضية الجروب الأسبوعية",
      linkedPhone: "",
    });
    return true;
  });
}

export function publicCaptain(account: Account): Omit<Account, "password"> {
  const { password: _password, ...publicAccount } = account;
  return publicAccount;
}

export function captainProfile(state: ShahmState, captain: Account) {
  const entries = state.ledger.filter((entry) => entry.phone === captain.phone);
  return {
    name: captain.name,
    phone: captain.phone,
    email: captain.email,
    pin: captain.pin,
    balance: captain.balance,
    removedFromGroup: captain.removedFromGroup,
    stats: captain.stats || emptyStats(),
    ledger: entries,
  };
}

export function accountantProfile(state: ShahmState, accountant: Account) {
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
    captains,
    totals: {
      passengers: commissionQuantity(state, "passengers"),
      orders: commissionQuantity(state, "orders"),
    },
  };
}

export function commissionQuantity(
  state: ShahmState,
  category: CommissionCategory,
): number {
  return money(
    state.ledger
      .filter((entry) => entry.type === "consumption" && entry.category === category)
      .reduce((total, entry) => total + (entry.quantity || 0), 0),
  );
}