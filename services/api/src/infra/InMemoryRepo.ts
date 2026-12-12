import type { FieldReport, Inspection, InspectionRepository, ReportInput, ReportRepository } from "../domain/types";

const TTL_MS = 24 * 60 * 60 * 1000; // 24 h

interface StoredInspection extends Inspection {
  expiresAt: number; // ms epoch
}

/**
 * Repositorio en memoria.
 * Usado en pruebas de dominio y de contrato HTTP.
 * El comportamiento de idempotencia y vencimiento replica al de DynamoRepo.
 */
export class InMemoryRepo implements InspectionRepository, ReportRepository {
  private store = new Map<string, StoredInspection>();
  private reports = new Map<string, FieldReport & { expiresAt: number }>();

  private key(sessionId: string, parcelId: string): string {
    return `${sessionId}::${parcelId}`;
  }

  async listBySession(sessionId: string): Promise<Inspection[]> {
    const now = Date.now();
    const result: Inspection[] = [];
    for (const [key, item] of this.store.entries()) {
      if (key.startsWith(`${sessionId}::`) && item.expiresAt > now) {
        result.push({ parcelId: item.parcelId, status: item.status, createdAt: item.createdAt });
      }
    }
    return result;
  }

  async upsert(
    sessionId: string,
    parcelId: string
  ): Promise<{ inspection: Inspection; created: boolean }> {
    const now = Date.now();
    const k = this.key(sessionId, parcelId);
    const existing = this.store.get(k);

    if (existing && existing.expiresAt > now) {
      // Ya existe y está activa — devuelve sin modificar
      return {
        inspection: { parcelId: existing.parcelId, status: existing.status, createdAt: existing.createdAt },
        created: false,
      };
    }

    // Nuevo o vencido — crea
    const inspection: StoredInspection = {
      parcelId,
      status: "PROGRAMADA",
      createdAt: new Date().toISOString(),
      expiresAt: now + TTL_MS,
    };
    this.store.set(k, inspection);
    return {
      inspection: { parcelId: inspection.parcelId, status: inspection.status, createdAt: inspection.createdAt },
      created: true,
    };
  }

  async listReports(sessionId: string): Promise<FieldReport[]> {
    const now = Date.now();
    const result: FieldReport[] = [];
    for (const [key, item] of this.reports.entries()) {
      if (key.startsWith(`${sessionId}::`) && item.expiresAt > now) {
        const report: FieldReport = { parcelId: item.parcelId, observations: { ...item.observations }, reportedAt: item.reportedAt };
        if (item.reporter) report.reporter = { ...item.reporter };
        if (item.details) report.details = { ...item.details };
        result.push(report);
      }
    }
    return result;
  }

  async saveReport(sessionId: string, parcelId: string, input: ReportInput): Promise<FieldReport> {
    const now = Date.now();
    const report: FieldReport = { parcelId, observations: { ...input.observations }, reportedAt: new Date(now).toISOString() };
    if (input.reporter) report.reporter = { ...input.reporter };
    if (input.details) report.details = { ...input.details };
    this.reports.set(this.key(sessionId, parcelId), { ...report, expiresAt: now + TTL_MS });
    return { ...report, observations: { ...report.observations }, ...(report.details ? { details: { ...report.details } } : {}) };
  }

  /** Solo para tests: fuerza el vencimiento de un registro */
  expireForTest(sessionId: string, parcelId: string): void {
    const k = this.key(sessionId, parcelId);
    const item = this.store.get(k);
    if (item) {
      item.expiresAt = Date.now() - 1;
    }
  }
}
