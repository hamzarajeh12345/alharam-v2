import { logger } from "./logger";

type GreenApiConfig = {
  baseUrl: string;
  instanceId: string;
  apiToken: string;
  webhookToken?: string;
};

type GroupPhoneIndex = Map<string, string>;
const groupPhoneIndexCache = new Map<string, { expiresAt: number; index: GroupPhoneIndex }>();
const groupPhoneIndexInFlight = new Map<string, Promise<GroupPhoneIndex>>();

class GreenApiHttpError extends Error {
  constructor(method: string, readonly status: number) {
    super(
      status === 466
        ? `GREEN-API ${method} quota exceeded (HTTP 466)`
        : `GREEN-API ${method} failed with HTTP ${status}`,
    );
    this.name = "GreenApiHttpError";
  }
}

export function isGreenApiQuotaExceeded(error: unknown): boolean {
  return error instanceof GreenApiHttpError && error.status === 466;
}

function getConfig(): GreenApiConfig | null {
  const baseUrl = process.env.GREEN_API_URL?.trim().replace(/\/+$/, "");
  const instanceId = process.env.GREEN_API_INSTANCE_ID?.trim();
  const apiToken = process.env.GREEN_API_TOKEN?.trim();
  const webhookToken = process.env.GREEN_API_WEBHOOK_TOKEN?.trim();
  if (!baseUrl || !instanceId || !apiToken) return null;
  const url = new URL(baseUrl);
  if (url.protocol !== "https:") {
    throw new Error("GREEN_API_URL must use HTTPS");
  }
  return { baseUrl, instanceId, apiToken, webhookToken };
}

export function isGreenApiConfigured(): boolean {
  return Boolean(getConfig()?.webhookToken);
}

export function isGreenApiWebhookAuthorized(authorization: string | undefined): boolean {
  const config = getConfig();
  if (!config?.webhookToken || !authorization) return false;
  return authorization === `Bearer ${config.webhookToken}` ||
    authorization === config.webhookToken;
}

