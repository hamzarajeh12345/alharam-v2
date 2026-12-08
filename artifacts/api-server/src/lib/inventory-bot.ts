import { logger } from "./logger";
import { canReverseCommission, commissionFor, createId, getState, money, normalizePhone, recordCommission, reverseCommission, updateStateAtomically, type CommissionCategory, type InventoryItem, type InventorySettlement } from "./haram-state";
import { CAPTAIN_RESERVED_BALANCE, hasBalanceForCommission, isActiveCaptain, isExcludedPhone, rememberId, type ChargeOptions } from "./inventory-rules";
import {
  deleteGreenApiMessage,
  getGreenApiMessage,
  isGreenApiQuotaExceeded,
  isGreenApiGroupAdmin,
  resolveGreenApiGroupPhone,
  sendGreenApiMessage,
} from "./green-api";

type JsonObject = Record<string, unknown>;
export type CachedRequest = { category: CommissionCategory; categories: CommissionCategory[]; items: InventoryItem[]; commissionOverride?: number; price: number; producerPhone: string; createdAt: number };
type DeletionFailure = "quota-exceeded" | "provider-error";
type DeletionResult = { deleted: true } | { deleted: false; failure: DeletionFailure };

const inFlightWebhooks = new Map<string, Promise<void>>();
const requestCache = new Map<string, CachedRequest>();
let adminStatusCache: { chatId: string; checkedAt: number; isAdmin: boolean | null } | null = null;
const REQUEST_CACHE_TTL_MS = 48 * 60 * 60 * 1000;
const REQUEST_CACHE_LIMIT = 2_000;

function object(value: unknown): JsonObject | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as JsonObject
    : undefined;
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function extractText(data: JsonObject): string {
  const text = object(data.textMessageData);
  const extended = object(data.extendedTextMessageData) || object(data.extendedTextMessage);
  return stringValue(text?.textMessage) || stringValue(data.textMessage) || stringValue(extended?.text);
}

function getMessageText(messageData: JsonObject): string {
  return extractText(messageData);
}

function getQuotedMessage(messageData: JsonObject): JsonObject | undefined {
  const direct = object(messageData.quotedMessage);
  const extended = object(messageData.extendedTextMessageData);
  return direct || object(extended?.quotedMessage);
}

function getQuotedMessageId(messageData: JsonObject): string {
  const quoted = getQuotedMessage(messageData);
  const extended = object(messageData.extendedTextMessageData);
  const context = object(extended?.contextInfo);
  return stringValue(quoted?.stanzaId) ||
    stringValue(quoted?.idMessage) ||
    stringValue(extended?.stanzaId) ||
    stringValue(context?.stanzaId);
}

function getQuotedSenderPhone(messageData: JsonObject): string {
  const quoted = getQuotedMessage(messageData);
  const extended = object(messageData.extendedTextMessageData);
  const context = object(extended?.contextInfo);
  return normalizePhone(quoted?.participant || extended?.participant || context?.participant);
}

function getQuotedMessageText(messageData: JsonObject): string {
  const quoted = getQuotedMessage(messageData);
  if (!quoted) return "";
  const direct = extractText(quoted);
  if (direct) return direct;
  const nested = object(quoted.messageData);
  return nested ? extractText(nested) : "";
}

async function getSenderPhone(chatId: string, senderData: JsonObject): Promise<string> {
  const senderId = stringValue(senderData.sender);
  if (senderId.toLowerCase().endsWith("@lid")) {
    const phoneNumber = await resolveGreenApiGroupPhone(chatId, senderId);
    return normalizePhone(phoneNumber);
  }
  return normalizePhone(senderId);
}

function normalizeMessageText(value: string): string {
  return value.normalize("NFKC")
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x6f0))
    .replace(/٫/g, ".").replace(/٬/g, "")
    .replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/\u0640/g, "").trim().toLowerCase();
}
const NUMBER_PATTERN = /\d+(?:[.,]\d{1,2})?/u;
const PHONE_NUMBER_PATTERN = /(?<!\d)(?:(?:00)?962[\s.-]?)?0?7(?:[\s.-]?\d){8}(?!\d)/gu;

function parsePrice(text: string): number | null {
  const normalized = normalizeMessageText(text)
    .replace(PHONE_NUMBER_PATTERN, " ")
    .replace(/\d{6,}/gu, " ");
  const value = normalized.match(/(?:السعر|سعر)\s*[:=]?\s*(\d+(?:[.,]\d{1,2})?)/u)?.[1]
    ?? normalized.match(/(\d+(?:[.,]\d{1,2})?)\s*(?:د\.?أ|دينار(?:ات)?)/u)?.[1]
    ?? normalized.match(NUMBER_PATTERN)?.[0];
  if (!value) return null;
  const amount = Number(value.replace(",", "."));
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}

