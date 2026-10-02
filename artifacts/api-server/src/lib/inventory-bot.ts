import { logger } from "./logger";
import { canReverseCommission, commissionFor, createId, getState, normalizePhone, recordCommission, reverseCommission, updateStateAtomically } from "./shahm-state";
import {
  deleteGreenApiMessage,
  getGreenApiMessage,
  isGreenApiGroupAdmin,
  resolveGreenApiGroupPhone,
  sendGreenApiMessage,
} from "./green-api";

type JsonObject = Record<string, unknown>;
type CachedRequest = { category: "passengers" | "orders"; price: number; producerPhone: string; createdAt: number };

const inFlightWebhooks = new Map<string, Promise<void>>();
const requestCache = new Map<string, CachedRequest>();
let adminStatusCache: { chatId: string; checkedAt: number; isAdmin: boolean | null } | null = null;
const MINIMUM_GROUP_BALANCE = 0.75;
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
    .replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/\u0640/g, "").trim().toLowerCase();
}
function parsePrice(text: string): number | null {
  const normalized = normalizeMessageText(text);
  const labeled = normalized.match(/(?:السعر|سعر)\s*[:=]?\s*(\d+(?:[.,]\d{1,2})?)/u);
  const typeIndex = Math.max(normalized.indexOf("راكب"), normalized.indexOf("ركاب"), normalized.indexOf("برايفت"), normalized.indexOf("private"), normalized.indexOf("خاص"), normalized.indexOf("اوردر"), normalized.indexOf("order"));
  const textAfterType = typeIndex >= 0 ? normalized.slice(typeIndex) : normalized;
  const value = labeled?.[1] ?? textAfterType.match(/\d+(?:[.,]\d{1,2})?/u)?.[0];
  if (!value) return null;
  const amount = Number(value.replace(",", "."));
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}

