import type { AffectedShare, DrainageState, FieldReport, Observations, Parcel, ReportDetails, ReportInput, WaterDays } from '../../lib/types';
import { priorityLabel } from './copy';

// ─── Preguntas del agricultor ──────────────────────────────────────────────
// Una pregunta por pantalla y un toque por respuesta. La duración del agua va
// primero porque es lo que más explica la pérdida del cultivo.

export interface Choice<T extends string> { value: T; label: string; hint?: string; tone: 'ok' | 'warn' | 'bad' }
export interface Question<T extends string> { id: 'water' | 'affected' | 'rain' | 'drainage'; title: string; hint: string; choices: Choice<T>[] }

export const WATER_QUESTION: Question<WaterDays> = {
  id: 'water',
  title: '¿Hay agua acumulada en tu parcela?',
  hint: 'Charcos o suelo anegado que no se retira entre los surcos.',
  choices: [
    { value: 'none', label: 'No hay agua', tone: 'ok' },
    { value: 'lt1', label: 'Sí, desde hoy', hint: 'Menos de un día', tone: 'warn' },
    { value: '1to2', label: 'Sí, hace 1 o 2 días', tone: 'bad' },
    { value: 'gt2', label: 'Sí, hace más de 2 días', tone: 'bad' },
  ],
};
export const AFFECTED_QUESTION: Question<AffectedShare> = {
  id: 'affected',
  title: '¿Qué parte de tu parcela está afectada?',
  hint: 'Con agua, plantas caídas o tierra arrastrada.',
  choices: [
    { value: 'none', label: 'Nada', tone: 'ok' },
    { value: 'lt50', label: 'Menos de la mitad', tone: 'warn' },
    { value: 'gte50', label: 'La mitad o más', tone: 'bad' },
    { value: 'almostAll', label: 'Casi toda', tone: 'bad' },
  ],
};
export const RAIN_QUESTION: Question<'yes' | 'no'> = {
  id: 'rain',
  title: '¿Llovió fuerte en los últimos días?',
  hint: 'Sobre tu parcela o muy cerca.',
  choices: [
    { value: 'yes', label: 'Sí, llovió fuerte', tone: 'warn' },
    { value: 'no', label: 'No', tone: 'ok' },
  ],
};
export const DRAINAGE_QUESTION: Question<DrainageState> = {
  id: 'drainage',
  title: '¿El canal o el dren saca el agua?',
  hint: 'El que recibe el agua de tu parcela.',
  choices: [
    { value: 'ok', label: 'Sí, funciona', tone: 'ok' },
    { value: 'slow', label: 'Está tapado o lento', tone: 'warn' },
    { value: 'broken', label: 'Se desbordó o se rompió', tone: 'bad' },
  ],
};

export interface Answers { water: WaterDays | null; affected: AffectedShare | null; rain: 'yes' | 'no' | null; drainage: DrainageState | null }
export const EMPTY_ANSWERS: Answers = { water: null, affected: null, rain: null, drainage: null };

export function isComplete(a: Answers): a is { water: WaterDays; affected: AffectedShare; rain: 'yes' | 'no'; drainage: DrainageState } {
  return a.water !== null && a.affected !== null && a.rain !== null && a.drainage !== null;
}

/** Convierte las respuestas en el cuerpo del contrato: los tres booleanos y el detalle coherente. */
export function toReportInput(a: Answers): ReportInput {
  if (!isComplete(a)) throw new Error('Faltan respuestas');
  const details: ReportDetails = { waterDays: a.water, drainage: a.drainage, affected: a.affected };
  const observations: Observations = {
    standingWater: a.water !== 'none',
    recentHeavyRain: a.rain === 'yes',
    drainageLimited: a.drainage !== 'ok',
  };
  return { observations, details };
}

// ─── Textos del detalle (consola, constancia y padrón) ─────────────────────

export const waterText: Record<WaterDays, string> = { none: 'sin agua acumulada', lt1: 'agua desde hoy', '1to2': 'agua hace 1 o 2 días', gt2: 'agua hace más de 2 días' };
export const affectedText: Record<AffectedShare, string> = { none: 'nada afectado', lt50: 'menos de la mitad afectada', gte50: 'la mitad o más afectada', almostAll: 'casi toda afectada' };
export const drainageText: Record<DrainageState, string> = { ok: 'canal o dren funciona', slow: 'canal o dren tapado o lento', broken: 'canal o dren desbordado o roto' };

