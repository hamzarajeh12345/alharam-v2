import { logger } from "./logger";
import { getState, normalizePhone, updateStateAtomically } from "./haram-state";
import {
  commissionForRequest,
  parseInventoryRequest,
  repairCommissions,
  replayHistoryMessage,
  type RepairSummary,
} from "./inventory-bot";
import {
  CAPTAIN_RESERVED_BALANCE,
  RECOVERY_LOOKBACK_SECONDS,
  SWEEP_LOOKBACK_SECONDS,
  captainBalanceAt,
  isActiveCaptain,
  isExcludedPhone,
  rememberId,
} from "./inventory-rules";
import {
  deleteGreenApiMessage,
  getGreenApiChatHistory,
  getGreenApiInstanceStatus,
  isGreenApiConfigured,
  isGreenApiQuotaExceeded,
  resolveGreenApiGroupPhone,
} from "./green-api";
import { inventoryBotEnabled, replySweepEnabled } from "./runtime-features";

type HistoryRecord = Record<string, unknown>;

export type SweepSummary = {
  ran: boolean;
  reason?: "disabled" | "unconfigured" | "not-connected" | "busy";
  scanned: number;
  deleted: number;
  failed: number;
  quotaExceeded: boolean;
};

export class WhatsAppNotConnectedError extends Error {
  constructor(readonly status: string) {
    super(`WhatsApp is not connected (${status})`);
    this.name = "WhatsAppNotConnectedError";
  }
}

const HISTORY_COUNT = 3_000;
const SWEEP_INTERVAL_MS = 10 * 60_000;
let sweepRunning = false;

function object(value: unknown): HistoryRecord | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as HistoryRecord : undefined;
}

function text(record: HistoryRecord | undefined): string {
  if (!record) return "";
  const extended = object(record.extendedTextMessage);
  if (typeof extended?.text === "string") return extended.text;
  return typeof record.textMessage === "string" ? record.textMessage : "";
}

function quotedId(record: HistoryRecord): string {
  const quoted = object(record.quotedMessage);
  const extended = object(record.extendedTextMessage);
  return String(quoted?.stanzaId || extended?.stanzaId || "");
}

/** GREEN-API history timestamps are unix seconds. */
function timestampSeconds(record: HistoryRecord): number {
  const value = Number(record.timestamp) || 0;
  return value > 1e12 ? Math.floor(value / 1000) : value;
}

async function senderPhoneOf(chatId: string, record: HistoryRecord): Promise<string> {
  const senderId = String(record.senderId || "");
  return senderId.toLowerCase().endsWith("@lid")
    ? normalizePhone(await resolveGreenApiGroupPhone(chatId, senderId))
    : normalizePhone(senderId);
}

/** Every check needs WhatsApp to be connected; nothing runs otherwise. */
async function connectedGroupId(): Promise<string> {
  const state = await getState();
  if (!isGreenApiConfigured() || !state.settings.groupId) throw new WhatsAppNotConnectedError("unconfigured");
  const status = await getGreenApiInstanceStatus();
  if (status !== "authorized") throw new WhatsAppNotConnectedError(status);
  return state.settings.groupId;
}

async function recentHistory(chatId: string, lookbackSeconds: number): Promise<HistoryRecord[]> {
  const cutoff = Math.floor(Date.now() / 1000) - lookbackSeconds;
  const history = await getGreenApiChatHistory(chatId, HISTORY_COUNT);
  return history
    .filter((record) =>
      record.type === "incoming" &&
      record.isDeleted !== true &&
      typeof record.idMessage === "string" &&
      timestampSeconds(record) >= cutoff,
    )
    .sort((a, b) => timestampSeconds(a) - timestampSeconds(b));
}

/**
 * Rule 4: delete replies on inventory requests, from the last 60 hours, when
 * the sender has no ACTIVE captain account or held less than commission + 1 JD
 * when replying. Charged replies, request posts and ordinary chat are never
 * touched, nobody is notified, and excluded admin numbers are skipped.
 */
