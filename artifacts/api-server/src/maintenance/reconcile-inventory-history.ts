import { createHash } from "node:crypto";
import {
  addLedger,
  canReverseCommission,
  createId,
  findCaptain,
  getState,
  money,
  normalizePhone,
  roundedCommissionQuantity,
  roundedOrderQuantity,
  recordCommission,
  reverseCommission,
  updateStateAtomically,
  type InventoryConfirmation,
  type InventoryItem,
  type InventoryRequest,
  type InventorySettlement,
  type HaramState,
} from "../lib/haram-state";
import {
  commissionAllocations,
  commissionForRequest,
  parseInventoryRequest,
  requestItems,
} from "../lib/inventory-bot";
import {
  getGreenApiChatHistory,
  resolveGreenApiGroupPhone,
} from "../lib/green-api";

const START_AT = "2026-10-03T17:19:00.000Z";
const START_MS = Date.parse(START_AT);
const CONFIRMATION_TEXT = "تم";
const APPROVAL = "👍";
const REVERSALS = new Set(["❌", "❎", "✖", "✗"]);

type HistoryMessage = Record<string, unknown> & {
  timestamp: number;
  idMessage: string;
  typeMessage: string;
  senderPhone: string;
};

type RequestInfo = {
  messageId: string;
  request: ReturnType<typeof parseInventoryRequest> & {};
  createdAt: string;
  timestamp: number;
};

type ConfirmationInfo = {
  messageId: string;
  requestMessageId: string;
  consumerPhone: string;
  producerPhone: string;
  requestInfo: RequestInfo;
  createdAt: string;
  timestamp: number;
};

type RefState = {
  referenceId: string;
  category: InventoryItem["category"];
  price: number;
  commission: number;
  active: boolean;
  incomplete: boolean;
  issue?: string;
  debitCommission?: number;
};

type ReconciliationSummary = {
  historyMessages: number;
  historyOldest: string | null;
  historyNewest: string | null;
  historyCoversStart: boolean;
  recognizedRequests: number;
  missingRequestRecords: number;
  validConfirmations: number;
  missingConfirmationRecords: number;
  unmatchedInventoryConfirmations: number;
  expectedActiveSettlements: number;
  newSettlements: number;
  correctedSettlements: number;
  repairedMissingCredits: number;
  reversedSettlements: number;
  unchangedSettlements: number;
  blockedLedgerPairs: number;
  blockedReasons: string[];
  blockedDetails: Array<{
    issue: string;
    status: string;
    debitCount: number;
    creditCount: number;
    otherCreditCount: number;
    debitAmount: number | null;
    creditAmount: number | null;
    category: InventoryItem["category"];
    price: number;
    expectedCommission: number | null;
  }>;
  commissionCorrectionCandidates: Array<{
    status: string;
    issue: string;
    debitAmount: number;
    creditAmount: number;
    expectedAmount: number;
    expectedItems: Array<{ category: InventoryItem["category"]; price: number; commission: number }>;
  }>;
  grossCommissionAdded: number;
  grossCommissionReversed: number;
  largestPlannedCommissions: Array<{ category: InventoryItem["category"]; price: number; commission: number }>;
  affectedAccounts: number;
  canApply: boolean;
  planHash: string;
};

function textFromMessage(message: Record<string, unknown>): string {
  const extended = message.extendedTextMessage;
  if (extended && typeof extended === "object") {
    const text = (extended as Record<string, unknown>).text;
    if (typeof text === "string") return text;
  }
  const text = message.textMessage;
  return typeof text === "string" ? text : "";
}

function normalizeReaction(value: unknown): string {
  return String(value || "")
    .replace(/[\uFE0E\uFE0F]/g, "")
    .replace(/[\u{1F3FB}-\u{1F3FF}]/gu, "");
}

function asIso(timestamp: number): string {
  return new Date(timestamp).toISOString();
}

function hash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function quotedMessage(message: Record<string, unknown>): Record<string, unknown> {
  const quoted = message.quotedMessage;
  return quoted && typeof quoted === "object" && !Array.isArray(quoted)
    ? quoted as Record<string, unknown>
    : {};
}

function quotedMessageId(message: Record<string, unknown>): string {
  const quoted = quotedMessage(message);
  const extended = message.extendedTextMessage;
  const extendedObject = extended && typeof extended === "object"
    ? extended as Record<string, unknown>
    : {};
  return typeof quoted.stanzaId === "string"
    ? quoted.stanzaId
    : typeof extendedObject.stanzaId === "string" ? extendedObject.stanzaId : "";
}