function inventoryMarkers(text: string): Array<{ category: CommissionCategory; index: number; end: number }> {
  const normalized = normalizeMessageText(text);
  const marker = /كراسي\s+خلفية|كرسي\s+خلفي|كرسي\s+ورا|راكبين|راكب|ركاب|برايفت|private|خاص|حمل|بنت|شب|استقبال|ارسال|اوردر|order/gu;
  return Array.from(normalized.matchAll(marker), (match) => {
    const word = match[0];
    const category: CommissionCategory = ["كراسي خلفية", "كرسي خلفي", "كرسي ورا"].includes(word)
      ? "rearSeats"
      : ["اوردر", "order"].includes(word) ? "orders" : "passengers";
    return { category, index: match.index ?? 0, end: (match.index ?? 0) + word.length };
  });
}

export function parseInventoryRequest(text: string, producerPhone: string): CachedRequest | null {
  const normalized = normalizeMessageText(text);
  const markers = inventoryMarkers(text);
  const globalPrice = parsePrice(text);
  if (globalPrice === null) return null;
  const hasRearSeat = markers.some((marker) => marker.category === "rearSeats");
  const distinctCategories = [...new Set(markers.map((marker) => marker.category))];
  const categories = hasRearSeat
    ? ["rearSeats" as const]
    : distinctCategories.length
      ? distinctCategories
      : looksLikeInventoryRequest(text) ? ["passengers" as const] : [];
  if (!categories.length) return null;

  const typedMarkers = markers.filter((marker) => categories.includes(marker.category));
  const itemizedPrices = typedMarkers.map((marker, index) => {
    const end = typedMarkers[index + 1]?.index ?? normalized.length;
    const segment = normalized.slice(marker.end, end);
    return parsePrice(segment);
  });
  const hasPricePerMarker = typedMarkers.length > 0 &&
    itemizedPrices.every((amount): amount is number => amount !== null && Number.isFinite(amount) && amount > 0);
  let items: InventoryItem[];
  let commissionOverride: number | undefined;
  if (hasPricePerMarker) {
    items = typedMarkers.map((marker, index) => ({ category: marker.category, price: itemizedPrices[index] as number }));
  } else {
    items = categories.map((category) => ({ category, price: globalPrice / categories.length }));
    if (categories.length > 1 && globalPrice >= 60 && globalPrice <= 75) commissionOverride = 5;
  }
  const price = items.reduce((total, item) => total + item.price, 0);
  return {
    category: categories[0],
    categories,
    items,
    ...(commissionOverride === undefined ? {} : { commissionOverride }),
    price,
    producerPhone,
    createdAt: Date.now(),
  };
}

function requestCategories(request: { category: CommissionCategory; categories?: CommissionCategory[] }): CommissionCategory[] {
  return request.categories?.length ? request.categories : [request.category];
}

export function requestItems(request: { category: CommissionCategory; categories?: CommissionCategory[]; items?: InventoryItem[]; price: number }): InventoryItem[] {
  if (request.items?.length) return request.items;
  const categories = requestCategories(request);
  return categories.map((category) => ({ category, price: request.price / categories.length }));
}

function commissionForInventoryItem(
  state: Awaited<ReturnType<typeof getState>>,
  item: InventoryItem,
): number {
  return item.price >= 60 && item.price <= 75 ? 5 : commissionFor(state, item.category, item.price);
}

export function commissionForRequest(
  state: Awaited<ReturnType<typeof getState>>,
  request: { category: CommissionCategory; categories?: CommissionCategory[]; items?: InventoryItem[]; commissionOverride?: number; price: number },
): number {
  if (request.commissionOverride !== undefined) return request.commissionOverride;
  return requestItems(request).reduce((total, item) => total + commissionForInventoryItem(state, item), 0);
}

export function commissionAllocations(
  state: Awaited<ReturnType<typeof getState>>,
  request: { category: CommissionCategory; categories?: CommissionCategory[]; items?: InventoryItem[]; commissionOverride?: number; price: number },
): number[] {
  const items = requestItems(request);
  const override = request.commissionOverride;
  if (override !== undefined) {
    const share = Math.floor((override / items.length) * 100) / 100;
    return items.map((_, index) => index === items.length - 1
      ? Number((override - share * (items.length - 1)).toFixed(2))
      : share);
  }
  return items.map((item) => commissionForInventoryItem(state, item));
}

