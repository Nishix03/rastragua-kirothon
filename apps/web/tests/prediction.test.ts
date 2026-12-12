import { afterEach, describe, expect, it, vi } from 'vitest';
import { asksForecast, predictOnRequest, RAIN_QUESTION } from '../src/features/assistant/prediction';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('Surco y el pronóstico a pedido', () => {
  it.each([RAIN_QUESTION, '¿Puedes predecir el clima?', 'Predice qué pasará en mi parcela', '¿Lloverá mañana?', 'Pronóstico de hoy', 'Haz una predicción'])('reconoce %s', q => {
    expect(asksForecast(q)).toBe(true);
  });
  it.each(['Hola', 'Gracias por el pronóstico', 'Hoy llueve', 'La predicción fue buena', 'Activa la capa de lluvia', 'Programa todas las parcelas', 'No predigas el clima',
    'No quiero un pronóstico', '¿Qué es Open-Meteo?', '¿Qué parcela reviso primero?', 'Lluvia fuerte reportada'])('no predice para %s', q => {
    expect(asksForecast(q)).toBe(false);
  });
  it('usa el día siguiente completo de Perú y descarta las horas de hoy', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-13T03:30:00Z'));
    const start = Date.parse('2026-12-13T05:00:00Z') / 1000;
    const hourly = {
      time: Array.from({ length: 25 }, (_, i) => start + i * 3600),
      precipitation_probability: Array.from({ length: 25 }, (_, i) => i === 0 ? 100 : i === 13 ? 80 : 5),
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ hourly }) }));
    const result = await predictOnRequest('¿Lloverá mañana en Lambayeque?', null, new AbortController().signal);
    expect(result.text).toContain('Lambayeque');
    expect(result.text).toContain('80 %, de 12:00 a 13:00');
    expect(result.weatherAt).toBe('2026-12-12T22:30');
  });
  it('no inventa datos si falta una hora', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ hourly: { time: [], precipitation_probability: [] } }) }));
    const result = await predictOnRequest(RAIN_QUESTION, null, new AbortController().signal);
    expect(result.text).toContain('No obtuve');
    expect(result.weatherAt).toBeUndefined();
  });
});