/** «agua hace más de 2 días · casi toda afectada · canal o dren desbordado o roto». */
export function describeDetails(d: ReportDetails): string {
  return [waterText[d.waterDays], affectedText[d.affected], drainageText[d.drainage]].join(' · ');
}

// ─── Qué hacer ahora ───────────────────────────────────────────────────────
// Consejos generales con su fuente. No reemplazan la visita del técnico.

export interface Source { label: string; url: string }
export interface Advice { id: string; title: string; text: string; source: Source }

const SOURCES = {
  waterlogging: { label: 'Pioneer · anegamiento en maíz (Ren 2016, Kaur 2017 y 2020, Dill 2020)', url: 'https://www.pioneer.com/ar/articulos/Anegamiento-temprano-en-el-cultivo-de-maiz.html' },
  sac: { label: 'MIDAGRI · Seguro Agrícola Catastrófico', url: 'https://www.gob.pe/institucion/midagri/campa%C3%B1as/19256-seguro-agrario-catastrofico-sac' },
  rains: { label: 'MIDAGRI · recomendaciones ante lluvias intensas', url: 'https://www.gob.pe/institucion/midagri/noticias/78567-minagri-brinda-recomendaciones-para-prevenir-danos-en-cultivos-por-lluvias-intensas' },
} satisfies Record<string, Source>;

export function adviceFor(crop: string, input: ReportInput): Advice[] {
  const d = input.details;
  const o = input.observations;
  const water = d?.waterDays ?? (o.standingWater ? '1to2' : 'none');
  const longWater = water === '1to2' || water === 'gt2';
  const damaged = water !== 'none' || (d ? d.affected !== 'none' || d.drainage === 'broken' : o.drainageLimited);
  const tips: Advice[] = [];

  if (water !== 'none') {
    tips.push({
      id: 'drain',
      title: longWater ? 'Saca el agua hoy mismo' : 'Dale salida al agua cuanto antes',
      text: 'Abre zanjas o surcos de desagüe hacia el dren más cercano. En un suelo saturado el oxígeno se acaba entre 24 y 48 horas y las raíces empiezan a dañarse.',
      source: SOURCES.waterlogging,
    });
  }
  if (water !== 'none' && /ma[ií]z/i.test(crop)) {
    tips.push({
      id: 'maize',
      title: 'El maíz joven es el más sensible',
      text: 'Con menos de unas seis hojas, el maíz suele resistir de 1 a 4 días anegado. Si el agua sigue, avisa al técnico para que revise las plantas.',
      source: SOURCES.waterlogging,
    });
  }
  if (longWater) {
    tips.push({
      id: 'nitrogen',
      title: 'Pregunta por el abono cuando baje el agua',
      text: 'El agua estancada lava y pierde el nitrógeno del suelo. Consulta a tu técnico si conviene reponerlo cuando la parcela se seque.',
      source: SOURCES.waterlogging,
    });
  }
  if (d ? d.drainage !== 'ok' : o.drainageLimited) {
    tips.push({
      id: 'canal',
      title: 'Coordina la limpieza del canal o dren',
      text: 'Retira basura y maleza que frenan el agua y avisa a tu junta de usuarios para limpiar el tramo completo.',
      source: SOURCES.rains,
    });
  }
  if (damaged) {
    tips.push({
      id: 'sac',
      title: 'Avisa a tu Agencia Agraria para el seguro',
      text: 'El Seguro Agrícola Catastrófico es gratuito y se activa cuando el productor avisa a la Agencia u Oficina Agraria, en persona o por teléfono. Luego un ajustador evalúa la parcela.',
      source: SOURCES.sac,
    });
  }
  if (o.recentHeavyRain || water !== 'none') {
    tips.push({
      id: 'pests',
      title: 'Vigila plagas y enfermedades',
      text: 'Después de lluvias intensas suelen aparecer plagas y enfermedades. Si ves daños nuevos, pide asistencia técnica a tu agencia agraria o municipio.',
      source: SOURCES.rains,
    });
  }
  if (!tips.length) {
    tips.push({
      id: 'prevent',
      title: 'Por ahora tu parcela está bien',
      text: 'Mantén limpias las acequias y el dren antes de la próxima lluvia. Si algo cambia, vuelve a reportar.',
      source: SOURCES.rains,
    });
  }
  return tips;
}

// ─── Constancia para compartir ─────────────────────────────────────────────

