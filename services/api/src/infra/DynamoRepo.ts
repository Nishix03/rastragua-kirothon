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
import type { Inspection, InspectionRepository } from "../domain/types";

const TTL_SECONDS = 24 * 60 * 60; // 24 h

/**
 * Repositorio DynamoDB.
 * Tabla con pk=SESSION#<uuid>, sk=PARCEL#<id>, expiresAt en segundos Unix.
 * TTL de DynamoDB activa el borrado asíncrono sobre `expiresAt`.
 */
export class DynamoRepo implements InspectionRepository {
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
          KeyConditionExpression: "pk = :pk",
          ExpressionAttributeValues: { ":pk": pk },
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
    const nowSeconds = Math.floor(Date.now() / 1000);
    const expiresAt = nowSeconds + TTL_SECONDS;
    const createdAt = new Date().toISOString();

    try {
      // Escritura condicional: crea solo si no existe o está vencida
      await this.doc.send(
        new PutCommand({
          TableName: this.table,
          Item: { pk, sk, parcelId, status: "PROGRAMADA", createdAt, expiresAt },
          ConditionExpression:
            "attribute_not_exists(pk) OR expiresAt <= :now",
          ExpressionAttributeValues: { ":now": nowSeconds },
        })
      );

      return {
        inspection: { parcelId, status: "PROGRAMADA", createdAt },
        created: true,
      };
    } catch (err) {
      if (err instanceof ConditionalCheckFailedException) {
        // Colisión: el registro ya existe y está activo — lee el ganador
        const existing = await this.doc.send(
          new GetCommand({
            TableName: this.table,
            Key: { pk, sk },
            ConsistentRead: true,
          })
        );

        const item = existing.Item;
        if (!item) {
          // Carrera extremadamente rara: el item desapareció entre el Put y el Get
          // Reintenta recursivamente una vez
          return this.upsert(sessionId, parcelId);
        }

        return {
          inspection: {
            parcelId: item["parcelId"] as string,
            status: "PROGRAMADA",
            createdAt: item["createdAt"] as string,
          },
          created: false,
        };
      }
      throw err;
    }
  }
}
