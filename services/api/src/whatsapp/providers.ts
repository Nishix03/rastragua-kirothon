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

export async function sendTemplate(phoneNumber: string, summary: string): Promise<DeliveryOutcome> {
  const id = required("WHATSAPP_ORIGINATION_PHONE_NUMBER_ID");
  const shortId = id.slice(id.lastIndexOf("/") + 1).replace(/^phone-number-id-/, "");
  if (!/^[0-9a-zA-Z]+$/.test(shortId)) throw new Error("Invalid WhatsApp originating number ID");

  const command = new SendWhatsAppMessageCommand({
    originationPhoneNumberId: `phone-number-id-${shortId}`,
    metaApiVersion: process.env.WHATSAPP_META_API_VERSION || "v22.0",
    message: Buffer.from(JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: phoneNumber,
      type: "template",
      template: {
        name: required("WHATSAPP_TEMPLATE_NAME"),
        language: { code: required("WHATSAPP_TEMPLATE_LANGUAGE") },
        components: [{ type: "body", parameters: [{ type: "text", text: summary }] }],
      },
    })),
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
}
