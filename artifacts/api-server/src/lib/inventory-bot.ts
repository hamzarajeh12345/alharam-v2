import { logger } from "./logger";
import {
  commissionFor,
  findCaptain,
  getState,
  normalizePhone,
  recordCommission,
  saveState,
  updateStateAtomically,
  type CommissionCategory,
  type InventoryConfirmation,
  type InventoryRequest,
  type ShahmState,
} from "./shahm-state";
import {
  deleteGreenApiMessage,
  sendGreenApiMessage,
} from "./green-api";

type JsonObject = Record<string, unknown>;

let webhookQueue: Promise<void> = Promise.resolve();
const INVALID_SELF_TRANSACTION_MESSAGE = "لا يمكن اعتماد العمولة بين نفس رقم المستهلك والمنتج";
const insufficientBalanceMessage = (phone: string) =>
  `${phone}، الرجاء شحن الرصيد، رصيدك غير كافي`;

function object(value: unknown): JsonObject | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as JsonObject
    : undefined;
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function getMessageText(messageData: JsonObject): string {
  const text = object(messageData.textMessageData);
  const extended = object(messageData.extendedTextMessageData);
  const reaction = object(messageData.reactionMessageData);
  return stringValue(text?.textMessage) ||
    stringValue(extended?.text) ||
    stringValue(reaction?.text);
}

function getQuotedMessageId(messageData: JsonObject): string {
  const quoted = object(messageData.quotedMessage);
  const extended = object(messageData.extendedTextMessageData);
  const extendedQuote = object(extended?.quotedMessage);
  const context = object(extended?.contextInfo);
  return stringValue(quoted?.stanzaId) ||
    stringValue(quoted?.idMessage) ||
    stringValue(extendedQuote?.stanzaId) ||
    stringValue(context?.stanzaId);
}

function getSenderPhone(senderData: JsonObject): string {
  return normalizePhone(senderData.sender);
}

function normalizeMessageText(value: string): string {
  return value
    .normalize("NFKC")
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x6f0))
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/\u0640/g, "")
    .toLowerCase();
}

function parsePrice(text: string): number | null {
  const normalized = normalizeMessageText(text);
  const labeled = normalized.match(/(?:السعر|سعر)\s*[:=]?\s*(\d+(?:[.,]\d{1,2})?)/u);
  const typeIndex = Math.max(
    normalized.indexOf("راكب"),
    normalized.indexOf("ركاب"),
    normalized.indexOf("برايفت"),
    normalized.indexOf("private"),
    normalized.indexOf("خاص"),
    normalized.indexOf("اوردر"),
    normalized.indexOf("order"),
  );
  const textAfterType = typeIndex >= 0 ? normalized.slice(typeIndex) : normalized;
  const firstNumber = textAfterType.match(/\d+(?:[.,]\d{1,2})?/u)?.[0];
  const value = labeled?.[1] ?? firstNumber;
  if (!value) return null;
  const amount = Number(value.replace(",", "."));
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}

function parseCategory(text: string): CommissionCategory | null {
  const normalized = normalizeMessageText(text);
  const passenger =
    normalized.includes("راكب") ||
    normalized.includes("ركاب") ||
    normalized.includes("برايفت") ||
    normalized.includes("private") ||
    normalized.includes("خاص");
  const order =
    normalized.includes("اوردر") ||
    normalized.includes("order");
  if (passenger === order) return null;
  return passenger ? "passengers" : "orders";
}

function isConfirmation(text: string): boolean {
  return /^تم[.!؟\s]*$/u.test(normalizeMessageText(text).trim());
}

function isLike(text: string): boolean {
  return text.replace(/\uFE0F/g, "").trim() === "👍";
}

function requestFromText(
  state: ShahmState,
  text: string,
  messageId: string,
  chatId: string,
  producerPhone: string,
): InventoryRequest | null {
  const category = parseCategory(text);
  const price = parsePrice(text);
  if (!category || price === null) return null;
  return {
    messageId,
    chatId,
    producerPhone,
    category,
    price,
    commission: commissionFor(state, category, price),
    createdAt: new Date().toISOString(),
  };
}

function makeConfirmation(
  request: InventoryRequest,
  messageId: string,
  consumerPhone: string,
): InventoryConfirmation {
  return {
    messageId,
    requestMessageId: request.messageId,
    consumerPhone,
    producerPhone: request.producerPhone,
    category: request.category,
    price: request.price,
    commission: request.commission,
    status: "pending",
    deleteCompleted: false,
    notificationCompleted: false,
    rejectionMessage: "",
    createdAt: new Date().toISOString(),
  };
}

async function rejectConfirmation(
  confirmation: InventoryConfirmation,
  chatId: string,
  message: string,
): Promise<void> {
  const current = await updateStateAtomically((state) => {
    const existing = state.inventoryConfirmations.find(
      (candidate) => candidate.messageId === confirmation.messageId,
    );
    const entry = existing || { ...confirmation };
    if (!existing) {
      state.inventoryConfirmations.push(entry);
    }
    entry.status = "rejecting";
    entry.rejectionMessage = message;
    return { ...entry };
  });
  if (!current.deleteCompleted) {
    await deleteGreenApiMessage(chatId, current.messageId);
    await updateStateAtomically((state) => {
      const entry = state.inventoryConfirmations.find(
        (candidate) => candidate.messageId === current.messageId,
      );
      if (entry) entry.deleteCompleted = true;
    });
  }
  if (!current.notificationCompleted) {
    await sendGreenApiMessage(chatId, message);
    await updateStateAtomically((state) => {
      const entry = state.inventoryConfirmations.find(
        (candidate) => candidate.messageId === current.messageId,
      );
      if (entry) entry.notificationCompleted = true;
    });
  }
  await updateStateAtomically((state) => {
    const entry = state.inventoryConfirmations.find(
      (candidate) => candidate.messageId === current.messageId,
    );
    if (entry) entry.status = "rejected";
  });
}