function requestFromStored(
  stored: InventoryRequest,
): NonNullable<ReturnType<typeof parseInventoryRequest>> {
  return {
    category: stored.category,
    categories: stored.categories?.length ? stored.categories : [stored.category],
    items: stored.items?.length
      ? stored.items
      : (stored.categories?.length ? stored.categories : [stored.category])
          .map((category) => ({ category, price: stored.price / (stored.categories?.length || 1) })),
    ...(stored.commissionOverride === undefined ? {} : { commissionOverride: stored.commissionOverride }),
    price: stored.price,
    producerPhone: normalizePhone(stored.producerPhone),
    createdAt: Date.parse(stored.createdAt) || Date.now(),
  };
}

function storedReferences(
  state: HaramState,
  confirmation: InventoryConfirmation,
): InventorySettlement[] {
  if (confirmation.settlements?.length) return confirmation.settlements;
  const mapped = Object.entries(confirmation.settlementIds || {})
    .filter((entry): entry is [InventoryItem["category"], string] => typeof entry[1] === "string");
  if (!mapped.length && !confirmation.settlementId && confirmation.status !== "settled") return [];
  const references = mapped.length
    ? mapped
    : [[confirmation.category, confirmation.settlementId || confirmation.messageId] as [InventoryItem["category"], string]];
  const unique = new Map<string, InventorySettlement>();
  for (const [category, referenceId] of references) {
    if (unique.has(referenceId)) continue;
    const consumerEntry = state.ledger.find((entry) =>
      entry.commissionReferenceId === referenceId &&
      entry.type === "consumption" &&
      entry.phone === confirmation.consumerPhone,
    );
    const producerEntry = state.ledger.find((entry) =>
      entry.commissionReferenceId === referenceId &&
      entry.type === "production" &&
      entry.phone === confirmation.producerPhone,
    );
    unique.set(referenceId, {
      category: producerEntry?.category || consumerEntry?.category || category,
      price: producerEntry?.price ?? consumerEntry?.price ?? confirmation.price / references.length,
      referenceId,
      commission: producerEntry?.amount ?? 0,
    });
  }
  return [...unique.values()];
}

function referenceState(
  state: HaramState,
  confirmation: InventoryConfirmation,
  settlement: InventorySettlement,
): RefState {
  const consumerEntry = state.ledger.find((entry) =>
    entry.commissionReferenceId === settlement.referenceId &&
    entry.type === "consumption" &&
    entry.phone === confirmation.consumerPhone &&
    entry.linkedPhone === confirmation.producerPhone,
  );
  const producerEntry = state.ledger.find((entry) =>
    entry.commissionReferenceId === settlement.referenceId &&
    entry.type === "production" &&
    entry.phone === confirmation.producerPhone &&
    entry.linkedPhone === confirmation.consumerPhone,
  );
  const reversalExists = state.ledger.some((entry) =>
    entry.commissionReferenceId === settlement.referenceId &&
    entry.type === "commissionReversal",
  );
  const hasAnyEntry = state.ledger.some((entry) => entry.commissionReferenceId === settlement.referenceId);
  const issue = !hasAnyEntry
    ? "no-ledger-entries"
    : !consumerEntry
      ? "missing-consumption-entry"
      : !producerEntry
        ? "missing-production-entry"
        : consumerEntry.amount >= 0
          ? "consumer-entry-is-not-a-debit"
          : producerEntry.amount <= 0
            ? "producer-entry-is-not-a-credit"
            : money(-consumerEntry.amount) !== money(producerEntry.amount)
              ? "debit-credit-amounts-do-not-match"
              : consumerEntry.category !== producerEntry.category
                ? "debit-credit-categories-do-not-match"
                : money(consumerEntry.price) !== money(producerEntry.price)
                  ? "debit-credit-prices-do-not-match"
                  : undefined;
  const incomplete = issue !== undefined;
  return {
    referenceId: settlement.referenceId,
    category: producerEntry?.category || settlement.category,
    price: producerEntry?.price ?? settlement.price,
    commission: producerEntry?.amount ?? settlement.commission,
    active: Boolean(consumerEntry && producerEntry && !reversalExists && !incomplete),
    incomplete: !hasAnyEntry || incomplete,
    issue,
    debitCommission: consumerEntry ? money(-consumerEntry.amount) : undefined,
  };
}

