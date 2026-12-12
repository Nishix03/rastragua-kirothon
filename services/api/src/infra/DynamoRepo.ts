import {
  DynamoDBClient,
  ConditionalCheckFailedException,
} from "@aws-sdk/client-dynamodb";
import {
  DynamoDBDocumentClient,
  QueryCommand,
  PutCommand,
  GetCommand,
} from "@aws-sdk/lib-dynamodb";
import type { FieldReport, Inspection, InspectionRepository, ReportDetails, ReportInput, ReportRepository } from "../domain/types";

const TTL_SECONDS = 24 * 60 * 60; // 24 h

/**
 * Repositorio DynamoDB.
 * Tabla con pk=SESSION#<uuid>, sk=PARCEL#<id>, expiresAt en segundos Unix.
 * TTL de DynamoDB activa el borrado asíncrono sobre `expiresAt`.
 */
export class DynamoRepo implements InspectionRepository, ReportRepository {
  private doc: DynamoDBDocumentClient;
  private table: string;

  constructor(table: string, client?: DynamoDBClient) {
    const base = client ?? new DynamoDBClient({});
    this.doc = DynamoDBDocumentClient.from(base, {
      marshallOptions: { removeUndefinedValues: true },
    });
    this.table = table;
  }

  async listBySession(sessionId: string): Promise<Inspection[]> {
    const now = Math.floor(Date.now() / 1000);
    const pk = `SESSION#${sessionId}`;

    let lastKey: Record<string, unknown> | undefined;
    const items: Inspection[] = [];

    do {
      const result = await this.doc.send(
        new QueryCommand({
          TableName: this.table,
          // Solo inspecciones: los reportes de campo comparten la partición con sk REPORT#.
          KeyConditionExpression: "pk = :pk AND begins_with(sk, :prefix)",
          ExpressionAttributeValues: { ":pk": pk, ":prefix": "PARCEL#" },
          ConsistentRead: true,
          ExclusiveStartKey: lastKey,
        })
      );

      for (const item of result.Items ?? []) {
        // Filtra vencidos que DynamoDB todavía no eliminó
        if ((item["expiresAt"] as number) > now) {
          items.push({
            parcelId: item["parcelId"] as string,
            status: "PROGRAMADA",
            createdAt: item["createdAt"] as string,
          });
        }
      }

      lastKey = result.LastEvaluatedKey as Record<string, unknown> | undefined;
    } while (lastKey !== undefined);

    return items;
  }

  async upsert(
    sessionId: string,
    parcelId: string
  ): Promise<{ inspection: Inspection; created: boolean }> {
    const pk = `SESSION#${sessionId}`;
    const sk = `PARCEL#${parcelId}`;
    // TTL puede borrar el ganador entre una colisión y su lectura.
    for (let attempt = 0; attempt < 3; attempt++) {
      const now = Date.now();
      const nowSeconds = Math.floor(now / 1000);
      const createdAt = new Date(now).toISOString();
      try {
        await this.doc.send(new PutCommand({
          TableName: this.table,
          Item: {
            pk, sk, parcelId, status: "PROGRAMADA", createdAt,
            expiresAt: nowSeconds + TTL_SECONDS,
          },
          ConditionExpression: "attribute_not_exists(pk) OR expiresAt <= :now",
          ExpressionAttributeValues: { ":now": nowSeconds },
        }));

        return { inspection: { parcelId, status: "PROGRAMADA", createdAt }, created: true };
      } catch (err) {
        if (!(err instanceof ConditionalCheckFailedException)) throw err;
      }

      const { Item: item } = await this.doc.send(new GetCommand({
        TableName: this.table,
        Key: { pk, sk },
        ConsistentRead: true,
      }));
      const checkedAt = Math.floor(Date.now() / 1000);
      if (item && typeof item.expiresAt === "number" && item.expiresAt > checkedAt) {
        return {
          inspection: { parcelId, status: "PROGRAMADA", createdAt: item.createdAt as string },
          created: false,
        };
      }
    }

    throw new Error("No se pudo resolver la escritura concurrente de inspección");
  }

  async listReports(sessionId: string): Promise<FieldReport[]> {
    const now = Math.floor(Date.now() / 1000);
    let lastKey: Record<string, unknown> | undefined;
    const reports: FieldReport[] = [];
    do {
      const result = await this.doc.send(
        new QueryCommand({
          TableName: this.table,
          KeyConditionExpression: "pk = :pk AND begins_with(sk, :prefix)",
          ExpressionAttributeValues: { ":pk": `SESSION#${sessionId}`, ":prefix": "REPORT#" },
          ConsistentRead: true,
          ExclusiveStartKey: lastKey,
        })
      );
      for (const item of result.Items ?? []) {
        if ((item["expiresAt"] as number) > now) {
          const report: FieldReport = {
            parcelId: item["parcelId"] as string,
            observations: {
              standingWater: item["standingWater"] === true,
              recentHeavyRain: item["recentHeavyRain"] === true,
              drainageLimited: item["drainageLimited"] === true,
            },
            reportedAt: item["reportedAt"] as string,
          };
          if (typeof item["waterDays"] === "string" && typeof item["drainage"] === "string" && typeof item["affected"] === "string") {
            report.details = {
              waterDays: item["waterDays"] as ReportDetails["waterDays"],
              drainage: item["drainage"] as ReportDetails["drainage"],
              affected: item["affected"] as ReportDetails["affected"],
            };
          }
          if (typeof item["reporterName"] === "string" && typeof item["reporterId"] === "string") {
            report.reporter = { name: item["reporterName"], id: item["reporterId"] };
          }
          reports.push(report);
        }
      }
      lastKey = result.LastEvaluatedKey as Record<string, unknown> | undefined;
    } while (lastKey !== undefined);
    return reports;
  }

  async saveReport(sessionId: string, parcelId: string, input: ReportInput): Promise<FieldReport> {
    const now = Date.now();
    const reportedAt = new Date(now).toISOString();
    await this.doc.send(new PutCommand({
      TableName: this.table,
      Item: {
        pk: `SESSION#${sessionId}`,
        sk: `REPORT#${parcelId}`,
        parcelId,
        ...input.observations,
        ...(input.details ?? {}),
        ...(input.reporter ? { reporterName: input.reporter.name, reporterId: input.reporter.id } : {}),
        reportedAt,
        expiresAt: Math.floor(now / 1000) + TTL_SECONDS,
      },
    }));
    const report: FieldReport = { parcelId, observations: { ...input.observations }, reportedAt };
    if (input.reporter) report.reporter = { ...input.reporter };
    if (input.details) report.details = { ...input.details };
    return report;
  }
}
