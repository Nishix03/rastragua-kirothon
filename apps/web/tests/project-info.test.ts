import { describe, expect, it } from 'vitest';
import { projectInfo } from '../../../services/api/src/surco/project-info';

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
  ])('%s', (question, expected) => expect(projectInfo(question, now)).toContain(expected));

  it.each(['¿A qué hora es la inspección?', '¿Qué hora es la del reporte?', '¿Lloverá mañana?',
    'Pronóstico de lluvia para hoy', 'Programa tres parcelas', '¿Quién hizo el reporte de P03?',
    '¿Qué parcela reviso primero?', 'Activa la capa de drenaje', '¿Quién hizo el reporte?', '¿Para qué sirve la capa B?',
  ])('delega al flujo habitual: %s', question => expect(projectInfo(question, now)).toBeUndefined());
});