function equalSettlementLines(
  actual: RefState[],
  items: InventoryItem[],
  commissions: number[],
): boolean {
  const expected = items.map((item, index) => ({
    category: item.category,
    price: money(item.price),
    commission: money(commissions[index]),
  })).sort((a, b) =>
    `${a.category}:${a.price}:${a.commission}`.localeCompare(`${b.category}:${b.price}:${b.commission}`),
  );
  const received = actual.map((item) => ({
    category: item.category,
    price: money(item.price),
    commission: money(item.commission),
  })).sort((a, b) =>
    `${a.category}:${a.price}:${a.commission}`.localeCompare(`${b.category}:${b.price}:${b.commission}`),
  );
  return JSON.stringify(expected) === JSON.stringify(received);
}

async function enrichHistory(
  chatId: string,
  records: Record<string, unknown>[],
): Promise<HistoryMessage[]> {
  const enriched = await Promise.all(records.map(async (record) => {
    const senderId = String(record.senderId || "");
    const senderPhone = senderId.toLowerCase().endsWith("@lid")
      ? normalizePhone(await resolveGreenApiGroupPhone(chatId, senderId))
      : normalizePhone(senderId);
    return {
      ...record,
      timestamp: Number(record.timestamp) || 0,
      idMessage: String(record.idMessage || ""),
      typeMessage: String(record.typeMessage || ""),
      senderPhone,
    };
  }));
  return enriched.filter((record) => record.timestamp > 0 && record.idMessage);
}

