import scenario from '@contracts/scenario.example.json';
import { describe, expect, it } from 'vitest';
import { findParcels, normalize, respond, suggestionsFor, type Block } from '../src/features/assistant/engine';
import type { ConsoleSnapshot } from '../src/features/assistant/types';
import type { Parcel } from '../src/lib/types';

const parcels = scenario.parcels as Parcel[];
const snap = (over: Partial<ConsoleSnapshot> = {}): ConsoleSnapshot => ({
  mode: 'fixture', scenarioName: scenario.name, parcels, selectedId: 'p01', scheduledIds: [],
  layers: { water: true, rain: true, drainage: true }, pending: false, ...over,
});
const textOf = (blocks: Block[]) => blocks.map(b => b.type === 'text' ? b.text : b.type === 'limit' ? `${b.title} ${b.text}` : b.type === 'trace' ? `${b.trace.from} ${b.trace.items.join(' ')} ${b.trace.to} ${b.trace.quote ?? ''}` : b.type === 'definition' ? `${b.term} ${b.text}` : '').join(' ');

describe('normalize y referencias', () => {
  it('quita tildes, mayúsculas y signos', () => {
    expect(normalize('¿Por qué P01 es ALTA?')).toBe('por que p01 es alta');
  });
  it('reconoce P01, «parcela 2», «la 3» por cultivo y el id', () => {
    expect(findParcels('compara p01 y la parcela 2', parcels).map(p => p.id)).toEqual(['p01', 'p02']);
    expect(findParcels('la de camote', parcels).map(p => p.id)).toEqual(['p03']);
    expect(findParcels('P 1 vs maíz', parcels).map(p => p.id)).toEqual(['p01']);
  });
});

describe('preguntas', () => {
  it.each(['¿Qué parcela reviso primero?', 'que parcela reviso primero', '¿Cuál es la más urgente?', 'por donde empiezo'])('«%s» → la primera de la cola', q => {
    const r = respond(q, snap());
    expect(r.intent).toBe('first');
    expect(textOf(r.blocks)).toContain('Parcela 01');
    expect(r.blocks.some(b => b.type === 'ranking')).toBe(true);
    expect(r.blocks.some(b => b.type === 'trace')).toBe(true);
  });

  it('si la primera ya está programada, señala la siguiente pendiente', () => {
    const r = respond('¿Qué parcela reviso primero?', snap({ scheduledIds: ['p01'] }));
    expect(textOf(r.blocks)).toMatch(/siguiente sin programar es Parcela 02/);
  });

  it.each(['¿Por qué P01 es alta?', 'por que p01 es alta', 'Explícame la parcela 1', '¿por qué la de maíz?'])('«%s» → explica con rastro y regla del contrato', q => {
    const r = respond(q, snap());
    expect(r.intent).toBe('why');
    const trace = r.blocks.find(b => b.type === 'trace');
    expect(trace && trace.type === 'trace' && trace.trace).toMatchObject({
      from: 'las observaciones de P01', items: ['agua acumulada', 'lluvia fuerte reciente', 'drenaje limitado'], to: 'regla ALTA del contrato',
    });
  });

  it('explica una parcela baja sin señales', () => {
    const r = respond('¿Por qué P03 es baja?', snap());
    expect(textOf(r.blocks)).toMatch(/no tiene ninguna señal activa/);
    expect(textOf(r.blocks)).toMatch(/BAJA cuando todas las observaciones son falsas/);
  });

  it.each(['Compara P01 y P02', 'compara p01 con p02', 'diferencia entre la parcela 2 y la 1', 'P02 vs P01'])('«%s» → comparación ordenada por la cola', q => {
    const r = respond(q, snap());
    expect(r.intent).toBe('compare');
    const cmp = r.blocks.find(b => b.type === 'compare');
    expect(cmp).toMatchObject({ a: 'p01', b: 'p02' });
    expect(textOf(r.blocks)).toMatch(/P01 va antes en la cola: prioridad alta frente a media/);
    expect(textOf(r.blocks)).toMatch(/agua acumulada y drenaje limitado solo en P01/);
  });

  it.each(['¿Qué significa drenaje limitado?', 'que es drenaje limitado', 'define drenaje'])('«%s» → definición de la señal C', q => {
    const r = respond(q, snap());
    expect(r.intent).toBe('define');
    expect(r.blocks[0]).toMatchObject({ type: 'definition', code: 'C' });
  });

  it('define agua acumulada y lluvia fuerte', () => {
    expect(respond('¿Qué significa agua acumulada?', snap()).blocks[0]).toMatchObject({ code: 'A' });
    expect(respond('que quiere decir lluvia fuerte reciente', snap()).blocks[0]).toMatchObject({ code: 'B' });
  });

  it.each(['¿Cuántas inspecciones llevo?', 'cuantas programadas tengo', '¿cuántas faltan?'])('«%s» → recuento de la sesión', q => {
    const r = respond(q, snap({ scheduledIds: ['p01'] }));
    expect(r.intent).toBe('count');
    expect(textOf(r.blocks)).toMatch(/Llevas 1 inspección programada de 3 parcelas/);
    expect(textOf(r.blocks)).toMatch(/Pendientes: P02 y P03/);
  });

  it.each(['¿Qué es un escenario simulado?', '¿Son datos reales?', 'esto es ficticio?'])('«%s» → explica la simulación', q => {
    const r = respond(q, snap());
    expect(r.intent).toBe('simulated');
    expect(textOf(r.blocks)).toMatch(/ficticio/);
  });

  it.each(['¿Cómo se calcula la prioridad?', 'cual es el criterio', 'reglas de prioridad'])('«%s» → cita las reglas del contrato', q => {
    const r = respond(q, snap());
    expect(r.intent).toBe('rules');
    expect(r.blocks.some(b => b.type === 'rules')).toBe(true);
    expect(textOf(r.blocks)).toMatch(/prioridad descendente y luego por id ascendente/);
  });
});