function settlementsForConfirmation(
  state: Awaited<ReturnType<typeof getState>>,
  confirmation: {
    messageId: string;
    settlementId?: string;
    settlementIds?: Partial<Record<CommissionCategory, string>>;
    settlements?: InventorySettlement[];
    category: CommissionCategory;
    categories?: CommissionCategory[];
    items?: InventoryItem[];
    commission: number;
    price: number;
  },
): InventorySettlement[] {
  if (confirmation.settlements?.length) return confirmation.settlements;
  const items = requestItems(confirmation);
  return items.map((item, index) => {
    const referenceId = confirmation.settlementIds?.[item.category] ||
      (items.length === 1
       ? confirmation.settlementId || confirmation.messageId
       : `${confirmation.settlementId || confirmation.messageId}:${item.category}`);
    const producerEntry = state.ledger.find((entry) =>
      entry.commissionReferenceId === referenceId &&
      entry.type === "production" &&
      entry.category === item.category,
    );
    return {
      ...item,
      price: producerEntry?.price ?? item.price,
      referenceId,
      commission: producerEntry?.amount ?? confirmation.commission / items.length,
    };
  });
}

function looksLikeInventoryRequest(text: string): boolean {
  const normalized = normalizeMessageText(text);
  const hasInventoryTerm = [
    "راكب", "راكبين", "ركاب", "برايفت", "private", "خاص",
    "حمل", "بنت", "شب", "استقبال", "ارسال", "كرسي خلفي", "كراسي خلفية",
    "كرسي ورا", "اوردر", "order",
  ].some((word) => normalized.includes(word));
  const startsWithRequestMarker = /^(?:طلب|مطلوب|اوردر|order|برايفت|private|خاص|راكب|راكبين|ركاب|كرسي خلفي|كراسي خلفية|كرسي ورا)(?:\s|$|[:=.-])/u.test(normalized);
  const hasLabeledPrice = /(?:السعر|سعر)\s*[:=]?\s*\d+(?:[.,]\d{1,2})?/u.test(normalized);
  const hasRoute = /من\s+\S+.*الى\s+\S+/u.test(normalized);
  return hasLabeledPrice || startsWithRequestMarker || (hasRoute && (hasInventoryTerm || parsePrice(text) !== null));
}

async function getQuotedInventoryRequest(
  state: Awaited<ReturnType<typeof getState>>,
  chatId: string,
  messageId: string,
  messageData: JsonObject,
): Promise<CachedRequest | null> {
  const quotedId = getQuotedMessageId(messageData);
  if (!quotedId) return null;
  const key = cacheKey(chatId, quotedId);
  const savedRequest = state.inventoryRequests.find(
    (entry) => entry.messageId === quotedId && entry.chatId === chatId,
  );
  const request = requestCache.get(key) ||
    (savedRequest
      ? {
          category: savedRequest.category,
          categories: requestCategories(savedRequest),
          items: requestItems(savedRequest),
          commissionOverride: savedRequest.commissionOverride,
          price: savedRequest.price,
          producerPhone: savedRequest.producerPhone,
          createdAt: Date.now(),
        }
      : null) ||
    parseInventoryRequest(getQuotedMessageText(messageData), getQuotedSenderPhone(messageData));
  if (request) return request;
  try {
    const replyFromHistory = await getGreenApiMessage(chatId, messageId);
    const quotedFromHistory = object(replyFromHistory.quotedMessage);
    const quotedTextFromHistory = quotedFromHistory
      ? getMessageText(quotedFromHistory)
      : "";
    const historyRequest = parseInventoryRequest(
      quotedTextFromHistory,
      normalizePhone(quotedFromHistory?.participant || getQuotedSenderPhone(messageData)),
    );
    if (historyRequest) rememberRequest(key, historyRequest);
    return historyRequest;
  } catch (err) {
    logger.warn({ err }, "Could not retrieve quoted request from GREEN-API");
    return null;
  }
}

function cacheKey(chatId: string, messageId: string): string {
  return `${chatId}:${messageId}`;
}

function findCaptainByNormalizedPhone(state: Awaited<ReturnType<typeof getState>>, phone: string) {
  const normalized = normalizePhone(phone);
  if (!normalized) return undefined;
  return state.captains.find((captain) => normalizePhone(captain.phone) === normalized);
}

function rememberRequest(key: string, request: CachedRequest): void {
  const now = Date.now();
  for (const [cachedKey, cachedRequest] of requestCache) {
    if (now - cachedRequest.createdAt > REQUEST_CACHE_TTL_MS) requestCache.delete(cachedKey);
  }
  if (requestCache.size >= REQUEST_CACHE_LIMIT) {
    const oldestKey = requestCache.keys().next().value;
    if (oldestKey) requestCache.delete(oldestKey);
  }
  requestCache.set(key, request);
}