const dateFormat = new Intl.DateTimeFormat('es-PE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** Código corto para citar el reporte: parcela y hora («P03-1528»). */
export function reportCode(parcelName: string, reportedAt: string): string {
  const digits = parcelName.match(/(\d+)\s*$/)?.[1] ?? '00';
  const time = new Date(reportedAt);
  const hhmm = Number.isNaN(time.getTime()) ? '0000'
    : `${String(time.getHours()).padStart(2, '0')}${String(time.getMinutes()).padStart(2, '0')}`;
  return `P${digits.padStart(2, '0')}-${hhmm}`;
}

export function shareText(parcel: Pick<Parcel, 'name' | 'crop'>, report: FieldReport): string {
  const date = Number.isNaN(Date.parse(report.reportedAt)) ? '' : dateFormat.format(new Date(report.reportedAt));
  const lines = [
    `Reporte de campo Rastragua ${reportCode(parcel.name, report.reportedAt)}`,
    `${parcel.name} (${parcel.crop}) · ${date}`,
    report.details ? describeDetails(report.details) : null,
    `Lluvia fuerte reciente: ${report.observations.recentHeavyRain ? 'sí' : 'no'}`,
    `${priorityLabel[report.priority]} para la inspección`,
    'Si hubo daño, avisa a la Agencia Agraria para el Seguro Agrícola Catastrófico.',
  ];
  return lines.filter(Boolean).join('\n');
}

export function whatsappUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

// ─── Padrón preliminar para la Agencia Agraria (CSV) ───────────────────────

function csvCell(value: string): string {
  // Evita que una hoja de cálculo interprete el texto como fórmula.
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",;\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function padronCsv(parcels: Parcel[]): string {
  const header = ['parcela', 'cultivo', 'prioridad', 'agua_acumulada', 'parte_afectada', 'canal_o_dren', 'lluvia_fuerte', 'reportado_en'];
  const rows = parcels.filter(p => p.reportedAt).map(p => [
    p.name,
    p.crop,
    priorityLabel[p.priority],
    p.details ? waterText[p.details.waterDays] : p.observations.standingWater ? 'sí' : 'no',
    p.details ? affectedText[p.details.affected] : 'sin dato',
    p.details ? drainageText[p.details.drainage] : p.observations.drainageLimited ? 'limitado' : 'funciona',
    p.observations.recentHeavyRain ? 'sí' : 'no',
    p.reportedAt ?? '',
  ]);
  return [header, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n');
}

// ─── Reportes sin señal ────────────────────────────────────────────────────
// En el campo la señal se corta. El reporte se guarda en el celular y se envía
// solo cuando vuelve la conexión.

export interface PendingReport { sessionId: string; parcelId: string; input: ReportInput; savedAt: string }
export const OUTBOX_KEY = 'rastragua.reportOutbox';

export function readOutbox(storage: Storage): PendingReport[] {
  try {
    const data: unknown = JSON.parse(storage.getItem(OUTBOX_KEY) ?? '[]');
    return Array.isArray(data) ? data.filter((item): item is PendingReport =>
      typeof item === 'object' && item !== null && typeof item.sessionId === 'string'
      && typeof item.parcelId === 'string' && typeof item.input === 'object' && item.input !== null) : [];
  } catch { return []; }
}

/** Guarda o reemplaza el pendiente de esa parcela: el último reporte manda. */
export function queueReport(storage: Storage, item: PendingReport): void {
  const rest = readOutbox(storage).filter(p => !(p.sessionId === item.sessionId && p.parcelId === item.parcelId));
  storage.setItem(OUTBOX_KEY, JSON.stringify([...rest, item]));
}

/** Envía los pendientes; conserva los que vuelven a fallar por red. */
export async function flushOutbox(
  storage: Storage,
  send: (item: PendingReport) => Promise<FieldReport>,
): Promise<{ sent: Array<{ item: PendingReport; report: FieldReport }>; pending: number }> {
  const sent: Array<{ item: PendingReport; report: FieldReport }> = [];
  const done = new Set<PendingReport['savedAt']>();
  for (const item of readOutbox(storage)) {
    try { sent.push({ item, report: await send(item) }); done.add(item.savedAt); }
    catch (error) {
      // Solo se reintenta si no hubo respuesta; un rechazo de la API no se repite.
      if ((error as { code?: string })?.code !== 'NETWORK') done.add(item.savedAt);
    }
  }
  // Se relee para no perder un reporte guardado mientras se enviaban los anteriores.
  const keep = readOutbox(storage).filter(item => !done.has(item.savedAt));
  storage.setItem(OUTBOX_KEY, JSON.stringify(keep));
  return { sent, pending: keep.length };
}