async function requestGreenApi(
  method: string,
  httpMethod: "GET" | "POST",
  body?: Record<string, unknown>,
): Promise<Record<string, unknown> | unknown[]> {
  const config = getConfig();
  if (!config) throw new Error("GREEN-API credentials are not configured");
  const response = await fetch(
    `${config.baseUrl}/waInstance${encodeURIComponent(config.instanceId)}/${method}/${encodeURIComponent(config.apiToken)}`,
    {
      method: httpMethod,
      headers: body ? { "content-type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10_000),
    },
  );
  if (!response.ok) {
    throw new GreenApiHttpError(method, response.status);
  }
  if (response.status === 204) return {};
  const responseText = await response.text();
  if (!responseText) return {};
  const result: unknown = JSON.parse(responseText);
  if (!result || typeof result !== "object") {
    throw new Error(`GREEN-API ${method} returned an invalid response`);
  }
  return result as Record<string, unknown> | unknown[];
}

export async function getGreenApiInstanceStatus(): Promise<string> {
  const result = await requestGreenApi("getStateInstance", "GET") as Record<string, unknown>;
  const status = result.stateInstance;
  if (typeof status !== "string") {
    throw new Error("GREEN-API returned no instance state");
  }
  return status;
}

export async function getGreenApiMessage(chatId: string, messageId: string): Promise<Record<string, unknown>> {
  return await requestGreenApi("getMessage", "POST", { chatId, idMessage: messageId }) as Record<string, unknown>;
}

export async function getGreenApiChatHistory(chatId: string, count = 10_000): Promise<Record<string, unknown>[]> {
  const result = await requestGreenApi("getChatHistory", "POST", { chatId, count });
  if (!Array.isArray(result)) {
    throw new Error("GREEN-API returned an invalid chat history");
  }
  return result.filter((message): message is Record<string, unknown> =>
    Boolean(message) && typeof message === "object" && !Array.isArray(message),
  );
}

export async function resolveGreenApiGroupPhone(chatId: string, senderId: string): Promise<string | null> {
  const normalizedSenderId = senderId.trim().toLowerCase();
  if (!normalizedSenderId.endsWith("@lid")) return null;

  let index = groupPhoneIndexCache.get(chatId);
  if (!index || index.expiresAt <= Date.now()) {
    let pending = groupPhoneIndexInFlight.get(chatId);
    if (!pending) {
      pending = requestGreenApi("getGroupData", "POST", { groupId: chatId }).then((response) => {
        const result = response as Record<string, unknown>;
        const nextIndex: GroupPhoneIndex = new Map();
        const participants = Array.isArray(result.participants) ? result.participants : [];
        for (const participant of participants) {
          if (!participant || typeof participant !== "object") continue;
          const entry = participant as Record<string, unknown>;
          const phoneNumber = stringValue(entry.phoneNumber);
          if (!phoneNumber.endsWith("@c.us")) continue;
          for (const alias of [entry.id, entry.lid]) {
            if (typeof alias === "string" && alias.toLowerCase().endsWith("@lid")) {
              nextIndex.set(alias.trim().toLowerCase(), phoneNumber);
            }
          }
        }
        groupPhoneIndexCache.set(chatId, { expiresAt: Date.now() + 60_000, index: nextIndex });
        return nextIndex;
      }).finally(() => {
        groupPhoneIndexInFlight.delete(chatId);
      });
      groupPhoneIndexInFlight.set(chatId, pending);
    }
    index = { expiresAt: Date.now() + 60_000, index: await pending };
  }
  return index.index.get(normalizedSenderId) || null;
}

export async function deleteGreenApiMessage(chatId: string, messageId: string): Promise<void> {
  // WhatsApp only removes a message FOR EVERYONE when the instance account is an
  // admin of the group. Without admin rights the API still answers 200 but the
  // message stays visible — so we pass onlySenderDelete:false explicitly and
  // verify admin rights separately.
  const result = await requestGreenApi("deleteMessage", "POST", {
    chatId,
    idMessage: messageId,
    onlySenderDelete: false,
  }) as Record<string, unknown>;
  if (result.result === false) {
    throw new Error("GREEN-API declined to delete the message");
  }
}

export async function isGreenApiGroupAdmin(chatId: string): Promise<boolean | null> {
  const config = getConfig();
  if (!config) return null;
  try {
    const settings = await requestGreenApi("getSettings", "GET") as Record<string, unknown>;
    const wid = stringValue(settings.wid);
    if (!wid) return null;
    const result = await requestGreenApi("getGroupData", "POST", { groupId: chatId }) as Record<string, unknown>;
    const normalizeWid = (value: unknown): string =>
      typeof value === "string"
        ? value.split("@")[0].split(":")[0].replace(/\D/gu, "")
        : "";
    const botNumber = normalizeWid(wid);
    if (!botNumber) return null;

    // GREEN-API versions may report admins through either field. Compare phone
    // digits because one field can include a device suffix or a different JID.
    const groupAdmins = Array.isArray(result.groupAdmins) ? result.groupAdmins : [];
    if (groupAdmins.some((admin) => {
      const entry = admin && typeof admin === "object" ? admin as Record<string, unknown> : undefined;
      return normalizeWid(entry?.id ?? entry?.phoneNumber ?? admin) === botNumber;
    })) return true;

    const participants = Array.isArray(result.participants) ? result.participants : [];
    for (const participant of participants) {
      if (!participant || typeof participant !== "object") continue;
      const entry = participant as Record<string, unknown>;
      const ids = [entry.id, entry.phoneNumber, entry.lid];
      if (ids.some((id) => normalizeWid(id) === botNumber)) {
        return entry.isAdmin === true || entry.isSuperAdmin === true;
      }
    }
    logger.info({ participantsCount: participants.length, groupAdminsCount: groupAdmins.length }, "Instance wid not found among group participants or admins");
    return false;
  } catch (err) {
    logger.warn({ err }, "Could not verify group admin status for GREEN-API instance");
    return null;
  }
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export async function sendGreenApiMessage(
  chatId: string,
  message: string,
  quotedMessageId?: string,
): Promise<string | null> {
  const result = await requestGreenApi("sendMessage", "POST", {
    chatId,
    message,
    ...(quotedMessageId ? { quotedMessageId } : {}),
  }) as Record<string, unknown>;
  const idMessage = result.idMessage;
  return typeof idMessage === "string" ? idMessage : null;
}

export type GreenApiGroupMember = {
  phone: string;
  name: string;
};

export async function getGroupMembersPost(chatId: string): Promise<GreenApiGroupMember[]> {
  const config = getConfig();
  if (!config) throw new Error("GREEN-API credentials are not configured");
  const result = await requestGreenApi("getGroupData", "POST", { groupId: chatId }) as Record<string, unknown>;
  const participantsRaw = Array.isArray(result.participants) ? result.participants : [];
  const members = new Map<string, GreenApiGroupMember>();
  for (const participant of participantsRaw) {
    if (!participant || typeof participant !== "object") continue;
    const entry = participant as Record<string, unknown>;
    const id = [entry.phoneNumber, entry.id].find(
      (value): value is string =>
        typeof value === "string" && value.toLowerCase().endsWith("@c.us"),
    );
    if (!id) continue;
    const phone = id.slice(0, -"@c.us".length);
    const name = [entry.name, entry.contactName, entry.pushName, entry.shortName].find(
      (value): value is string => typeof value === "string" && value.trim().length > 0,
    )?.trim() ?? "";
    members.set(phone, { phone, name });
  }
  return [...members.values()];
}