function parseCategory(text: string): CachedRequest["category"] | null {
  const normalized = normalizeMessageText(text);
  const passenger = ["راكب", "راكبين", "ركاب", "برايفت", "private", "خاص", "حمل", "بنت", "شب", "استقبال", "ارسال"].some((word) => normalized.includes(word));
  const order = normalized.includes("اوردر") || normalized.includes("order");
  if (passenger === order) return null;
  return passenger ? "passengers" : "orders";
}
function parseRequest(text: string, producerPhone: string): CachedRequest | null {
  const category = parseCategory(text);
  const price = parsePrice(text);
  if (!category || price === null) return null;
  return { category, price, producerPhone, createdAt: Date.now() };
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

async function announceDeletionReason(chatId: string, senderPhone: string, reason: string): Promise<void> {
  try {
    await sendGreenApiMessage(chatId, `⚠️ تم حذف رسالة ${senderPhone} — السبب: ${reason}`);
  } catch (err) {
    logger.warn({ err }, "Could not announce deletion reason in the group");
  }
}

async function announceUncountedCommission(
  chatId: string,
  consumerPhone: string,
  balance: number | null,
  commission: number,
  quotedMessageId?: string,
): Promise<void> {
  try {
    const explanation = balance === null
      ? "تعذر العثور على أحد الحسابات المرتبطة بالطلب"
      : `رصيده ${balance} د.أ والعمولة ${commission} د.أ`;
    await sendGreenApiMessage(
      chatId,
      `⚠️ لم تُحتسب العملية على ${consumerPhone}: ${explanation}. اشحن المحفظة ثم أعد الرد بكلمة «تم».`,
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
    await sendGreenApiMessage(chatId, `↩️ تم عكس العمولة ${reason}.`, messageId);
  } catch (err) {
    logger.warn({ err, messageId }, "Could not announce the inventory commission reversal");
  }
}

async function deleteWithRetry(chatId: string, messageId: string, attempts = 5): Promise<boolean> {
  // Do not wait for the diagnostic admin lookup before deleting a violating
  // message. GREEN-API's delete request should be sent as soon as the webhook
  // reaches this point.
  void ensureAdminWarning(chatId).catch((err) => {
    logger.warn({ err }, "Could not run GREEN-API group admin diagnostic");
  });
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      await deleteGreenApiMessage(chatId, messageId);
      return true;
    } catch (err) {
      logger.warn({ err, attempt }, "Group message deletion failed, retrying");
      if (attempt < attempts) await new Promise((resolve) => setTimeout(resolve, 1_000 * attempt));
    }
  }
  logger.error(
    "Group message deletion failed after all retries. " +
    "If the message stays visible to everyone, make sure the WhatsApp account of the " +
    "GREEN-API instance is an ADMIN in the group — WhatsApp silently ignores " +
    "delete-for-everyone requests from non-admin accounts.",
  );
  return false;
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

export async function processGreenApiWebhook(payload: unknown): Promise<void> {
  const body = object(payload);
  const senderData = object(body?.senderData);
  const chatId = stringValue(senderData?.chatId);
  const messageId = stringValue(body?.idMessage);
  const key = body?.typeWebhook === "incomingMessageReceived" && chatId && messageId
    ? `${chatId}:${messageId}`
    : "";
  if (!key) return handleGreenApiWebhook(payload);

  const existing = inFlightWebhooks.get(key);
  if (existing) return existing;

  // Process distinct messages concurrently so one slow history lookup or delete
  // does not hold up the next message's moderation decision.
  const operation = handleGreenApiWebhook(payload);
  inFlightWebhooks.set(key, operation);
  try {
    await operation;
  } finally {
    if (inFlightWebhooks.get(key) === operation) inFlightWebhooks.delete(key);
  }
}

async function handleGreenApiWebhook(payload: unknown): Promise<void> {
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
  logger.info({ messageType: stringValue(messageData.typeMessage) || "unknown", hasSender: true, senderIsLid: senderId.toLowerCase().endsWith("@lid"), groupChat: chatId.endsWith("@g.us") }, "Processing GREEN-API group message");
  const messageType = stringValue(messageData.typeMessage);
  const actor = findCaptainByNormalizedPhone(state, senderPhone);
  if (!actor || actor.removedFromGroup || (messageType !== "reactionMessage" && actor.balance < MINIMUM_GROUP_BALANCE)) {
    const reason = !senderPhone
      ? "missing-sender"
      : !actor
        ? "not-captain"
        : actor.removedFromGroup
          ? "removed-from-group"
          : "low-balance";
    logger.info({ reason }, "Deleting group message by sender policy");
    await deleteWithRetry(chatId, messageId, 3);
    const deletionReason =
      reason === "low-balance" ? "الرصيد لا يكفي — اشحن محفظتك أولًا"
      : reason === "removed-from-group" ? "محفظتك موقوفة — راجع المحاسب أو الإدارة"
      : "الحساب غير مسجل ككابتن في النظام";
    await announceDeletionReason(chatId, senderPhone, deletionReason);
    return;
  }

  if (messageType === "reactionMessage") {
    const reaction = object(messageData.extendedTextMessageData) || object(messageData.reactionMessageData);
    const emoji = stringValue(reaction?.text).replace(/[\uFE0E\uFE0F]/g, "");
    const targetId = getQuotedMessageId(messageData) || stringValue(reaction?.stanzaId) || stringValue(reaction?.idMessage);
    const isApproval = ["👍", "👍🏻"].includes(emoji);
    const isReversal = ["❌", "❎", "✖", "✗"].includes(emoji);
    if ((!isApproval && !isReversal) || !targetId) return;
    const result = await updateStateAtomically((current) => {
      const confirmation = current.inventoryConfirmations.find((entry) =>
        entry.messageId === targetId &&
        (isApproval ? entry.status === "pending" || entry.status === "reversed" : entry.status === "settled") &&
        normalizePhone(entry.producerPhone) === senderPhone,
      );
      if (!confirmation || normalizePhone(confirmation.producerPhone) !== senderPhone) return "ignored" as const;
      const consumer = findCaptainByNormalizedPhone(current, confirmation.consumerPhone);
      const producer = findCaptainByNormalizedPhone(current, confirmation.producerPhone);
      if (isReversal) {
        if (!consumer || !producer) return "reversal-unavailable" as const;
        const reversed = reverseCommission(
          current,
          confirmation.settlementId || confirmation.messageId,
          consumer,
          producer,
          confirmation.category,
          confirmation.price,
        );
        if (!reversed) return "reversal-unavailable" as const;
        confirmation.status = "reversed";
        return "reversed" as const;
      }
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
      if (
        previousSettlementAccounts.some(({ confirmation: previous, consumer: previousConsumer, producer: previousProducer }) =>
          !previousConsumer ||
          !previousProducer ||
          !canReverseCommission(
          current,
          previous.settlementId || previous.messageId,
          previousConsumer,
          previousProducer,
          previous.category,
          previous.price,
          )
        )
      ) {
        return "reversal-unavailable" as const;
      }
      for (const { confirmation: previous, consumer: previousConsumer, producer: previousProducer } of previousSettlementAccounts) {
        if (!previousConsumer || !previousProducer || !reverseCommission(
          current,
          previous.settlementId || previous.messageId,
          previousConsumer,
          previousProducer,
          previous.category,
          previous.price,
        )) {
          return "reversal-unavailable" as const;
        }
        previous.status = "reversed";
      }
      const commission = commissionFor(current, confirmation.category, confirmation.price);
      confirmation.commission = commission;
      if (!consumer || !producer) {
        confirmation.status = "rejected";
        return {
          rejected: true as const,
          previousMessageIds: previousSettlements.map((entry) => entry.messageId),
          consumerPhone: confirmation.consumerPhone,
          balance: consumer?.balance ?? null,
          commission,
        };
      }
      if (consumer.balance < commission) {
        confirmation.status = "rejected";
        return {
          rejected: true as const,
          previousMessageIds: previousSettlements.map((entry) => entry.messageId),
          consumerPhone: confirmation.consumerPhone,
          balance: consumer.balance,
          commission,
        };
      }
      const settlementId = createId();
      recordCommission(current, consumer, producer, confirmation.category, confirmation.price, "automatic", settlementId);
      confirmation.settlementId = settlementId;
      confirmation.status = "settled";
      return {
        settled: true as const,
        previousMessageIds: previousSettlements.map((entry) => entry.messageId),
      };
    });
    logger.info({ result, targetId }, "Processed inventory confirmation reaction");
    if (typeof result === "object" && "previousMessageIds" in result) {
      for (const previousMessageId of result.previousMessageIds) {
        await announceCommissionReversed(
          chatId,
          previousMessageId,
          "لأن اللايك انتقل لتأكيد آخر من صاحب الطلب",
        );
      }
    }
    if (result === "reversed") {
      await announceCommissionReversed(chatId, targetId);
    } else if (result === "reversal-unavailable") {
      logger.warn({ targetId, senderPhone }, "Could not reverse inventory commission because its ledger pair was unavailable");
      await sendGreenApiMessage(chatId, "⚠️ تعذّر عكس العمولة تلقائيًا؛ يرجى مراجعة الإدارة.", targetId).catch((err) => {
        logger.warn({ err, targetId }, "Could not announce the failed inventory commission reversal");
      });
    }
    if (typeof result === "object" && "rejected" in result && result.rejected) {
      const confirmation = state.inventoryConfirmations.find((entry) => entry.messageId === targetId);
      if (result.balance !== null && result.balance < MINIMUM_GROUP_BALANCE && confirmation) {
        await deleteWithRetry(chatId, confirmation.messageId, 3);
        await announceDeletionReason(chatId, result.consumerPhone, "الرصيد أقل من 0.75 د.أ");
      } else {
        await announceUncountedCommission(chatId, result.consumerPhone, result.balance, result.commission, confirmation?.messageId);
      }
    }
    return;
  }
  if (!["textMessage", "extendedTextMessage", "quotedMessage"].includes(messageType)) return;

  const text = getMessageText(messageData);
  const quotedId = getQuotedMessageId(messageData);
  const key = quotedId ? cacheKey(chatId, quotedId) : "";
  const quotedText = getQuotedMessageText(messageData);

  // Keep only short-lived message details for balance checks; no inventory entries,
  // confirmations, commission ledger entries, or balance changes are created.
  if (quotedId) {
    const savedRequest = state.inventoryRequests.find(
      (entry) => entry.messageId === quotedId && entry.chatId === chatId,
    );
    let request = requestCache.get(key) ||
      (savedRequest
        ? {
            category: savedRequest.category,
            price: savedRequest.price,
            producerPhone: savedRequest.producerPhone,
            createdAt: Date.now(),
          }
        : null) ||
      parseRequest(quotedText, getQuotedSenderPhone(messageData));
    if (!request) {
      try {
        const replyFromHistory = await getGreenApiMessage(chatId, messageId);
        const quotedFromHistory = object(replyFromHistory.quotedMessage);
        const quotedTextFromHistory = quotedFromHistory
          ? getMessageText(quotedFromHistory)
          : "";
        request = parseRequest(
          quotedTextFromHistory,
          normalizePhone(quotedFromHistory?.participant || getQuotedSenderPhone(messageData)),
        );
        if (request) rememberRequest(key, request);
      } catch (err) {
        logger.warn({ err }, "Could not retrieve quoted request from GREEN-API");
      }
    }
    logger.info({ hasQuotedId: Boolean(quotedId), hasQuotedText: Boolean(quotedText), requestFound: Boolean(request) }, "Checked GREEN-API quoted request");
    if (request) {
      const commission = commissionFor(state, request.category, request.price);
      if (actor.balance < commission) {
        logger.info({ balance: actor.balance, commission }, "Keeping inventory reply but not counting it because balance cannot cover commission");
        if (normalizeMessageText(text) === "تم") {
          await announceUncountedCommission(chatId, senderPhone, actor.balance, commission, messageId);
        }
        return;
      }
      logger.info({ balance: actor.balance, commission }, "Captain balance covers order commission");
      if (normalizeMessageText(text) === "تم") {
        if (normalizePhone(request.producerPhone) === senderPhone) {
          logger.info("Ignoring inventory confirmation where producer replied to their own request");
          return;
        }
        await updateStateAtomically((current) => {
          if (current.inventoryConfirmations.some((entry) => entry.messageId === messageId)) return;
          const durableRequest = current.inventoryRequests.find((entry) => entry.messageId === quotedId && entry.chatId === chatId);
          if (!durableRequest) return;
          const confirmationCommission = commissionFor(current, durableRequest.category, durableRequest.price);
          current.inventoryConfirmations.unshift({
            messageId, requestMessageId: quotedId, consumerPhone: senderPhone,
            producerPhone: durableRequest.producerPhone, category: durableRequest.category,
            price: durableRequest.price, commission: confirmationCommission,
            status: "pending", deleteCompleted: false, notificationCompleted: false,
            rejectionMessage: "", createdAt: new Date().toISOString(),
          });
        });
      }
      return;
    }
    logger.info("Deleting quoted reply because its request amount could not be verified");
    await deleteWithRetry(chatId, messageId, 3);
    await announceDeletionReason(chatId, senderPhone, "لم يتم التحقق من سعر الطلب في الرسالة المقتبسة");
    return;
  }

  const request = parseRequest(text, senderPhone);
  if (!request) return;
  const commission = commissionFor(state, request.category, request.price);
  logger.info({ balance: actor.balance, commission }, "Accepting inventory request when producer meets the minimum balance");
  await updateStateAtomically((current) => {
    if (current.inventoryRequests.some((entry) => entry.messageId === messageId && entry.chatId === chatId)) return;
    current.inventoryRequests.unshift({
      messageId, chatId, producerPhone: senderPhone, category: request.category,
      price: request.price, commission, createdAt: new Date().toISOString(),
    });
    if (current.inventoryRequests.length > 5_000) current.inventoryRequests.length = 5_000;
  });
  rememberRequest(cacheKey(chatId, messageId), request);
}