export async function processGreenApiWebhook(payload: unknown): Promise<void> {
  const operation = webhookQueue.then(() => handleGreenApiWebhook(payload));
  webhookQueue = operation.then(() => undefined, () => undefined);
  return operation;
}

async function handleGreenApiWebhook(payload: unknown): Promise<void> {
  const body = object(payload);
  if (body?.typeWebhook !== "incomingMessageReceived") return;
  const senderData = object(body.senderData);
  const messageData = object(body.messageData);
  const chatId = stringValue(senderData?.chatId);
  const messageId = stringValue(body.idMessage);
  if (!senderData || !messageData || !chatId || !messageId) return;

  const state = structuredClone(await getState());
  if (!state.settings.groupId || chatId !== state.settings.groupId) return;
  const senderPhone = getSenderPhone(senderData);
  const actor = findCaptain(state, senderPhone);
  if (!actor) return;

  const typeMessage = stringValue(messageData.typeMessage);
  if (typeMessage === "reactionMessage") {
    const reactionText = getMessageText(messageData);
    if (!isLike(reactionText)) return;
    await processLike(messageData, messageId, chatId, senderPhone);
    return;
  }

  if (typeMessage !== "textMessage" && typeMessage !== "extendedTextMessage") return;
  const text = getMessageText(messageData);
  const request = requestFromText(state, text, messageId, chatId, senderPhone);
  if (request) {
    if (!state.inventoryRequests.some((entry) => entry.messageId === messageId)) {
      state.inventoryRequests.push(request);
      await saveState(state);
    }
    return;
  }
  if (!isConfirmation(text)) return;

  const requestMessageId = getQuotedMessageId(messageData);
  const inventoryRequest = state.inventoryRequests.find(
    (entry) => entry.messageId === requestMessageId && entry.chatId === chatId,
  );
  if (!inventoryRequest) return;
  const existingConfirmation = state.inventoryConfirmations.find(
    (entry) => entry.messageId === messageId,
  );
  if (existingConfirmation) {
    if (existingConfirmation.status === "rejecting") {
      await rejectConfirmation(
        existingConfirmation,
        chatId,
        existingConfirmation.rejectionMessage || insufficientBalanceMessage(senderPhone),
      );
    }
    return;
  }

  const confirmation = makeConfirmation(inventoryRequest, messageId, senderPhone);
  if (senderPhone === inventoryRequest.producerPhone) {
    await rejectConfirmation(confirmation, chatId, INVALID_SELF_TRANSACTION_MESSAGE);
    return;
  }
  if (actor.balance < confirmation.commission) {
    await rejectConfirmation(confirmation, chatId, insufficientBalanceMessage(senderPhone));
    return;
  }
  state.inventoryConfirmations.push(confirmation);
  await saveState(state);
}

async function processLike(
  messageData: JsonObject,
  reactionMessageId: string,
  chatId: string,
  producerPhone: string,
): Promise<void> {
  const quotedMessageId = getQuotedMessageId(messageData);
  const result = await updateStateAtomically((state) => {
    const confirmation = state.inventoryConfirmations.find(
      (entry) => entry.messageId === quotedMessageId,
    );
    if (
      !confirmation ||
      confirmation.producerPhone !== producerPhone ||
      (confirmation.status !== "pending" && confirmation.status !== "settling")
    ) {
      return null;
    }
    const consumer = findCaptain(state, confirmation.consumerPhone);
    const producer = findCaptain(state, confirmation.producerPhone);
    if (!consumer || !producer) {
      return {
        confirmationMessageId: confirmation.messageId,
        missingAccount: true as const,
      };
    }
    if (consumer.balance < confirmation.commission) {
      confirmation.status = "rejecting";
      confirmation.rejectionMessage = insufficientBalanceMessage(consumer.phone);
      return {
        confirmation: { ...confirmation },
        rejectionMessage: confirmation.rejectionMessage,
        insufficientBalance: true as const,
      };
    }
    recordCommission(
      state,
      consumer,
      producer,
      confirmation.category,
      confirmation.price,
    );
    confirmation.status = "settled";
    return {
      consumerPhone: consumer.phone,
      producerPhone: producer.phone,
      commission: confirmation.commission,
      requestMessageId: confirmation.requestMessageId,
    };
  });
  if (!result) return;
  if ("missingAccount" in result) {
    logger.error(
      { reactionMessageId, confirmationMessageId: result.confirmationMessageId },
      "Cannot settle inventory confirmation because a captain account is missing",
    );
    return;
  }
  if ("insufficientBalance" in result) {
    if (!result.confirmation) {
      throw new Error("Rejected inventory confirmation was not persisted");
    }
    await rejectConfirmation(result.confirmation, chatId, result.rejectionMessage);
    return;
  }
  logger.info(
    {
      consumerPhone: result.consumerPhone,
      producerPhone: result.producerPhone,
      commission: result.commission,
      requestMessageId: result.requestMessageId,
    },
    "Settled WhatsApp inventory commission",
  );
}
