type GreenApiConfig = {
  baseUrl: string;
  instanceId: string;
  apiToken: string;
  webhookToken?: string;
};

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
): Promise<Record<string, unknown>> {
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
    throw new Error(`GREEN-API ${method} failed with HTTP ${response.status}`);
  }
  if (response.status === 204) return {};
  const responseText = await response.text();
  if (!responseText) return {};
  const result: unknown = JSON.parse(responseText);
  if (!result || typeof result !== "object") {
    throw new Error(`GREEN-API ${method} returned an invalid response`);
  }
  return result as Record<string, unknown>;
}

export async function getGreenApiInstanceStatus(): Promise<string> {
  const result = await requestGreenApi("getStateInstance", "GET");
  const status = result.stateInstance;
  if (typeof status !== "string") {
    throw new Error("GREEN-API returned no instance state");
  }
  return status;
}

export async function getGreenApiMessage(chatId: string, messageId: string): Promise<Record<string, unknown>> {
  return requestGreenApi("getMessage", "POST", { chatId, idMessage: messageId });
}

export async function deleteGreenApiMessage(chatId: string, messageId: string): Promise<void> {
  const result = await requestGreenApi("deleteMessage", "POST", { chatId, idMessage: messageId });
  if (result.result === false) {
    throw new Error("GREEN-API declined to delete the message");
  }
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
  });
  const idMessage = result.idMessage;
  return typeof idMessage === "string" ? idMessage : null;
}

export async function getGroupMembersPost(chatId: string): Promise<string[]> {
  const config = getConfig();
  if (!config) throw new Error("GREEN-API credentials are not configured");
  const result = await requestGreenApi("getGroupData", "POST", { groupId: chatId });
  const participantsRaw = Array.isArray(result.participants) ? result.participants : [];
  const members: string[] = [];
  for (const participant of participantsRaw) {
    if (!participant || typeof participant !== "object") continue;
    const entry = participant as Record<string, unknown>;
    const id = typeof entry.id === "string"
      ? entry.id
      : typeof entry.phoneNumber === "string"
        ? entry.phoneNumber
        : "";
    if (id.endsWith("@c.us")) members.push(id);
  }
  return members;
}