async function announceDeletionReason(
  chatId: string,
  senderPhone: string,
  reason: string,
  result: DeletionResult,
): Promise<void> {
  try {
    const action = result.deleted ? "تم حذف" : "لم يتم حذف";
    const deletionFailure = !result.deleted
      ? result.failure === "quota-exceeded"
        ? " — حصة GREEN-API مستنفدة (HTTP 466)، يلزم ترقية الخطة"
        : " — تعذر تنفيذ الحذف عبر GREEN-API"
      : "";
    await sendGreenApiMessage(chatId, `⚠️ ${action} رسالة ${senderPhone} — السبب: ${reason}${deletionFailure}`);
  } catch (err) {
    logger.warn({ err }, "Could not announce deletion reason in the group");
  }
}

async function announceUncountedCommission(
  chatId: string,
  consumerPhone: string,
  reason: "inactive" | "insufficient-balance" | "missing-account",
  balance: number | null,
  commission: number,
  quotedMessageId?: string,
): Promise<void> {
  try {
    const explanation = reason === "missing-account" || balance === null
      ? "تعذر العثور على أحد الحسابات المرتبطة بالطلب"
      : reason === "inactive"
        ? "حساب الكابتن غير مفعّل"
        : `رصيده ${money(balance)} د.أ والمطلوب ${money(commission + CAPTAIN_RESERVED_BALANCE)} د.أ (العمولة ${money(commission)} + احتياطي ${CAPTAIN_RESERVED_BALANCE} د.أ)`;
    await sendGreenApiMessage(
      chatId,
      `⚠️ لم تُحتسب العملية على ${consumerPhone}: ${explanation}. تم رفض الرد ولن يُحتسب لاحقًا.`,
      quotedMessageId,
    );
  } catch (err) {
    logger.warn({ err, consumerPhone }, "Could not announce an uncounted inventory commission");
  }
}

async function announceCommissionReversed(
  chatId: string,
  messageId: string,
  reason = "بناءً على علامة ❌ من صاحب الطلب",
): Promise<void> {
  try {
    await sendGreenApiMessage(chatId, `↩️ تم عكس عملية الجرد وإرجاع العمولة ${reason}.`, messageId);
  } catch (err) {
    logger.warn({ err, messageId }, "Could not announce the inventory commission reversal");
  }
}

async function deleteWithRetry(chatId: string, messageId: string, attempts = 5): Promise<DeletionResult> {
  // Do not wait for the diagnostic admin lookup before deleting a violating
  // message. GREEN-API's delete request should be sent as soon as the webhook
  // reaches this point.
  void ensureAdminWarning(chatId).catch((err) => {
    logger.warn({ err }, "Could not run GREEN-API group admin diagnostic");
  });
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      await deleteGreenApiMessage(chatId, messageId);
      return { deleted: true };
    } catch (err) {
      if (isGreenApiQuotaExceeded(err)) {
        logger.error({ err }, "GREEN-API quota exceeded; stopping deletion retries");
        return { deleted: false, failure: "quota-exceeded" };
      }
      logger.warn({ err, attempt }, "Group message deletion failed, retrying");
      if (attempt < attempts) await new Promise((resolve) => setTimeout(resolve, 1_000 * attempt));
    }
  }
  logger.error("Group message deletion failed after all retries");
  return { deleted: false, failure: "provider-error" };
}

async function ensureAdminWarning(chatId: string): Promise<void> {
  const now = Date.now();
  if (adminStatusCache && adminStatusCache.chatId === chatId && now - adminStatusCache.checkedAt < 10 * 60_000) {
    return;
  }
  const isAdmin = await isGreenApiGroupAdmin(chatId);
  adminStatusCache = { chatId, checkedAt: now, isAdmin };
  if (isAdmin === false) {
    logger.error(
      "GREEN-API instance is NOT an admin of the configured group. " +
      "Deletions will NOT remove messages for other members. " +
      "Open WhatsApp and make the instance account a group admin to enable deletion.",
    );
  } else if (isAdmin === null) {
    logger.warn("Could not verify whether the GREEN-API instance is a group admin");
  }
}

export type WebhookOptions = {
  /**
   * Replaying WhatsApp history for the admin recovery tool: never delete or
   * announce anything, and charge with allowNegativeBalance.
   */
  recovery?: boolean;
};

type HaramStateValue = Awaited<ReturnType<typeof getState>>;
type InventoryConfirmationValue = HaramStateValue["inventoryConfirmations"][number];

export type SettleResult =
  | { kind: "settled"; commission: number }
  | { kind: "rejected"; reason: "inactive" | "insufficient-balance" | "missing-account"; consumerPhone: string; balance: number | null; commission: number }
  | { kind: "reversal-unavailable" };

/**
 * Charges one reply (rule 3): the consumer pays the commission to the request
 * owner once per request. Any earlier charge on the same request moves to this
 * reply. Without allowNegativeBalance the consumer must be ACTIVE and keep the
 * 1 JD reserve; otherwise the reply becomes REJECTED and later 👍 are ignored.
 */
