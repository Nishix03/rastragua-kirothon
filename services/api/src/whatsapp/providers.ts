import { ConditionalCheckFailedException, DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, DeleteCommand, PutCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { GetSecretValueCommand, SecretsManagerClient } from "@aws-sdk/client-secrets-manager";
import { SendWhatsAppMessageCommand, SocialMessagingClient } from "@aws-sdk/client-socialmessaging";
import { isValidUuidV4 } from "../domain/validation";

export interface WhatsAppTarget {
  phoneNumbers: readonly string[];
  sessionIds: readonly string[];
}

export type DeliveryOutcome =
  | { status: "ACCEPTED"; messageId: string }
  | { status: "THROTTLED" }
  | { status: "REJECTED" | "UNKNOWN" };

export type WhatsAppSender = (phoneNumber: string, summary: string) => Promise<DeliveryOutcome>;

interface Template {
  name: string;
  language: string;
}

const dynamo = DynamoDBDocumentClient.from(new DynamoDBClient({ maxAttempts: 1 }));
const secrets = new SecretsManagerClient({ maxAttempts: 1 });
const messaging = new SocialMessagingClient({ maxAttempts: 1 });
const deliveryTtlSeconds = 7 * 24 * 60 * 60;

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing ${name}`);
  return value;
}

export async function loadTarget(): Promise<WhatsAppTarget | null> {
  const result = await secrets.send(new GetSecretValueCommand({
    SecretId: required("WHATSAPP_TARGET_SECRET_ARN"),
  }), { abortSignal: AbortSignal.timeout(3_000) });

  const value: unknown = JSON.parse(result.SecretString ?? "null");
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid WhatsApp recipient secret");
  const { enabled, phoneNumber, phoneNumbers, sessionId, sessionIds } = value as Record<string, unknown>;
  if (enabled === false) return null;
  const phones = phoneNumbers ?? [phoneNumber];
  const sessions = sessionIds ?? [sessionId];
  if (enabled !== true || !Array.isArray(phones) || phones.length < 1 || phones.length > 5 ||
    !Array.isArray(sessions) || sessions.length < 1 || sessions.length > 20) {
    throw new Error("Invalid WhatsApp recipient secret");
  }
  const normalizedPhones = phones.map(phone => {
    const number = typeof phone === "string" ? phone.replace(/[\s()-]/g, "") : "";
    if (!/^\+[1-9][0-9]{7,14}$/.test(number)) throw new Error("Invalid WhatsApp recipient number");
    return number;
  });
  const normalizedSessions = sessions.map(session => {
    if (typeof session !== "string" || !isValidUuidV4(session)) throw new Error("Invalid WhatsApp session ID");
    return session.toLowerCase();
  });
  return { phoneNumbers: [...new Set(normalizedPhones)], sessionIds: [...new Set(normalizedSessions)] };
}

export async function claimDelivery(key: string, now: number): Promise<boolean> {
  try {
    await dynamo.send(new PutCommand({
      TableName: required("WHATSAPP_DELIVERIES_TABLE_NAME"),
      Item: { pk: key, status: "CLAIMED", expiresAt: Math.floor(now / 1000) + deliveryTtlSeconds },
      ConditionExpression: "attribute_not_exists(pk)",
    }), { abortSignal: AbortSignal.timeout(3_000) });
    return true;
  } catch (error) {
    if (error instanceof ConditionalCheckFailedException) return false;
    throw error;
  }
}

export async function releaseDelivery(key: string): Promise<void> {
  await dynamo.send(new DeleteCommand({
    TableName: required("WHATSAPP_DELIVERIES_TABLE_NAME"),
    Key: { pk: key },
    ConditionExpression: "#status = :claimed",
    ExpressionAttributeNames: { "#status": "status" },
    ExpressionAttributeValues: { ":claimed": "CLAIMED" },
  }), { abortSignal: AbortSignal.timeout(3_000) });
}

export async function saveOutcome(key: string, outcome: Exclude<DeliveryOutcome, { status: "THROTTLED" }>): Promise<void> {
  const accepted = outcome.status === "ACCEPTED";
  await dynamo.send(new UpdateCommand({
    TableName: required("WHATSAPP_DELIVERIES_TABLE_NAME"),
    Key: { pk: key },
    ConditionExpression: "#status = :claimed",
    UpdateExpression: accepted ? "SET #status = :next, messageId = :messageId" : "SET #status = :next",
    ExpressionAttributeNames: { "#status": "status" },
    ExpressionAttributeValues: {
      ":claimed": "CLAIMED",
      ":next": outcome.status,
      ...(accepted ? { ":messageId": outcome.messageId } : {}),
    },
  }), { abortSignal: AbortSignal.timeout(3_000) });
}

function templateMessage(template: Template, to: string, summary: string) {
  return {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to,
    type: "template",
    template: {
      name: template.name,
      language: { code: template.language },
      components: [{ type: "body", parameters: [{ type: "text", text: summary }] }],
    },
  };
}

function awsSender(template: Template): WhatsAppSender {
  const id = required("WHATSAPP_ORIGINATION_PHONE_NUMBER_ID");
  const shortId = id.slice(id.lastIndexOf("/") + 1).replace(/^phone-number-id-/, "");
  if (!/^[0-9a-zA-Z]+$/.test(shortId)) throw new Error("Invalid WhatsApp originating number ID");
  const version = process.env.WHATSAPP_META_API_VERSION || "v22.0";

  return async (phoneNumber, summary) => {
    const command = new SendWhatsAppMessageCommand({
      originationPhoneNumberId: `phone-number-id-${shortId}`,
      metaApiVersion: version,
      message: Buffer.from(JSON.stringify(templateMessage(template, phoneNumber, summary))),
    });
    try {
      const response = await messaging.send(command, { abortSignal: AbortSignal.timeout(8_000) });
      return response.messageId ? { status: "ACCEPTED", messageId: response.messageId } : { status: "UNKNOWN" };
    } catch (error) {
      const failure = error as { name?: string; $metadata?: { httpStatusCode?: number } } | null;
      if (failure?.name === "ThrottledRequestException") return { status: "THROTTLED" };
      const status = failure?.$metadata?.httpStatusCode;
      return status === 400 || status === 403 || status === 404 ? { status: "REJECTED" } : { status: "UNKNOWN" };
    }
  };
}

// Only explicit API or pair throughput rejections are safe to retry after a POST.
const metaRateLimits = new Set([4, 80007, 130429, 131056]);

async function metaSender(template: Template): Promise<WhatsAppSender> {
  const version = required("WHATSAPP_META_API_VERSION");
  if (!/^v[1-9]\d{0,2}\.\d{1,2}$/.test(version)) throw new Error("Invalid WhatsApp Meta API version");
  const result = await secrets.send(new GetSecretValueCommand({
    SecretId: required("WHATSAPP_META_CREDENTIALS_SECRET_ARN"),
  }), { abortSignal: AbortSignal.timeout(3_000) });
  const value: unknown = JSON.parse(result.SecretString ?? "null");
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid WhatsApp Meta credentials");
  const { accessToken, phoneNumberId } = value as Record<string, unknown>;
  if (typeof accessToken !== "string" || !/^[A-Za-z0-9._~+/=-]+$/.test(accessToken) ||
    typeof phoneNumberId !== "string" || !/^[1-9]\d{0,31}$/.test(phoneNumberId)) {
    throw new Error("Invalid WhatsApp Meta credentials");
  }
  const endpoint = `https://graph.facebook.com/${version}/${phoneNumberId}/messages`;

  return async (phoneNumber, summary) => {
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify(templateMessage(template, phoneNumber.replace(/^\+/, ""), summary)),
        redirect: "error",
        signal: AbortSignal.timeout(8_000),
      });
      const payload = await response.json().catch(() => null) as {
        messages?: { id?: unknown }[];
        error?: { code?: number };
      } | null;

      if (response.ok) {
        const id = payload?.messages?.[0]?.id;
        return typeof id === "string" && id ? { status: "ACCEPTED", messageId: id } : { status: "UNKNOWN" };
      }
      if (response.status >= 500 || response.status === 408 || response.status < 400) return { status: "UNKNOWN" };
      if (response.status === 429 || (typeof payload?.error?.code === "number" && metaRateLimits.has(payload.error.code))) {
        return { status: "THROTTLED" };
      }
      return { status: "REJECTED" };
    } catch {
      return { status: "UNKNOWN" };
    }
  };
}

export async function loadSender(): Promise<WhatsAppSender> {
  const provider = process.env.WHATSAPP_PROVIDER ?? "aws";
  if (provider !== "aws" && provider !== "meta") throw new Error("Invalid WhatsApp provider");
  const template = { name: required("WHATSAPP_TEMPLATE_NAME"), language: required("WHATSAPP_TEMPLATE_LANGUAGE") };
  return provider === "aws" ? awsSender(template) : metaSender(template);
}
