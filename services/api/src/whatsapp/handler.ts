import { createHash } from "node:crypto";
import type { DynamoDBBatchResponse, DynamoDBRecord, DynamoDBStreamEvent } from "aws-lambda";
import { PARCEL_MAP } from "../domain/catalog";
import { calculatePriority } from "../domain/priority";
import type { ReasonCode } from "../domain/types";
import { isValidUuidV4 } from "../domain/validation";
import {
  claimDelivery,
  loadSender,
  loadTarget,
  releaseDelivery,
  saveOutcome,
  type DeliveryOutcome,
  type WhatsAppSender,
  type WhatsAppTarget,
} from "./providers";

interface Notice {
  kind: "INSPECTION" | "REPORT";
  sessionId: string;
  parcelId: string;
  createdAt: string;
  summary: string;
}

const reasonLabels: Record<ReasonCode, string> = {
  STANDING_WATER: "agua estancada",
  RECENT_HEAVY_RAIN: "lluvia intensa reciente",
  DRAINAGE_LIMITED: "drenaje limitado",
  NO_SIGNALS: "sin señales de riesgo reportadas",
};

interface WhatsAppDependencies {
  loadTarget(): Promise<WhatsAppTarget | null>;
  loadSender(): Promise<WhatsAppSender>;
  claimDelivery(key: string, now: number): Promise<boolean>;
  saveOutcome(key: string, outcome: Exclude<DeliveryOutcome, { status: "THROTTLED" }>): Promise<void>;
  releaseDelivery(key: string): Promise<void>;
  now(): number;
  log(event: string, key?: string): void;
}

function noticeFrom(record: DynamoDBRecord, now: number): Notice | null {
  if (record.eventName !== "INSERT" && record.eventName !== "MODIFY") return null;
  const change = record.dynamodb;
  const current = change?.NewImage;
  const pk = current?.pk?.S;
  const parcelId = current?.parcelId?.S;
  const expiresAt = Number(current?.expiresAt?.N);
  if (!current || !pk?.startsWith("SESSION#") || !parcelId ||
    !Number.isInteger(expiresAt) || expiresAt * 1000 <= now) return null;

  const sessionId = pk.slice("SESSION#".length).toLowerCase();
  const parcel = PARCEL_MAP.get(parcelId);
  if (!isValidUuidV4(sessionId) || !parcel) return null;

  const previous = record.eventName === "MODIFY" ? change?.OldImage : undefined;
  if (record.eventName === "MODIFY" && (previous?.pk?.S !== pk || previous.sk?.S !== current.sk?.S)) return null;

  if (current.sk?.S === `REPORT#${parcelId}`) {
    const reported = Date.parse(current.reportedAt?.S ?? "");
    const standingWater = current.standingWater?.BOOL;
    const recentHeavyRain = current.recentHeavyRain?.BOOL;
    const drainageLimited = current.drainageLimited?.BOOL;
    if (!Number.isFinite(reported) || (previous && reported <= Date.parse(previous.reportedAt?.S ?? "")) ||
      typeof standingWater !== "boolean" || typeof recentHeavyRain !== "boolean" ||
      typeof drainageLimited !== "boolean") return null;

    const { priority, reasons } = calculatePriority({ standingWater, recentHeavyRain, drainageLimited });
    return {
      kind: "REPORT", sessionId, parcelId, createdAt: new Date(reported).toISOString(),
      summary: `Reporte de campo de ${parcel.name}. Prioridad ${priority.toLowerCase()}. Señales reportadas (${reasons.map(reason => reasonLabels[reason]).join(", ")})`,
    };
  }

  const created = Date.parse(current.createdAt?.S ?? "");
  if (current.sk?.S !== `PARCEL#${parcelId}` || current.status?.S !== "PROGRAMADA" || !Number.isFinite(created)) return null;
  if (previous?.status?.S === "PROGRAMADA") {
    const previousExpiration = Number(previous.expiresAt?.N);
    if (Date.parse(previous.createdAt?.S ?? "") === created ||
      !Number.isInteger(previousExpiration) || previousExpiration > Math.floor(created / 1000)) return null;
  }
  return {
    kind: "INSPECTION", sessionId, parcelId, createdAt: new Date(created).toISOString(),
    summary: `Inspección programada para ${parcel.name}`,
  };
}

function deliveryKey(notice: Notice, phoneNumber: string): string {
  const source = JSON.stringify([notice.sessionId, notice.parcelId, notice.createdAt, phoneNumber]);
  return `${notice.kind}#${createHash("sha256").update(source).digest("hex")}`;
}

function retryFrom(record: DynamoDBRecord): DynamoDBBatchResponse {
  const sequence = record.dynamodb?.SequenceNumber;
  if (!sequence) throw new Error("DynamoDB stream record is missing its sequence number");
  return { batchItemFailures: [{ itemIdentifier: sequence }] };
}

export function createWhatsAppHandler(deps: WhatsAppDependencies) {
  return async (event: DynamoDBStreamEvent): Promise<DynamoDBBatchResponse> => {
    let target: WhatsAppTarget | null | undefined;
    let sender: WhatsAppSender | undefined;

    for (const record of event.Records) {
      const notice = noticeFrom(record, deps.now());
      if (!notice) continue;
      try {
        if (target === undefined) target = await deps.loadTarget();
      } catch {
        deps.log("RECIPIENT_CONFIG_RETRY");
        return retryFrom(record);
      }
      if (!target?.sessionIds.includes(notice.sessionId)) continue;

      try {
        sender ??= await deps.loadSender();
      } catch {
        deps.log("SENDER_CONFIG_RETRY");
        return retryFrom(record);
      }

      let retry = false;
      for (const phoneNumber of target.phoneNumbers) {
        const key = deliveryKey(notice, phoneNumber);
        try {
          if (!await deps.claimDelivery(key, deps.now())) continue;
          const result = await sender(phoneNumber, notice.summary);
          deps.log(result.status, key);
          if (result.status === "THROTTLED") {
            // The provider rejected this attempt, so only this recipient can retry.
            await deps.releaseDelivery(key);
            retry = true;
          } else {
            await deps.saveOutcome(key, result);
          }
        } catch {
          // A persisted claim survives ambiguous failures and keeps retries from duplicating the message.
          deps.log("STREAM_RETRY", key);
          retry = true;
        }
      }
      if (retry) return retryFrom(record);
    }
    return { batchItemFailures: [] };
  };
}

export const handler = createWhatsAppHandler({
  loadTarget,
  loadSender,
  claimDelivery,
  saveOutcome,
  releaseDelivery,
  now: Date.now,
  log(event, key) { console.info(JSON.stringify({ operation: "whatsapp_notification", status: event, delivery: key })); },
});