export function settleConfirmation(
  current: HaramStateValue,
  confirmation: InventoryConfirmationValue,
  approvedBy: string,
  options: ChargeOptions = {},
): SettleResult {
  const inventoryRequest = current.inventoryRequests.find(
    (entry) => entry.messageId === confirmation.requestMessageId,
  );
  const consumer = findCaptainByNormalizedPhone(current, confirmation.consumerPhone);
  const producer = findCaptainByNormalizedPhone(current, confirmation.producerPhone);
  const items = requestItems(confirmation);
  const allocations = commissionAllocations(current, confirmation);
  const categories = [...new Set(items.map((item) => item.category))];
  const commission = commissionForRequest(current, confirmation);
  confirmation.commission = commission;
  confirmation.approvalReactionBy = approvedBy;

  const reject = (reason: "inactive" | "insufficient-balance" | "missing-account", balance: number | null): SettleResult => {
    confirmation.status = "rejected";
    confirmation.rejectionReason = reason;
    return { kind: "rejected", reason, consumerPhone: confirmation.consumerPhone, balance, commission };
  };
  if (!consumer || !producer) return reject("missing-account", null);

  const previousSettlements = current.inventoryConfirmations.filter((entry) =>
    entry.requestMessageId === confirmation.requestMessageId &&
    entry.messageId !== confirmation.messageId &&
    entry.status === "settled",
  );
  const previousSettlementAccounts = previousSettlements.map((previous) => ({
    confirmation: previous,
    consumer: findCaptainByNormalizedPhone(current, previous.consumerPhone),
    producer: findCaptainByNormalizedPhone(current, previous.producerPhone),
  }));

  if (!options.allowNegativeBalance) {
    if (!isActiveCaptain(consumer)) return reject("inactive", consumer.balance);
    // A charge that moves from this consumer's own earlier reply is refunded first.
    const refund = previousSettlementAccounts
      .filter(({ consumer: previousConsumer }) => previousConsumer?.phone === consumer.phone)
      .reduce((total, { confirmation: previous }) => total + previous.commission, 0);
    if (!hasBalanceForCommission(consumer.balance + refund, commission)) {
      return reject("insufficient-balance", consumer.balance);
    }
  }

  if (
    previousSettlementAccounts.some(({ confirmation: previous, consumer: previousConsumer, producer: previousProducer }) =>
      !previousConsumer ||
      !previousProducer ||
      settlementsForConfirmation(current, previous).some((settlement) => !canReverseCommission(
        current,
        settlement.referenceId,
        previousConsumer,
        previousProducer,
        settlement.category,
        settlement.price,
      ))
    )
  ) {
    return { kind: "reversal-unavailable" };
  }
  for (const { confirmation: previous, consumer: previousConsumer, producer: previousProducer } of previousSettlementAccounts) {
    if (!previousConsumer || !previousProducer) return { kind: "reversal-unavailable" };
    for (const settlement of settlementsForConfirmation(current, previous)) {
      if (!reverseCommission(
        current,
        settlement.referenceId,
        previousConsumer,
        previousProducer,
        settlement.category,
        settlement.price,
      )) return { kind: "reversal-unavailable" };
    }
    previous.status = "reversed";
  }
  if (previousSettlements.length && inventoryRequest) {
    inventoryRequest.settlementStatus = "reversed";
  }

  const settlementIds: Partial<Record<CommissionCategory, string>> = {};
  const settlements: InventorySettlement[] = [];
  for (const [index, item] of items.entries()) {
    const settlementId = createId();
    recordCommission(current, consumer, producer, item.category, item.price, "automatic", settlementId, allocations[index], options);
    settlementIds[item.category] = settlementId;
    settlements.push({ ...item, referenceId: settlementId, commission: allocations[index] });
  }
  confirmation.items = items;
  confirmation.categories = categories;
  confirmation.settlements = settlements;
  confirmation.settlementIds = settlementIds;
  confirmation.settlementId = settlements[0]?.referenceId;
  confirmation.status = "settled";
  confirmation.rejectionReason = undefined;
  if (inventoryRequest) {
    inventoryRequest.settlementId = confirmation.settlementId;
    inventoryRequest.settlementStatus = "settled";
  }
  return { kind: "settled", commission };
}

export type RepairSummary = {
  allowNegativeBalance: boolean;
  checked: number;
  repaired: number;
  skipped: number;
  repairedCommission: number;
  details: Array<{
    messageId: string;
    consumerPhone: string;
    producerPhone: string;
    commission: number;
    result: "repaired" | "already-charged" | "missing-account" | "inactive" | "insufficient-balance" | "reversal-unavailable";
  }>;
};

/**
 * Rule 6: repairCommissions charges replies the owner approved with 👍 that
 * were never charged (REJECTED at approval). With allowNegativeBalance the
 * balance may go below zero; this is only used by the admin tools.
 */
