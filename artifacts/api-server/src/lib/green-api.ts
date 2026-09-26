type GreenApiConfig = {
  baseUrl: string;
  instanceId: string;
  apiToken: string;
  webhookToken: string;
};

function getConfig(): GreenApiConfig | null {
  const baseUrl = process.env.GREEN_API_URL?.trim().replace(/\/+$/, "");
  const instanceId = process.env.GREEN_API_INSTANCE_ID?.trim();
  const apiToken = process.env.GREEN_API_TOKEN?.trim();
  const webhookToken = process.env.GREEN_API_WEBHOOK_TOKEN?.trim();
  if (!baseUrl || !instanceId || !apiToken || !webhookToken) return null;
  const url = new URL(baseUrl);
  if (url.protocol !== "https:") {
    throw new Error("GREEN_API_URL must use HTTPS");
  }
  return { baseUrl, instanceId, apiToken, webhookToken };
}

export function isGreenApiConfigured(): boolean {
  return getConfig() !== null;
}

export function isGreenApiWebhookAuthorized(authorization: string | undefined): boolean {
  const config = getConfig();
  if (!config || !authorization) return false;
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

export async function deleteGreenApiMessage(chatId: string, messageId: string): Promise<void> {
  await requestGreenApi("deleteMessage", "POST", { chatId, idMessage: messageId });
}

export async function sendGreenApiMessage(
  chatId: string,
  message: string,
  quotedMessageId?: string,
): Promise<void> {
  await requestGreenApi("sendMessage", "POST", {
    chatId,
    message,
    ...(quotedMessageId ? { quotedMessageId } : {}),
  });
}