describe('procedimientos', () => {
  it.each(['Muéstrame la parcela de mayor prioridad', 'muestrame la mas urgente', 'llévame a la primera'])('«%s» → selecciona y revela', q => {
    const r = respond(q, snap({ selectedId: 'p03' }));
    expect(r.intent).toBe('show');
    expect(r.procedure).toEqual({ kind: 'show', parcelId: 'p01', target: 'detail' });
  });

  it('«muestra P02 en el plano» revela el plano', () => {
    expect(respond('muestra P02 en el plano', snap()).procedure).toEqual({ kind: 'show', parcelId: 'p02', target: 'map' });
  });

  it.each(['Programa la inspección de la parcela más urgente', 'programa la mas urgente', 'agenda la de mayor prioridad'])('«%s» → propone la primera pendiente', q => {
    const r = respond(q, snap());
    expect(r.intent).toBe('schedule');
    expect(r.procedure).toEqual({ kind: 'schedule', parcelIds: ['p01'], batch: false });
  });

  it('si la más urgente ya está programada, propone la siguiente', () => {
    const r = respond('Programa la inspección de la parcela más urgente', snap({ scheduledIds: ['p01'] }));
    expect(r.procedure).toEqual({ kind: 'schedule', parcelIds: ['p02'], batch: false });
  });

  it('no vuelve a proponer una parcela ya programada', () => {
    const r = respond('Programa P01', snap({ scheduledIds: ['p01'] }));
    expect(r.procedure).toBeUndefined();
    expect(textOf(r.blocks)).toMatch(/ya tiene la inspección programada/);
  });

  it.each([
    ['Manda a revisar 3 parcelas seguidas', ['p01', 'p02', 'p03']],
    ['Programa las dos primeras parcelas', ['p01', 'p02']],
    ['Programa las parcelas 3, 1 y 2', ['p03', 'p01', 'p02']],
    ['Agenda P02, P02 y P01', ['p02', 'p01']],
  ] as const)('%s conserva orden y cantidad', (question, parcelIds) => {
    expect(respond(question, snap()).procedure).toEqual({ kind: 'schedule', parcelIds, batch: true });
  });

  it('limita la cantidad a las pendientes y pide aclaración si hay una parcela desconocida', () => {
    expect(respond('Programa tres parcelas', snap({ scheduledIds: ['p01'] })).procedure)
      .toEqual({ kind: 'schedule', parcelIds: ['p02', 'p03'], batch: true });
    expect(respond('Programa P01 y P99', snap()).procedure).toBeUndefined();
  });

  it('«Programa todas las de prioridad alta» → lote con las altas pendientes', () => {
    const r = respond('Programa todas las de prioridad alta', snap());
    expect(r.intent).toBe('schedule-batch');
    expect(r.procedure).toEqual({ kind: 'schedule', parcelIds: ['p01'], batch: true });
    expect(respond('programa todas las altas', snap({ scheduledIds: ['p01'] })).procedure).toBeUndefined();
  });

  it('«Programa todas» incluye todas las pendientes', () => {
    expect(respond('programa todas', snap({ scheduledIds: ['p02'] })).procedure).toEqual({ kind: 'schedule', parcelIds: ['p01', 'p03'], batch: true });
  });

  it.each([
    ['Oculta la capa de lluvia', { rain: false }],
    ['quita el drenaje', { drainage: false }],
    ['Muestra solo el agua', { rain: false, drainage: false }],
    ['muestra solamente la lluvia', { water: false, drainage: false }],
  ])('«%s» → capas %o', (q, changes) => {
    const r = respond(q, snap());
    expect(r.intent).toBe('layers');
    expect(r.procedure).toEqual({ kind: 'layers', changes });
  });

  it('«Muestra todas las capas» solo cambia las ocultas', () => {
    expect(respond('Muestra todas las capas', snap({ layers: { water: true, rain: false, drainage: false } })).procedure)
      .toEqual({ kind: 'layers', changes: { rain: true, drainage: true } });
    expect(respond('Muestra todas las capas', snap()).procedure).toBeUndefined();
  });
});