export function repairCommissions(
  current: HaramStateValue,
  options: ChargeOptions & { dryRun?: boolean } = {},
): RepairSummary {
  const summary: RepairSummary = {
    allowNegativeBalance: Boolean(options.allowNegativeBalance),
    checked: 0,
    repaired: 0,
    skipped: 0,
    repairedCommission: 0,
    details: [],
  };
  const candidates = current.inventoryConfirmations.filter((entry) =>
    entry.status === "rejected" && Boolean(entry.approvalReactionBy),
  );
  for (const confirmation of candidates) {
    summary.checked++;
    const alreadyCharged = current.inventoryConfirmations.some((entry) =>
      entry.requestMessageId === confirmation.requestMessageId && entry.status === "settled",
    );
    const base = {
      messageId: confirmation.messageId,
      consumerPhone: confirmation.consumerPhone,
      producerPhone: confirmation.producerPhone,
      commission: commissionForRequest(current, confirmation),
    };
    if (alreadyCharged) {
      summary.skipped++;
      summary.details.push({ ...base, result: "already-charged" });
      continue;
    }
    if (options.dryRun) {
      const consumer = findCaptainByNormalizedPhone(current, confirmation.consumerPhone);
      const producer = findCaptainByNormalizedPhone(current, confirmation.producerPhone);
      const result = !consumer || !producer
        ? "missing-account" as const
        : !options.allowNegativeBalance && !isActiveCaptain(consumer)
          ? "inactive" as const
          : !options.allowNegativeBalance && !hasBalanceForCommission(consumer.balance, base.commission)
            ? "insufficient-balance" as const
            : "repaired" as const;
      if (result === "repaired") {
        summary.repaired++;
        summary.repairedCommission = money(summary.repairedCommission + base.commission);
      } else {
        summary.skipped++;
      }
      summary.details.push({ ...base, result });
      continue;
    }
    const result = settleConfirmation(current, confirmation, confirmation.approvalReactionBy || "", options);
    if (result.kind === "settled") {
      summary.repaired++;
      summary.repairedCommission = money(summary.repairedCommission + result.commission);
      summary.details.push({ ...base, commission: result.commission, result: "repaired" });
    } else {
      summary.skipped++;
      summary.details.push({ ...base, result: result.kind === "rejected" ? result.reason : "reversal-unavailable" });
    }
  }
  return summary;
}

export async function processGreenApiWebhook(payload: unknown, options: WebhookOptions = {}): Promise<void> {
  const body = object(payload);
  const senderData = object(body?.senderData);
  const chatId = stringValue(senderData?.chatId);
  const messageId = stringValue(body?.idMessage);
  const key = body?.typeWebhook === "incomingMessageReceived" && chatId && messageId
    ? `${chatId}:${messageId}`
    : "";
  if (!key) return handleGreenApiWebhook(payload, options);

  const existing = inFlightWebhooks.get(key);
  if (existing) return existing;

  // Process distinct messages concurrently so one slow history lookup or delete
  // does not hold up the next message's moderation decision.
  const operation = handleGreenApiWebhook(payload, options);
  inFlightWebhooks.set(key, operation);
  try {
    await operation;
  } finally {
    if (inFlightWebhooks.get(key) === operation) inFlightWebhooks.delete(key);
  }
}

/** Turn a getChatHistory record into the webhook shape and replay it. */
export async function replayHistoryMessage(chatId: string, record: Record<string, unknown>): Promise<void> {
  await processGreenApiWebhook({
    typeWebhook: "incomingMessageReceived",
    idMessage: record.idMessage,
    timestamp: record.timestamp,
    senderData: { chatId, sender: record.senderId },
    messageData: record,
  }, { recovery: true });
}

async function deleteRejectedReply(
  chatId: string,
  messageId: string,
  senderPhone: string,
  reason: string,
): Promise<void> {
  if (isExcludedPhone(senderPhone)) return;
  logger.info({ reason }, "Deleting a reply that does not meet the inventory rules");
  // No message is sent to the captain when a reply is removed.
  const deletion = await deleteWithRetry(chatId, messageId, 3);
  if (deletion.deleted) {
    await updateStateAtomically((current) => rememberId(current.sweptMessageIds, messageId, 5_000));
  }
}