export async function runReplySweep(): Promise<SweepSummary> {
  const summary: SweepSummary = { ran: false, scanned: 0, deleted: 0, failed: 0, quotaExceeded: false };
  if (!inventoryBotEnabled || !replySweepEnabled) return { ...summary, reason: "disabled" };
  if (sweepRunning) return { ...summary, reason: "busy" };
  sweepRunning = true;
  try {
    let chatId: string;
    try {
      chatId = await connectedGroupId();
    } catch (err) {
      if (err instanceof WhatsAppNotConnectedError) {
        return { ...summary, reason: err.status === "unconfigured" ? "unconfigured" : "not-connected" };
      }
      throw err;
    }
    summary.ran = true;
    const history = await recentHistory(chatId, SWEEP_LOOKBACK_SECONDS);
    const state = await getState();
    const swept = new Set(state.sweptMessageIds);
    const toDelete: Array<{ messageId: string; reason: "inactive" | "insufficient-balance" }> = [];

    for (const record of history) {
      const messageId = String(record.idMessage);
      const requestId = quotedId(record);
      if (!requestId || record.typeMessage === "reactionMessage" || swept.has(messageId)) continue;
      const stored = state.inventoryRequests.find((entry) => entry.messageId === requestId && entry.chatId === chatId);
      const quote = object(record.quotedMessage);
      const request = stored ?? parseInventoryRequest(text(quote), normalizePhone(quote?.participant));
      if (!request) continue; // not a reply on a request: ordinary chat stays
      summary.scanned++;
      const senderPhone = await senderPhoneOf(chatId, record);
      if (!senderPhone || isExcludedPhone(senderPhone)) continue;
      if (senderPhone === normalizePhone(request.producerPhone)) continue;
      const confirmation = state.inventoryConfirmations.find((entry) => entry.messageId === messageId);
      if (confirmation?.status === "settled") continue; // CHARGED replies are never deleted
      const captain = state.captains.find((account) => normalizePhone(account.phone) === senderPhone);
      if (!captain || !isActiveCaptain(captain)) {
        toDelete.push({ messageId, reason: "inactive" });
        continue;
      }
      const commission = commissionForRequest(state, request);
      const balanceAtReply = captainBalanceAt(state, captain, new Date(timestampSeconds(record) * 1000));
      if (balanceAtReply < commission + CAPTAIN_RESERVED_BALANCE) {
        toDelete.push({ messageId, reason: "insufficient-balance" });
      }
    }

    const deleted: typeof toDelete = [];
    for (const item of toDelete) {
      try {
        await deleteGreenApiMessage(chatId, item.messageId);
        deleted.push(item);
      } catch (err) {
        summary.failed++;
        if (isGreenApiQuotaExceeded(err)) {
          summary.quotaExceeded = true;
          logger.error({ err }, "GREEN-API quota exceeded; stopping the reply sweep");
          break;
        }
        logger.warn({ err }, "Reply sweep could not delete a message");
      }
    }
    if (deleted.length) {
      await updateStateAtomically((current) => {
        for (const item of deleted) {
          rememberId(current.sweptMessageIds, item.messageId, 5_000);
          const confirmation = current.inventoryConfirmations.find((entry) => entry.messageId === item.messageId);
          if (confirmation && confirmation.status === "pending") {
            confirmation.status = "rejected";
            confirmation.rejectionReason = item.reason;
          }
        }
      });
    }
    summary.deleted = deleted.length;
    if (summary.deleted || summary.failed) logger.info(summary, "Reply sweep finished");
    return summary;
  } finally {
    sweepRunning = false;
  }
}

export function startReplySweepScheduler(): void {
  const tick = () => {
    void runReplySweep().catch((err) => logger.error({ err }, "Reply sweep failed"));
  };
  setTimeout(tick, 60_000);
  setInterval(tick, SWEEP_INTERVAL_MS);
}

export type RecoverySummary = {
  replayed: number;
  oldest: string | null;
  newest: string | null;
  repair: RepairSummary;
};

/**
 * Admin tool (/admin/whatsapp/recover-24h): replay the last 24 hours of group
 * messages so missed requests, replies and 👍 are recorded, then run
 * repairCommissions. Both use allowNegativeBalance; nothing is deleted or sent.
 */
export async function recoverRecentWhatsApp(): Promise<RecoverySummary> {
  const chatId = await connectedGroupId();
  const history = await recentHistory(chatId, RECOVERY_LOOKBACK_SECONDS);
  for (const record of history) {
    await replayHistoryMessage(chatId, record);
  }
  const repair = await updateStateAtomically((current) =>
    repairCommissions(current, { allowNegativeBalance: true }),
  );
  return {
    replayed: history.length,
    oldest: history.length ? new Date(timestampSeconds(history[0]) * 1000).toISOString() : null,
    newest: history.length ? new Date(timestampSeconds(history[history.length - 1]) * 1000).toISOString() : null,
    repair,
  };
}
