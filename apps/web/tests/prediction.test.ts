import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSurcoApi } from '../src/features/assistant/surco-api';
import { asksForecast, prediction, predictOnRequest, RAIN_QUESTION } from '../src/features/assistant/prediction';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('Surco y el pronóstico a pedido', () => {
  it.each([RAIN_QUESTION, '¿Puedes predecir el clima?', 'Predice qué pasará en mi parcela', '¿Lloverá mañana?', 'Pronóstico de hoy', 'Haz una predicción'])('reconoce %s', q => {
    expect(asksForecast(q)).toBe(true);
  });
  it.each(['Hola', 'Gracias por el pronóstico', 'Hoy llueve', 'La predicción fue buena', 'Activa la capa de lluvia', 'Programa todas las parcelas', 'No predigas el clima',
    'No quiero un pronóstico', '¿Qué es Open-Meteo?', '¿Qué parcela reviso primero?', 'Lluvia fuerte reportada'])('no predice para %s', q => {
    expect(asksForecast(q)).toBe(false);
  });
  it.each([
    ['2026-12-13T05:00:00Z', 'entre las once de la noche y la medianoche'],
    ['2026-12-13T06:00:00Z', 'entre la medianoche y la una de la madrugada'],
    ['2026-12-13T17:00:00Z', 'entre las once de la mañana y el mediodía'],
  ])('expresa el tramo horario de Lima en palabras para la voz (%s)', (end, phrase) => {
    const time = Date.parse(end) / 1000;
    expect(prediction([{ time, chance: 80 }, { time: time + 3600, chance: 0 }], null, false)).toContain(phrase);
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
    expect(result.text).toContain('80 %, entre el mediodía y la una de la tarde');
    expect(result.weatherAt).toBe('2026-12-12T22:30');
  });
  it('no inventa datos si falta una hora', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ hourly: { time: [], precipitation_probability: [] } }) }));
    const result = await predictOnRequest(RAIN_QUESTION, null, new AbortController().signal);
    expect(result.text).toContain('No obtuve');
    expect(result.weatherAt).toBeUndefined();
  });
});

describe('Lectura de predicciones con la voz de Surco', () => {
  const api = createSurcoApi('https://demo.invalid');
  it('reproduce el texto firmado sin volver a pedir una respuesta al modelo', async () => {
    const signed = { text: 'Chiclayo · Mañana, la probabilidad es del 80 %.', speechToken: 'firma' };
    const fetch = vi.fn().mockResolvedValueOnce({ ok: true, blob: async () => new Blob(['mp3'], { type: 'audio/mpeg' }) });
    vi.stubGlobal('fetch', fetch);
    await api.speech(signed, new AbortController().signal);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][0]).toMatch(/\/speech$/);
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual(signed);
  });

  it('no envía un pronóstico sin firma a voz ni al modelo', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    await expect(api.speech({ text: 'Pronóstico', speechToken: '' }, new AbortController().signal)).rejects.toThrow(/verificada/);
    expect(fetch).not.toHaveBeenCalled();
  });
});