function buildReconciledState(
  original: HaramState,
  history: HistoryMessage[],
  startMs: number,
): { state: HaramState; summary: Omit<ReconciliationSummary, "planHash" | "canApply"> } {
  const state = structuredClone(original);
  const captains = new Set(state.captains.map((captain) => normalizePhone(captain.phone)));
  const allStoredRequests = new Map(state.inventoryRequests.map((request) => [request.messageId, request]));
  const allStoredConfirmations = new Map(state.inventoryConfirmations.map((entry) => [entry.messageId, entry]));
  const requestInfo = new Map<string, RequestInfo>();

  for (const message of history) {
    if (message.type !== "incoming" ||
      !["textMessage", "extendedTextMessage"].includes(message.typeMessage) ||
      !captains.has(message.senderPhone) ||
      message.isDeleted === true) continue;
    const parsed = parseInventoryRequest(textFromMessage(message), message.senderPhone);
    if (!parsed) continue;
    requestInfo.set(message.idMessage, {
      messageId: message.idMessage,
      request: parsed,
      createdAt: asIso(message.timestamp * 1_000),
      timestamp: message.timestamp * 1_000,
    });
  }

  const confirmations = new Map<string, ConfirmationInfo>();
  let unmatchedInventoryConfirmations = 0;
  for (const message of history) {
    if (message.type !== "incoming" ||
      message.typeMessage !== "quotedMessage" ||
      textFromMessage(message).trim() !== CONFIRMATION_TEXT ||
      !captains.has(message.senderPhone) ||
      message.isDeleted === true) continue;
    const requestMessageId = quotedMessageId(message);
    if (!requestMessageId) continue;
    const quote = quotedMessage(message);
    const stored = allStoredRequests.get(requestMessageId);
    const producerPhone = normalizePhone(
      quote.participant || stored?.producerPhone || "",
    );
    let info = requestInfo.get(requestMessageId);
    if (!info && stored && producerPhone === normalizePhone(stored.producerPhone)) {
      info = {
        messageId: requestMessageId,
        request: requestFromStored(stored),
        createdAt: stored.createdAt,
        timestamp: Date.parse(stored.createdAt) || message.timestamp * 1_000,
      };
      requestInfo.set(requestMessageId, info);
    }
    if (!info) {
      const quotedText = textFromMessage(quote);
      const parsed = parseInventoryRequest(quotedText, producerPhone);
      if (parsed) {
        info = {
          messageId: requestMessageId,
          request: parsed,
          createdAt: asIso(message.timestamp * 1_000),
          timestamp: message.timestamp * 1_000,
        };
        requestInfo.set(requestMessageId, info);
      }
    }
    if (!info || !captains.has(info.request.producerPhone) ||
      message.senderPhone === info.request.producerPhone) {
      if (stored || parseInventoryRequest(textFromMessage(quote), producerPhone)) {
        unmatchedInventoryConfirmations++;
      }
      continue;
    }
    confirmations.set(message.idMessage, {
      messageId: message.idMessage,
      requestMessageId,
      consumerPhone: message.senderPhone,
      producerPhone: info.request.producerPhone,
      requestInfo: info,
      createdAt: asIso(message.timestamp * 1_000),
      timestamp: message.timestamp * 1_000,
    });
  }

  const relevantRequestIds = new Set<string>();
  for (const info of requestInfo.values()) {
    if (info.timestamp >= startMs) relevantRequestIds.add(info.messageId);
  }
  for (const confirmation of confirmations.values()) {
    if (confirmation.timestamp >= startMs) relevantRequestIds.add(confirmation.requestMessageId);
  }
  const relevantConfirmations = new Map(
    [...confirmations].filter(([, confirmation]) => relevantRequestIds.has(confirmation.requestMessageId)),
  );

  const timeline = [
    ...[...confirmations.values()].map((confirmation) => ({
      timestamp: confirmation.timestamp,
      rank: 0,
      kind: "confirmation" as const,
      confirmation,
    })),
    ...history.flatMap((message) => {
      if (message.typeMessage !== "reactionMessage") return [];
      const targetId = quotedMessageId(message);
      const confirmation = confirmations.get(targetId);
      if (!confirmation) return [];
      return [{
        timestamp: message.timestamp * 1_000,
        rank: 1,
        kind: "reaction" as const,
        confirmation,
        senderPhone: message.senderPhone,
        emoji: normalizeReaction(
          (message.extendedTextMessageData as Record<string, unknown> | undefined)?.text,
        ),
      }];
    }),
  ].sort((a, b) => a.timestamp - b.timestamp || a.rank - b.rank);

  const finalStatus = new Map<string, "pending" | "settled" | "reversed">();
  const approvedBy = new Map<string, string>();
  const activeByRequest = new Map<string, string>();
  for (const item of timeline) {
    const { confirmation } = item;
    if (item.kind === "confirmation") {
      if (!finalStatus.has(confirmation.messageId)) finalStatus.set(confirmation.messageId, "pending");
      continue;
    }
    if (!captains.has(item.senderPhone)) continue;
    if (item.emoji === APPROVAL && item.senderPhone === confirmation.producerPhone) {
      const previousId = activeByRequest.get(confirmation.requestMessageId);
      if (previousId && previousId !== confirmation.messageId) {
        finalStatus.set(previousId, "reversed");
      }
      activeByRequest.set(confirmation.requestMessageId, confirmation.messageId);
      finalStatus.set(confirmation.messageId, "settled");
      approvedBy.set(confirmation.messageId, item.senderPhone);
    } else if (REVERSALS.has(item.emoji) &&
      [confirmation.producerPhone, confirmation.consumerPhone].includes(item.senderPhone)) {
      if (activeByRequest.get(confirmation.requestMessageId) === confirmation.messageId) {
        activeByRequest.delete(confirmation.requestMessageId);
        finalStatus.set(confirmation.messageId, "reversed");
      }
    } else if (
      item.emoji !== APPROVAL &&
      activeByRequest.get(confirmation.requestMessageId) === confirmation.messageId &&
      approvedBy.get(confirmation.messageId) === item.senderPhone
    ) {
      activeByRequest.delete(confirmation.requestMessageId);
      finalStatus.set(confirmation.messageId, "reversed");
    }
  }

  let missingRequestRecords = 0;
  for (const info of requestInfo.values()) {
    if (!relevantRequestIds.has(info.messageId) || info.timestamp < startMs) continue;
    const request = info.request;
    const commission = commissionForRequest(state, request);
    const stored = state.inventoryRequests.find((entry) => entry.messageId === info.messageId);
    if (!stored) {
      state.inventoryRequests.unshift({
        messageId: info.messageId,
        chatId: state.settings.groupId,
        producerPhone: request.producerPhone,
        category: request.category,
        categories: request.categories,
        items: request.items,
        commissionOverride: request.commissionOverride,
        price: request.price,
        commission,
        createdAt: info.createdAt,
      });
      missingRequestRecords++;
    } else {
      stored.category = request.category;
      stored.categories = request.categories;
      stored.items = request.items;
      stored.commissionOverride = request.commissionOverride;
      stored.price = request.price;
      stored.commission = commission;
    }
  }

  let missingConfirmationRecords = 0;
  for (const confirmation of relevantConfirmations.values()) {
    const existing = state.inventoryConfirmations.find((entry) => entry.messageId === confirmation.messageId);
    if (!existing) {
      const request = confirmation.requestInfo.request;
      state.inventoryConfirmations.unshift({
        messageId: confirmation.messageId,
        requestMessageId: confirmation.requestMessageId,
        consumerPhone: confirmation.consumerPhone,
        producerPhone: confirmation.producerPhone,
        category: request.category,
        categories: request.categories,
        items: request.items,
        commissionOverride: request.commissionOverride,
        price: request.price,
        commission: commissionForRequest(state, request),
        status: "pending",
        deleteCompleted: false,
        notificationCompleted: false,
        rejectionMessage: "",
        createdAt: confirmation.createdAt,
      });
      missingConfirmationRecords++;
    }
  }

  let expectedActiveSettlements = 0;
  let newSettlements = 0;
  let correctedSettlements = 0;
  let repairedMissingCredits = 0;
  let reversedSettlements = 0;
  let unchangedSettlements = 0;
  let blockedLedgerPairs = 0;
  let grossCommissionAdded = 0;
  let grossCommissionReversed = 0;
  const blockedReferences = new Set<string>();
  const blockedReasons = new Set<string>();
  const blockedDetails: ReconciliationSummary["blockedDetails"] = [];
  const commissionCorrectionCandidates: ReconciliationSummary["commissionCorrectionCandidates"] = [];
  const plannedCommissionLines: ReconciliationSummary["largestPlannedCommissions"] = [];

  for (const [messageId, confirmation] of relevantConfirmations) {
    const target = state.inventoryConfirmations.find((entry) => entry.messageId === messageId);
    if (!target) continue;
    const desiredStatus = finalStatus.get(messageId) || "pending";
    const request = confirmation.requestInfo.request;
    const items = requestItems(request);
    const commissions = commissionAllocations(state, request);
    const shouldSettle = desiredStatus === "settled";
    if (shouldSettle) expectedActiveSettlements++;
    if (shouldSettle) {
      items.forEach((item, index) => plannedCommissionLines.push({
        category: item.category,
        price: money(item.price),
        commission: money(commissions[index] || 0),
      }));
    }

    const consumer = findCaptain(state, confirmation.consumerPhone);
    const producer = findCaptain(state, confirmation.producerPhone);
    if (!consumer || !producer) {
      if (shouldSettle || target.status === "settled") {
        blockedReferences.add(messageId);
        blockedReasons.add("captain-account-not-found");
      }
      continue;
    }

    const settlements = storedReferences(state, target);
    const refStates = settlements.map((settlement) => referenceState(state, target, settlement));
    const activeRefs = refStates.filter((reference) => reference.active);
    const incompleteRefs = refStates.filter((reference) => reference.incomplete);
    const alreadySettled = target.status === "settled" || activeRefs.length > 0;
    if (incompleteRefs.length && (shouldSettle || alreadySettled)) {
      let allMissingCreditsRepaired = shouldSettle && incompleteRefs.length === 1 &&
        activeRefs.length + incompleteRefs.length === items.length;
      for (const reference of incompleteRefs) {
        blockedReferences.add(reference.referenceId);
        const referenceEntries = state.ledger.filter((entry) =>
          entry.commissionReferenceId === reference.referenceId,
        );
        const debitEntries = referenceEntries.filter((entry) =>
          entry.type === "consumption" &&
          entry.phone === confirmation.consumerPhone &&
          entry.linkedPhone === confirmation.producerPhone,
        );
        const creditEntries = referenceEntries.filter((entry) =>
          entry.type === "production" &&
          entry.phone === confirmation.producerPhone &&
          entry.linkedPhone === confirmation.consumerPhone,
        );
        const otherCreditEntries = referenceEntries.filter((entry) =>
          entry.type === "production" && !creditEntries.includes(entry),
        );
        const matchingItems = items.flatMap((item, index) =>
          item.category === reference.category &&
          money(item.price) === money(reference.price) &&
          money(commissions[index] || 0) === money(debitEntries.reduce((sum, entry) => sum - entry.amount, 0))
            ? [{ item, commission: money(commissions[index] || 0) }]
            : [],
        );
        const canRepairMissingCredit =
          reference.issue === "missing-production-entry" &&
          debitEntries.length === 1 &&
          creditEntries.length === 0 &&
          otherCreditEntries.length === 0 &&
          referenceEntries.every((entry) => entry.type === "consumption") &&
          !referenceEntries.some((entry) => entry.type === "commissionReversal") &&
          debitEntries[0].amount < 0 &&
          debitEntries[0].category === reference.category &&
          money(debitEntries[0].price) === money(reference.price) &&
          matchingItems.length === 1;
        if (canRepairMissingCredit) {
          const debit = debitEntries[0];
          const expected = matchingItems[0];
          const quantity = debit.quantity === undefined
            ? reference.category === "orders"
              ? roundedOrderQuantity(expected.item.price)
              : roundedCommissionQuantity(expected.item.price)
            : money(debit.quantity);
          producer.balance = money(producer.balance + expected.commission);
          producer.stats ||= { passengers: 0, rearSeats: 0, orders: 0, totalCommission: 0 };
          producer.stats[reference.category] = money(producer.stats[reference.category] + quantity);
          producer.stats.totalCommission = money(producer.stats.totalCommission + expected.commission);
          addLedger(state, {
            type: "production",
            accountType: "captain",
            phone: producer.phone,
            amount: expected.commission,
            note: `عمولة من ${consumer.phone} — ${debit.note}`,
            linkedPhone: consumer.phone,
            category: reference.category,
            quantity,
            price: money(expected.item.price),
            commissionReferenceId: reference.referenceId,
          });
          target.status = "settled";
          target.category = request.category;
          target.categories = request.categories;
          target.items = items;
          target.commissionOverride = request.commissionOverride;
          target.price = request.price;
          target.commission = commissionForRequest(state, request);
          target.approvalReactionBy = approvedBy.get(messageId);
          target.settlements = [
            ...activeRefs.map((active) => ({
              referenceId: active.referenceId,
              category: active.category,
              price: active.price,
              commission: active.commission,
            })),
            ...incompleteRefs
              .filter((entry) => entry.referenceId !== reference.referenceId)
              .map((entry) => ({
                referenceId: entry.referenceId,
                category: entry.category,
                price: entry.price,
                commission: entry.commission,
              })),
            {
              referenceId: reference.referenceId,
              category: reference.category,
              price: money(expected.item.price),
              commission: expected.commission,
            },
          ];
          target.settlementIds = Object.fromEntries(
            target.settlements.map((entry) => [entry.category, entry.referenceId]),
          );
          target.settlementId ||= reference.referenceId;
          blockedReferences.delete(reference.referenceId);
          const inventoryRequest = state.inventoryRequests.find((entry) =>
            entry.messageId === confirmation.requestMessageId,
          );
          if (inventoryRequest) {
            inventoryRequest.settlementId = target.settlementId;
            inventoryRequest.settlementStatus = "settled";
          }
          repairedMissingCredits++;
        } else {
          allMissingCreditsRepaired = false;
        }
        blockedDetails.push({
          issue: reference.issue || "incomplete-ledger-pair",
          status: desiredStatus,
          debitCount: debitEntries.length,
          creditCount: creditEntries.length,
          otherCreditCount: otherCreditEntries.length,
          debitAmount: debitEntries.length ? money(debitEntries.reduce((sum, entry) => sum + entry.amount, 0)) : null,
          creditAmount: creditEntries.length ? money(creditEntries.reduce((sum, entry) => sum + entry.amount, 0)) : null,
          category: reference.category,
          price: money(reference.price),
          expectedCommission: matchingItems.length === 1 ? matchingItems[0].commission : null,
        });
      }
      if (allMissingCreditsRepaired) {
        correctedSettlements++;
        continue;
      }
      for (const reference of incompleteRefs) {
        if (reference.issue === "missing-production-entry") {
          const detail = blockedDetails[blockedDetails.length - 1];
          if (detail.expectedCommission === null) {
            blockedReasons.add("missing-production-entry-does-not-match-request");
          } else {
            blockedReasons.add("missing-production-entry-could-not-be-safely-repaired");
          }
        } else {
          blockedReasons.add(reference.issue || "incomplete-ledger-pair");
        }
      }
      continue;
    }
    if (target.status === "settled" && !settlements.length) {
      blockedReferences.add(messageId);
      blockedReasons.add("settled-confirmation-without-ledger-reference");
      continue;
    }
    const linesMatch = activeRefs.length === items.length &&
      equalSettlementLines(activeRefs, items, commissions);
    if (!linesMatch && (activeRefs.length || incompleteRefs.length) && shouldSettle) {
      const currentDebits = (activeRefs.length ? activeRefs : refStates)
        .reduce((sum, reference) => sum + (reference.debitCommission || 0), 0);
      const currentCredits = (activeRefs.length ? activeRefs : refStates)
        .reduce((sum, reference) => sum + (reference.active ? reference.commission : 0), 0);
      commissionCorrectionCandidates.push({
        status: desiredStatus,
        issue: incompleteRefs.map((reference) => reference.issue || "incomplete-ledger-pair").join(",") || "commission-or-item-mismatch",
        debitAmount: money(currentDebits),
        creditAmount: money(currentCredits),
        expectedAmount: commissionForRequest(state, request),
        expectedItems: items.map((item, index) => ({
          category: item.category,
          price: money(item.price),
          commission: money(commissions[index] || 0),
        })),
      });
    }

    if (shouldSettle && linesMatch) {
      target.status = "settled";
      target.category = request.category;
      target.categories = request.categories;
      target.items = items;
      target.commissionOverride = request.commissionOverride;
      target.price = request.price;
      target.commission = commissionForRequest(state, request);
      target.approvalReactionBy = approvedBy.get(messageId);
      target.settlements = activeRefs.map((reference) => ({
        referenceId: reference.referenceId,
        category: reference.category,
        price: reference.price,
        commission: reference.commission,
      }));
      unchangedSettlements++;
      continue;
    }

    let settlementBlocked = false;
    for (const reference of activeRefs) {
      if (!canReverseCommission(
        state,
        reference.referenceId,
        consumer,
        producer,
        reference.category,
        reference.price,
      )) {
        blockedReferences.add(reference.referenceId);
        blockedReasons.add("ledger-pair-failed-reversal-check");
        settlementBlocked = true;
      }
    }
    if (settlementBlocked) continue;

    for (const reference of activeRefs) {
      if (!reverseCommission(
        state,
        reference.referenceId,
        consumer,
        producer,
        reference.category,
        reference.price,
      )) {
        blockedReferences.add(reference.referenceId);
        blockedReasons.add("ledger-reversal-failed");
        settlementBlocked = true;
        break;
      }
      grossCommissionReversed += reference.commission;
    }
    if (settlementBlocked) continue;

    if (shouldSettle) {
      const appliedSettlements: InventorySettlement[] = [];
      for (const [index, item] of items.entries()) {
        const referenceId = createId();
        const amount = recordCommission(
          state,
          consumer,
          producer,
          item.category,
          item.price,
          "automatic",
          referenceId,
          commissions[index],
          // Admin maintenance replays history as it happened, like repairCommissions.
          { allowNegativeBalance: true },
        );
        appliedSettlements.push({
          ...item,
          referenceId,
          commission: amount,
        });
        grossCommissionAdded += amount;
      }
      target.status = "settled";
      target.settlementId = appliedSettlements[0]?.referenceId;
      target.settlementIds = Object.fromEntries(
        appliedSettlements.map((settlement) => [settlement.category, settlement.referenceId]),
      );
      target.settlements = appliedSettlements;
      target.approvalReactionBy = approvedBy.get(messageId);
      target.category = request.category;
      target.categories = request.categories;
      target.items = items;
      target.commissionOverride = request.commissionOverride;
      target.price = request.price;
      target.commission = commissionForRequest(state, request);
      const inventoryRequest = state.inventoryRequests.find((entry) => entry.messageId === confirmation.requestMessageId);
      if (inventoryRequest) {
        inventoryRequest.settlementId = target.settlementId;
        inventoryRequest.settlementStatus = "settled";
      }
      if (activeRefs.length) correctedSettlements++;
      else newSettlements++;
    } else {
      target.status = desiredStatus;
      if (activeRefs.length) reversedSettlements++;
      if (activeRefs.length || desiredStatus === "reversed") {
        const inventoryRequest = state.inventoryRequests.find((entry) => entry.messageId === confirmation.requestMessageId);
        if (inventoryRequest) inventoryRequest.settlementStatus = "reversed";
      }
    }
  }

  if (state.inventoryRequests.length > 5_000) state.inventoryRequests.length = 5_000;
  const beforeBalances = new Map(original.captains.map((captain) => [captain.phone, captain.balance]));
  const affectedAccounts = state.captains.filter((captain) =>
    money(captain.balance) !== money(beforeBalances.get(captain.phone)),
  ).length;
  const historyInRange = history.filter((message) => message.timestamp * 1_000 >= startMs);
  const timestamps = history.map((message) => message.timestamp * 1_000);
  return {
    state,
    summary: {
      historyMessages: historyInRange.length,
      historyOldest: timestamps.length ? asIso(Math.min(...timestamps)) : null,
      historyNewest: timestamps.length ? asIso(Math.max(...timestamps)) : null,
      historyCoversStart: timestamps.some((timestamp) => timestamp <= startMs),
      recognizedRequests: [...requestInfo.values()].filter((info) => info.timestamp >= startMs).length,
      missingRequestRecords,
      validConfirmations: [...confirmations.values()].filter((info) => info.timestamp >= startMs).length,
      missingConfirmationRecords,
      unmatchedInventoryConfirmations,
      expectedActiveSettlements,
      newSettlements,
      correctedSettlements,
      repairedMissingCredits,
      reversedSettlements,
      unchangedSettlements,
      blockedLedgerPairs: blockedReferences.size,
      blockedReasons: [...blockedReasons].sort(),
      blockedDetails,
      commissionCorrectionCandidates: commissionCorrectionCandidates
        .sort((a, b) => Math.abs(b.debitAmount - b.expectedAmount) - Math.abs(a.debitAmount - a.expectedAmount))
        .slice(0, 50),
      grossCommissionAdded: money(grossCommissionAdded),
      grossCommissionReversed: money(grossCommissionReversed),
      largestPlannedCommissions: plannedCommissionLines
        .sort((a, b) => b.commission - a.commission)
        .slice(0, 10),
      affectedAccounts,
    },
  };
}

