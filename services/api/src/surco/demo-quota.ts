import { createHash, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import {
  DynamoDBClient, TransactWriteItemsCommand, TransactionCanceledException,
  type TransactWriteItem,
} from "@aws-sdk/client-dynamodb";

export type SurcoRoute = "chat" | "transcribe" | "speech";
export type ConsumeDemoQuota = (route: SurcoRoute, sourceIp: string, nowMs: number) => Promise<void>;

const limits: Record<SurcoRoute, { global: number; perIp: number }> = {
  // En un evento muchas personas comparten la IP del Wi-Fi: el límite por IP es amplio y el global frena el gasto.
  chat: { global: 400, perIp: 120 },
  transcribe: { global: 150, perIp: 45 },
  speech: { global: 200, perIp: 60 },
};
const daySeconds = 86_400;

export class DemoQuotaExceeded extends Error {
  constructor(readonly retryAfterSeconds: number) {
    super("Se alcanzó el límite diario de Surco");
  }
}

export function createDemoQuota(table: string, client = new DynamoDBClient({ maxAttempts: 2 })): ConsumeDemoQuota {
  return async (route, sourceIp, nowMs) => {
    const date = new Date(nowMs).toISOString().slice(0, 10);
    const now = Math.floor(nowMs / 1_000);
    const tomorrow = (Math.floor(now / daySeconds) + 1) * daySeconds;
    const ipHash = createHash("sha256").update(JSON.stringify([date, sourceIp])).digest("hex");
    const prefix = `DEMO#${date}#${route}`;
    const budget = limits[route];

    function increment(key: string, limit: number): TransactWriteItem {
      return { Update: {
        TableName: table,
        Key: { pk: { S: key } },
        ConditionExpression: "attribute_not_exists(#count) OR #count < :limit",
        UpdateExpression: "SET expiresAt = :expires ADD #count :one",
        ExpressionAttributeNames: { "#count": "count" },
        ExpressionAttributeValues: {
          ":one": { N: "1" }, ":limit": { N: String(limit) }, ":expires": { N: String(tomorrow + daySeconds) },
        },
      } };
    }

    const command = new TransactWriteItemsCommand({
      ClientRequestToken: randomUUID(),
      TransactItems: [increment(`${prefix}#GLOBAL`, budget.global), increment(`${prefix}#IP#${ipHash}`, budget.perIp)],
    });
    const signal = AbortSignal.timeout(2_000);
    for (let attempt = 0; ; attempt++) {
      try {
        await client.send(command, { abortSignal: signal });
        return;
      } catch (error) {
        if (!(error instanceof TransactionCanceledException)) throw error;
        const reasons = error.CancellationReasons?.map(reason => reason.Code)
          ?? /\[([A-Za-z, ]+)\]\s*$/.exec(error.message)?.[1].split(/\s*,\s*/);
        if (reasons?.includes("ConditionalCheckFailed")) throw new DemoQuotaExceeded(tomorrow - now);
        if (!reasons?.includes("TransactionConflict") || attempt >= 2) throw error;
        await delay(25 * (attempt + 1) + Math.random() * 25, undefined, { signal });
      }
    }
  };
}