async function handleGreenApiWebhook(payload: unknown, options: WebhookOptions = {}): Promise<void> {
  const body = object(payload);
  if (body?.typeWebhook !== "incomingMessageReceived") {
    logger.info({ eventType: stringValue(body?.typeWebhook) || "unknown" }, "Ignoring GREEN-API webhook event");
    return;
  }
  const senderData = object(body.senderData);
  const chatId = stringValue(senderData?.chatId);
  const messageData = object(body.messageData);
  const messageId = stringValue(body.idMessage);
  if (!senderData || !chatId || !messageData || !messageId) {
    logger.warn({ hasSenderData: Boolean(senderData), hasChatId: Boolean(chatId), hasMessageData: Boolean(messageData), hasMessageId: Boolean(messageId) }, "Ignoring incomplete GREEN-API incoming message");
    return;
  }

  const state = await getState();
  if (!state.settings.groupId || chatId !== state.settings.groupId) {
    logger.info({
      groupChat: chatId.endsWith("@g.us"),
      configuredGroupMatch: Boolean(state.settings.groupId && chatId === state.settings.groupId),
      incomingChatId: chatId,
      configuredGroupId: state.settings.groupId,
    }, "Ignoring GREEN-API message outside configured group");
    return;
  }

  const senderId = stringValue(senderData.sender);
  const senderPhone = await getSenderPhone(chatId, senderData);
  if (!senderPhone) {
    logger.warn({ senderIsLid: senderId.toLowerCase().endsWith("@lid") }, "Could not resolve GREEN-API sender phone; skipping moderation to avoid deleting a valid captain's message");
    return;
  }
  const recovery = options.recovery === true;
  const chargeOptions: ChargeOptions = { allowNegativeBalance: recovery };
  const excluded = isExcludedPhone(senderPhone);
  logger.info({ messageType: stringValue(messageData.typeMessage) || "unknown", hasSender: true, senderIsLid: senderId.toLowerCase().endsWith("@lid"), groupChat: chatId.endsWith("@g.us"), recovery }, "Processing GREEN-API group message");
  const messageType = stringValue(messageData.typeMessage);
  const actor = findCaptainByNormalizedPhone(state, senderPhone);
  if (!actor) {
    if (recovery || excluded) return;
    logger.info("Deleting group message because sender is not a registered captain");
    const deletion = await deleteWithRetry(chatId, messageId, 3);
    await announceDeletionReason(chatId, senderPhone, "الحساب غير مسجل ككابتن في النظام", deletion);
    return;
  }

  if (messageType === "reactionMessage") {
    if (actor.removedFromGroup) {
      logger.info({ senderPhone }, "Ignoring a reaction from a captain suspended by administration");
      return;
    }
    const reaction = object(messageData.extendedTextMessageData) || object(messageData.reactionMessageData);
    const emoji = stringValue(reaction?.text)
      .replace(/[︎️]/g, "")
      .replace(/[\u{1F3FB}-\u{1F3FF}]/gu, "");
    const targetId = getQuotedMessageId(messageData) || stringValue(reaction?.stanzaId) || stringValue(reaction?.idMessage);
    const isApproval = emoji === "👍";
    const isReversal = ["❌", "❎", "✖", "✗"].includes(emoji);
    const isReactionRemoval = !isApproval && !isReversal;
    if (!targetId) return;
    const result = await updateStateAtomically((current) => {
      // Each reaction is applied once, even when a webhook or a history replay repeats it.
      if (current.processedMessageIds.includes(messageId)) return "duplicate" as const;
      rememberId(current.processedMessageIds, messageId);
      const confirmation = current.inventoryConfirmations.find((entry) =>
        entry.messageId === targetId &&
        (isApproval
          ? (entry.status === "pending" || entry.status === "reversed") &&
            normalizePhone(entry.producerPhone) === senderPhone
          : entry.status === "settled" &&
            (isReversal
              ? [entry.producerPhone, entry.consumerPhone].some((phone) => normalizePhone(phone) === senderPhone)
              : normalizePhone(entry.approvalReactionBy) === senderPhone)),
      );
      if (!confirmation) return "ignored" as const;
      if (isReversal || isReactionRemoval) {
        const inventoryRequest = current.inventoryRequests.find(
          (entry) => entry.messageId === confirmation.requestMessageId,
        );
        const consumer = findCaptainByNormalizedPhone(current, confirmation.consumerPhone);
        const producer = findCaptainByNormalizedPhone(current, confirmation.producerPhone);
        if (!consumer || !producer) return "reversal-unavailable" as const;
        const settlements = settlementsForConfirmation(current, confirmation);
        if (settlements.some((settlement) => !canReverseCommission(
          current,
          settlement.referenceId,
          consumer,
          producer,
          settlement.category,
          settlement.price,
        ))) return "reversal-unavailable" as const;
        for (const settlement of settlements) {
          if (!reverseCommission(
            current,
            settlement.referenceId,
            consumer,
            producer,
            settlement.category,
            settlement.price,
          )) return "reversal-unavailable" as const;
        }
        confirmation.status = "reversed";
        if (inventoryRequest) inventoryRequest.settlementStatus = "reversed";
        return "reversed" as const;
      }
      const settled = settleConfirmation(current, confirmation, senderPhone, chargeOptions);
      return settled.kind === "reversal-unavailable" ? "reversal-unavailable" as const : settled;
    });
    logger.info({ result: typeof result === "object" ? result.kind : result, targetId }, "Processed inventory confirmation reaction");
    if (recovery) return;
    if (result === "reversed" && isReversal) {
      await announceCommissionReversed(chatId, targetId);
    } else if (result === "reversal-unavailable") {
      logger.warn({ targetId, senderPhone }, "Could not reverse inventory commission because its ledger pair was unavailable");
      if (!isReactionRemoval) {
        await sendGreenApiMessage(chatId, "⚠️ تعذّر عكس العمولة تلقائيًا؛ يرجى مراجعة الإدارة.", targetId).catch((err) => {
          logger.warn({ err, targetId }, "Could not announce the failed inventory commission reversal");
        });
      }
    } else if (typeof result === "object" && result.kind === "rejected") {
      await announceUncountedCommission(chatId, result.consumerPhone, result.reason, result.balance, result.commission, targetId);
    }
    return;
  }
  if (!["textMessage", "extendedTextMessage", "quotedMessage"].includes(messageType)) return;

  const text = getMessageText(messageData);
  const quotedId = getQuotedMessageId(messageData);
  const quotedText = getQuotedMessageText(messageData);

  if (quotedId) {
    const request = await getQuotedInventoryRequest(state, chatId, messageId, messageData);
    logger.info({ hasQuotedId: Boolean(quotedId), hasQuotedText: Boolean(quotedText), requestFound: Boolean(request) }, "Checked GREEN-API quoted request");
    if (!request) {
      logger.info("Keeping quoted reply because it is not a reply to an inventory request");
      return;
    }
    if (normalizePhone(request.producerPhone) === senderPhone) {
      logger.info("Ignoring a reply by the request owner on their own request");
      return;
    }
    const isConfirmation = normalizeMessageText(text) === "تم";
    // Rule 2: only an ACTIVE captain holding commission + 1 JD may take a request.
    const commission = commissionForRequest(state, request);
    const rejection = !isActiveCaptain(actor)
      ? "inactive" as const
      : !recovery && !hasBalanceForCommission(actor.balance, commission)
        ? "insufficient-balance" as const
        : null;
    if (rejection && recovery) return;
    if (isConfirmation) {
      await updateStateAtomically((current) => {
        if (current.inventoryConfirmations.some((entry) => entry.messageId === messageId)) return;
        const durableRequest = current.inventoryRequests.find((entry) => entry.messageId === quotedId && entry.chatId === chatId);
        if (!durableRequest) return;
        current.inventoryConfirmations.unshift({
          messageId, requestMessageId: quotedId, consumerPhone: senderPhone,
          producerPhone: durableRequest.producerPhone, category: durableRequest.category,
          categories: requestCategories(durableRequest),
          items: requestItems(durableRequest), commissionOverride: durableRequest.commissionOverride,
          price: durableRequest.price, commission: commissionForRequest(current, durableRequest),
          status: rejection ? "rejected" : "pending",
          ...(rejection ? { rejectionReason: rejection } : {}),
          balanceAtReply: actor.balance,
          deleteCompleted: false, notificationCompleted: false,
          rejectionMessage: "", createdAt: new Date().toISOString(),
        });
      });
    }
    if (rejection) {
      await deleteRejectedReply(chatId, messageId, senderPhone, rejection);
    }
    return;
  }

  if (actor.removedFromGroup) {
    logger.info({ senderPhone }, "Ignoring inventory activity from a captain suspended by administration");
    return;
  }

  const request = parseInventoryRequest(text, senderPhone);
  if (!request) {
    if (!recovery && !excluded && looksLikeInventoryRequest(text)) {
      logger.info({ senderPhone }, "Deleting incomplete inventory request");
      const deletion = await deleteWithRetry(chatId, messageId, 3);
      await announceDeletionReason(
        chatId,
        senderPhone,
        "الطلب غير مكتمل — يجب تحديد نوع الطلب وسعر صحيح",
        deletion,
      );
    }
    return;
  }
  const commission = commissionForRequest(state, request);
  logger.info({ balance: actor.balance, commission }, "Recording inventory request");
  await updateStateAtomically((current) => {
    if (current.inventoryRequests.some((entry) => entry.messageId === messageId && entry.chatId === chatId)) return;
    current.inventoryRequests.unshift({
      messageId, chatId, producerPhone: senderPhone, category: request.category,
      categories: request.categories, items: request.items, commissionOverride: request.commissionOverride,
      price: request.price, commission, createdAt: new Date().toISOString(),
    });
    if (current.inventoryRequests.length > 5_000) current.inventoryRequests.length = 5_000;
  });
  rememberRequest(cacheKey(chatId, messageId), request);
}