async function main(): Promise<void> {
  const state = await getState();
  if (!state.settings.groupId) throw new Error("No WhatsApp group is configured");
  if (state.inventoryReconciliationRuns.some((run) => run.startAt === START_AT)) {
    throw new Error(`Inventory reconciliation from ${START_AT} was already applied`);
  }

  const rawHistory = await getGreenApiChatHistory(state.settings.groupId, 10_000);
  const history = await enrichHistory(state.settings.groupId, rawHistory);
  const prepared = buildReconciledState(state, history, START_MS);
  const inputHash = hash(JSON.stringify(state));
  const historyHash = hash(JSON.stringify(history));
  const planHash = hash(JSON.stringify({
    startAt: START_AT,
    inputHash,
    historyHash,
    summary: prepared.summary,
  }));
  const canApply = prepared.summary.blockedLedgerPairs === 0 &&
    prepared.summary.unmatchedInventoryConfirmations === 0 &&
    prepared.summary.historyCoversStart;
  const report: ReconciliationSummary = {
    ...prepared.summary,
    canApply,
    planHash,
  };
  const requestedPlan = process.argv.find((arg) => arg.startsWith("--apply="))?.slice("--apply=".length);
  if (!requestedPlan) {
    console.log(JSON.stringify(report));
    return;
  }
  if (!canApply) throw new Error("The reconciliation has unresolved items; no changes were applied");
  if (requestedPlan !== planHash) throw new Error("Plan hash changed; run a fresh preview before applying");

  const applied = await updateStateAtomically((current) => {
    if (current.inventoryReconciliationRuns.some((run) => run.startAt === START_AT)) {
      throw new Error(`Inventory reconciliation from ${START_AT} was already applied`);
    }
    const fresh = buildReconciledState(current, history, START_MS);
    const freshInputHash = hash(JSON.stringify(current));
    const freshHistoryHash = hash(JSON.stringify(history));
    const freshHash = hash(JSON.stringify({
      startAt: START_AT,
      inputHash: freshInputHash,
      historyHash: freshHistoryHash,
      summary: fresh.summary,
    }));
    if (freshHash !== requestedPlan || fresh.summary.blockedLedgerPairs ||
      fresh.summary.unmatchedInventoryConfirmations || !fresh.summary.historyCoversStart) {
      throw new Error("The source data changed or contains unresolved records; no changes were applied");
    }
    Object.assign(current, fresh.state);
    current.inventoryReconciliationRuns.push({
      startAt: START_AT,
      appliedAt: new Date().toISOString(),
      historyMessageCount: fresh.summary.historyMessages,
      planHash: freshHash,
    });
    return fresh.summary;
  });
  console.log(JSON.stringify({ applied: true, ...applied, planHash }));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Inventory reconciliation failed");
  process.exitCode = 1;
});
