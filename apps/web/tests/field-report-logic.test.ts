import { beforeEach, describe, expect, it } from 'vitest';
import {
  adviceFor, flushOutbox, padronCsv, queueReport, readOutbox, reportCode, shareText, toReportInput, EMPTY_ANSWERS,
} from '../src/features/parcels/field-report';
import { ApiError, type FieldReport, type Parcel } from '../src/lib/types';

beforeEach(() => localStorage.clear());

const ids = (input: Parameters<typeof adviceFor>[1], crop = 'Hortalizas') => adviceFor(crop, input).map(a => a.id);

describe('respuestas → contrato', () => {
  it('deriva los booleanos del detalle de forma coherente', () => {
    expect(toReportInput({ water: 'none', affected: 'none', rain: 'no', drainage: 'ok' })).toEqual({
      observations: { standingWater: false, recentHeavyRain: false, drainageLimited: false },
      details: { waterDays: 'none', drainage: 'ok', affected: 'none' },
    });
    expect(toReportInput({ water: 'lt1', affected: 'lt50', rain: 'yes', drainage: 'slow' }).observations)
      .toEqual({ standingWater: true, recentHeavyRain: true, drainageLimited: true });
    expect(() => toReportInput(EMPTY_ANSWERS)).toThrow();
  });
});

describe('qué hacer ahora', () => {
  it('sin señales solo recomienda prevenir', () => {
    expect(ids(toReportInput({ water: 'none', affected: 'none', rain: 'no', drainage: 'ok' }))).toEqual(['prevent']);
  });

  it('con agua prolongada pide sacar el agua, revisar el nitrógeno, avisar al seguro y vigilar plagas', () => {
    expect(ids(toReportInput({ water: 'gt2', affected: 'gte50', rain: 'yes', drainage: 'ok' })))
      .toEqual(['drain', 'nitrogen', 'sac', 'pests']);
  });

  it('agrega el consejo del maíz joven solo para maíz con agua', () => {
    const input = toReportInput({ water: 'lt1', affected: 'lt50', rain: 'no', drainage: 'slow' });
    expect(ids(input, 'Maíz')).toEqual(['drain', 'maize', 'canal', 'sac', 'pests']);
    expect(ids(input, 'Camote')).not.toContain('maize');
  });

  it('cada consejo cita una fuente con URL https', () => {
    for (const a of adviceFor('Maíz', toReportInput({ water: 'gt2', affected: 'almostAll', rain: 'yes', drainage: 'broken' }))) {
      expect(a.source.url).toMatch(/^https:\/\//);
      expect(a.source.label.length).toBeGreaterThan(5);
    }
  });
});

const report: FieldReport = {
  parcelId: 'p03', observations: { standingWater: true, recentHeavyRain: true, drainageLimited: true },
  details: { waterDays: 'gt2', drainage: 'broken', affected: 'almostAll' },
  reportedAt: '2026-12-11T15:28:00Z', priority: 'ALTA', reasons: ['STANDING_WATER'],
};

describe('constancia y padrón', () => {
  it('genera un código corto y un texto para WhatsApp con el detalle', () => {
    expect(reportCode('Parcela 03', report.reportedAt)).toMatch(/^P03-\d{4}$/);
    const text = shareText({ name: 'Parcela 03', crop: 'Camote' }, report);
    expect(text).toContain('Parcela 03 (Camote)');
    expect(text).toContain('agua hace más de 2 días · casi toda afectada · canal o dren desbordado o roto');
    expect(text).toContain('Prioridad alta');
    expect(text).toContain('Agencia Agraria');
  });

  it('el padrón solo lista parcelas reportadas y neutraliza fórmulas', () => {
    const parcels: Parcel[] = [
      { id: 'p03', name: '=HYPERLINK("x")', crop: 'Camote, morado', observations: report.observations, priority: 'ALTA', reasons: [], reportedAt: report.reportedAt, details: report.details },
      { id: 'p02', name: 'Parcela 02', crop: 'Hortalizas', observations: { standingWater: false, recentHeavyRain: true, drainageLimited: false }, priority: 'MEDIA', reasons: [] },
    ];
    const [header, row, ...rest] = padronCsv(parcels).split('\r\n');
    expect(header).toBe('parcela,cultivo,prioridad,agua_acumulada,parte_afectada,canal_o_dren,lluvia_fuerte,reportado_en');
    expect(rest).toEqual([]);
    expect(row.startsWith(`"'=HYPERLINK(""x"")"`)).toBe(true);
    expect(row).toContain('"Camote, morado"');
    expect(row).toContain('agua hace más de 2 días');
  });
});

describe('reportes sin señal', () => {
  const item = (parcelId: string, savedAt: string) => ({
    sessionId: '12345678-1234-4123-8123-123456789012', parcelId, savedAt,
    input: { observations: report.observations, details: report.details },
  });

  it('el último reporte de una parcela reemplaza al pendiente anterior', () => {
    queueReport(localStorage, item('p03', '1'));
    queueReport(localStorage, item('p03', '2'));
    expect(readOutbox(localStorage).map(i => i.savedAt)).toEqual(['2']);
  });

  it('envía los pendientes, conserva los que fallan por red y descarta los rechazados por la API', async () => {
    queueReport(localStorage, item('p01', 'a'));
    queueReport(localStorage, item('p02', 'b'));
    queueReport(localStorage, item('p03', 'c'));
    const result = await flushOutbox(localStorage, async i => {
      if (i.parcelId === 'p01') return report;
      if (i.parcelId === 'p02') throw new ApiError('NETWORK', 'sin red');
      throw new ApiError('INVALID_REPORT', 'rechazado', 400);
    });
    expect(result.sent.map(s => s.item.parcelId)).toEqual(['p01']);
    expect(result.pending).toBe(1);
    expect(readOutbox(localStorage).map(i => i.parcelId)).toEqual(['p02']);
  });

  it('ignora datos corruptos en el almacenamiento', () => {
    localStorage.setItem('rastragua.reportOutbox', '{no es json');
    expect(readOutbox(localStorage)).toEqual([]);
  });
});
