import { createHash, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import {
  BatchGetItemCommand, DynamoDBClient, TransactWriteItemsCommand, TransactionCanceledException,
  type TransactWriteItem,
} from "@aws-sdk/client-dynamodb";

export type SurcoRoute = "chat" | "transcribe" | "speech";
export type ConsumeDemoQuota = (route: SurcoRoute, sourceIp: string, nowMs: number, access?: PresentationAccess) => Promise<void>;

const limits: Record<SurcoRoute, { global: number; perIp: number }> = {
  // En un evento muchas personas comparten la IP del Wi-Fi: el límite por IP es amplio y el global frena el gasto.
  chat: { global: 400, perIp: 120 },
  transcribe: { global: 150, perIp: 45 },
  speech: { global: 200, perIp: 60 },
};
const eventLimits: typeof limits = {
  chat: { global: 3000, perIp: 1000 },
  transcribe: { global: 1500, perIp: 500 },
  speech: { global: 1500, perIp: 500 },
};
const daySeconds = 86_400;
export type PresentationWindow = { start: number; end: number };
export type PresentationAccess = PresentationWindow & { presenter: boolean };

export function activeWindow(now: number, window?: PresentationWindow): window is PresentationWindow {
  return !!window && Number.isSafeInteger(window.start) && Number.isSafeInteger(window.end)
    && window.start <= now && now < window.end;
}

function policy(route: SurcoRoute, sourceIp: string, nowMs: number, access?: PresentationAccess) {
  const date = new Date(nowMs).toISOString().slice(0, 10);
  const tomorrow = (Math.floor(nowMs / 86400000) + 1) * daySeconds;
  const ipHash = createHash("sha256").update(JSON.stringify([date, sourceIp])).digest("hex");
  const active = activeWindow(nowMs, access);
  const prefix = active ? `EVENT#${access.start}#${date}#${route}` : `DEMO#${date}#${route}`;
  const budget = active ? eventLimits[route] : limits[route];
  // Los dos roles incrementan las mismas filas. Solo el presentador puede utilizar el último 20 %.
  const share = active && !access.presenter ? 0.8 : 1;
  const resetAt = active ? Math.min(tomorrow * 1000, access.end) : tomorrow * 1000;
  return {
    globalKey: `${prefix}#GLOBAL`, ipKey: `${prefix}#IP#${ipHash}`,
    global: Math.floor(budget.global * share), perIp: Math.floor(budget.perIp * share),
    resetAt, expires: tomorrow + daySeconds,
  };
}

export function quotaReader(table: string, client = new DynamoDBClient({ maxAttempts: 2 })) {
  return async (ip: string, now: number, access?: PresentationAccess) => {
    const routes = (Object.keys(limits) as SurcoRoute[]).map(route => ({ route, ...policy(route, ip, now, access) }));
    const keys = routes.flatMap(r => [r.globalKey, r.ipKey]).map(S => ({ pk: { S } }));
    const response = await client.send(new BatchGetItemCommand({
      RequestItems: { [table]: { Keys: keys, ConsistentRead: true } },
    }), { abortSignal: AbortSignal.timeout(2500) });
    if (response.UnprocessedKeys?.[table]?.Keys?.length) throw new Error('Lectura incompleta de cuotas');
    const counts = new Map((response.Responses?.[table] ?? []).map(row => [row.pk.S, Number(row.count.N)]));
    const remaining = (key: string, limit: number) => Math.max(0, limit - (counts.get(key) ?? 0));
    return routes.map(r => {
      const globalLeft = remaining(r.globalKey, r.global);
      const ipLeft = remaining(r.ipKey, r.perIp);
      const fraction = Math.min(globalLeft / r.global, ipLeft / r.perIp);
      return { route: r.route, globalLimit: r.global, ipLimit: r.perIp, globalLeft, ipLeft,
        left: Math.min(globalLeft, ipLeft), alert: fraction <= .05 ? 95 : fraction <= .2 ? 80 : 0,
        resetAt: r.resetAt };
    });
  };
}

export class DemoQuotaExceeded extends Error {
  constructor(readonly retryAfterSeconds: number) {
    super("Se alcanzó el límite diario de Surco");
  }
}

export function createDemoQuota(table: string, client = new DynamoDBClient({ maxAttempts: 2 })): ConsumeDemoQuota {
  return async (route, sourceIp, nowMs, access) => {
    const budget = policy(route, sourceIp, nowMs, access);
    function increment(key: string, limit: number): TransactWriteItem {
      return { Update: {
        TableName: table,
        Key: { pk: { S: key } },
        ConditionExpression: "attribute_not_exists(#count) OR #count < :limit",
        UpdateExpression: "SET expiresAt = :expires ADD #count :one",
        ExpressionAttributeNames: { "#count": "count" },
        ExpressionAttributeValues: {
          ":one": { N: "1" }, ":limit": { N: String(limit) }, ":expires": { N: String(budget.expires) },
        },
      } };
    }

    const command = new TransactWriteItemsCommand({
      ClientRequestToken: randomUUID(),
      TransactItems: [increment(budget.globalKey, budget.global), increment(budget.ipKey, budget.perIp)],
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
        if (reasons?.includes("ConditionalCheckFailed")) throw new DemoQuotaExceeded(Math.ceil((budget.resetAt - nowMs) / 1000));
        if (!reasons?.includes("TransactionConflict") || attempt >= 2) throw error;
        await delay(25 * (attempt + 1) + Math.random() * 25, undefined, { signal });
      }
    }
  };
}
