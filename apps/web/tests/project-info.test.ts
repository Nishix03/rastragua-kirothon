import { asksForecast } from '../../../services/api/src/surco/prediction';
import { describe, expect, it } from 'vitest';
import { projectInfo, projectReference, isExplanation } from '../../../services/api/src/surco/project-info';

import { reporterScope, reporterAnswer } from '../../../services/api/src/surco/reporters';

it('delimita los nombres por parcela y trata los reportes sin autor', () => {
  expect(reporterScope('Dime los nombres de los agricultores')).toBe('all');
  expect(reporterScope('¿Quién reportó en esta parcela?')).toBe('selected');
  expect(reporterScope('¿Quién puede reportar?')).toBeUndefined();
  expect(reporterScope('No leas los nombres de los agricultores')).toBeUndefined();
  expect(reporterAnswer('selected', [{ id: 'p02', name: 'Parcela 02', reportedAt: '2026-12-12T10:00:00Z' }], 'p02')).toContain('sin nombre');
  expect(reporterAnswer('all', [{ id: 'p02', name: 'Parcela 02' }])).toContain('no hay reportes');
});

describe('Surco ante el jurado', () => {
  const now = Date.parse('2026-12-13T04:59:00Z');
  it('usa la fecha peruana y cambia al cruzar medianoche', () => {
    expect(projectInfo('Surco, ¿qué hora es?', now)).toMatch(/12 de diciembre.*23:59/);
    expect(projectInfo('fecha y hora', now + 60000)).toMatch(/13 de diciembre.*00:00/);
  });

  it.each([
    ['¿Quiénes son tus creadores?', 'KiroLab USAT'],
    ['¿Qué servicios de AWS usa?', 'API Gateway'],
    ['¿Qué modelo de IA utilizas?', 'Amazon Nova Lite'],
    ['¿Cómo usaron Kiro?', 'criterios de aceptación'],
    ['¿Cómo hacen las predicciones?', 'Open-Meteo'],
    ['¿Cómo priorizas las parcelas?', 'drenaje limitado'],
    ['¿Qué impacto tiene?', 'piloto real'],
    ['¿Es escalable?', 'organización'],
    ['¿Cuánto cuesta el piloto?', 'costo por parcela'],
    ['¿Qué tecnologías usaron?', 'Astro'],
    ['Explícame cómo funciona esta página', 'cola'],
    ['¿Cómo funcionas?', 'confirmación'],
    ['¿Cómo se usa el QR?', 'nombre completo'],
    ['¿Cómo te puedo hablar por voz?', 'micrófono'],
    ['¿Para qué sirve la capa B?', 'capas'],
    ['¿Cómo programo una visita?', 'Mi agenda'],
    ['¿Cómo reinicio la demo?', 'Ajustes'],
    ['¿Cómo puedo exportar el padrón?', 'CSV'],
  ])('%s', (question, expected) => expect(projectInfo(question, now)).toContain(expected));

  it.each(['¿A qué hora es la inspección?', '¿Qué hora es la del reporte?', '¿Lloverá mañana?',
    'Pronóstico de lluvia para hoy', 'Programa tres parcelas', '¿Quién hizo el reporte de P03?',
    '¿Qué parcela reviso primero?', 'Activa la capa de drenaje', '¿Quién hizo el reporte?',
  ])('delega al flujo habitual: %s', question => expect(projectInfo(question, now)).toBeUndefined());
});

it('envía preguntas abiertas al modelo con información pública y sin datos de identidad', () => {
  const guide = projectReference(Date.now());
  expect(guide.guia.every(Boolean)).toBe(true);
  expect(guide.aws).toContain('DynamoDB');
  expect(guide.guia.join(' ')).toContain('micrófono');
  for (const q of ['¿Cómo cambiaría la cola si deja de llover?', '¿Y si solo puedo hacer una visita?',
    '¿Qué diferencia hay entre AWS Lambda y Bedrock?', '¿Por qué usan DynamoDB en vez de una hoja de cálculo?']) {
    expect(projectInfo(q, Date.now())).toBeUndefined();
    expect(isExplanation(q)).toBe(true);
    expect(asksForecast(q)).toBe(false);
  }
  expect(isExplanation('Programa las tres parcelas')).toBe(false);
});