describe('límites honestos', () => {
  it.each(['¿Va a llover mañana en Chiclayo?', 'qué dice el pronóstico', 'datos de SENAMHI', 'recomiéndame un fertilizante', '¿Qué temperatura hace?', 'cuándo debo cosechar'])('«%s» → fuera de alcance', q => {
    const r = respond(q, snap());
    expect(r.intent).toBe('out-of-scope');
    expect(r.blocks[0]).toMatchObject({ type: 'limit' });
    expect(r.procedure).toBeUndefined();
  });

  it('no inventa fechas de inspección', () => {
    const r = respond('¿Cuándo será la inspección?', snap());
    expect(r.intent).toBe('dates');
    expect(textOf(r.blocks)).toMatch(/no fija fechas/);
  });

  it('«¿qué parcela me recomiendas revisar?» sí es una pregunta de la consola', () => {
    expect(respond('¿Qué parcela me recomiendas revisar primero?', snap()).intent).toBe('first');
  });

  it('frases desconocidas → respuesta honesta y sugerencias', () => {
    const r = respond('cuéntame un chiste', snap());
    expect(r.intent).toBe('fallback');
    expect(r.suggestions.length).toBeGreaterThan(0);
  });

  it('sin escenario cargado no inventa parcelas', () => {
    expect(respond('¿Qué parcela reviso primero?', null).intent).toBe('no-data');
  });

  it('no usa cifras ni fechas que no estén en los datos', () => {
    const all = ['¿Qué parcela reviso primero?', '¿Por qué P01 es alta?', 'Compara P01 y P02', '¿Cuántas inspecciones llevo?', '¿Cómo se calcula la prioridad?']
      .map(q => textOf(respond(q, snap()).blocks)).join(' ');
    expect(all).not.toMatch(/\b20\d\d\b|\d+ ?(mm|%|°)/);
  });
});

describe('hora real de registro', () => {
  it('cita la hora de snapshot.inspections en el recuento, sin inventarla', () => {
    const createdAt = '2026-12-11T15:04:00Z';
    const hhmm = new Intl.DateTimeFormat('es-PE', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(createdAt));
    const r = respond('¿Cuántas inspecciones llevo?', snap({ scheduledIds: ['p01'], inspections: [{ parcelId: 'p01', createdAt }] }));
    expect(textOf(r.blocks)).toContain(`Registradas: P01 a las ${hhmm}.`);
    expect(textOf(respond('¿Cuántas inspecciones llevo?', snap({ scheduledIds: ['p01'] })).blocks)).not.toMatch(/a las/);
  });
});

describe('sugerencias contextuales', () => {
  it('cambian con la selección y las programadas', () => {
    expect(suggestionsFor(snap())).toContain('Programa la inspección de la parcela más urgente');
    const after = suggestionsFor(snap({ scheduledIds: ['p01'], selectedId: 'p02' }));
    expect(after).toContain('Programa la inspección de P02');
    expect(after).toContain('¿Por qué P02 es media?');
    expect(after).toContain('¿Cuántas inspecciones llevo?');
  });
});

it('propone únicamente las parcelas reportadas que siguen pendientes', () => {
  const prompt = 'Programa todas las parcelas reportadas';
  expect(respond(prompt, snap()).procedure).toBeUndefined();
  const current = snap({
    parcels: parcels.map(p => p.id === 'p01' ? p : { ...p, reportedAt: '2026-12-12T01:00:00Z' }),
    scheduledIds: ['p02'],
  });
  expect(suggestionsFor(current)).toContain(prompt);
  expect(respond(prompt, current).procedure).toEqual({ kind: 'schedule', parcelIds: ['p03'], batch: true });
});

it.each(['Programa P01 o P02', 'Programa las parcelas 1 o 3', 'Muestra P99', 'No abras P03', 'No ocultes la capa de lluvia', 'Nunca programes P02'])('pide aclarar sin actuar ante %s', question => {
  const result = respond(question, snap());
  expect(result.intent).toBe('clarify');
  expect(result.procedure).toBeUndefined();
});
