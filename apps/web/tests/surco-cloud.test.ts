import { afterEach, expect, it, vi } from 'vitest';
import { createSurcoVoice } from '../src/features/assistant/voice';

afterEach(() => vi.unstubAllGlobals());

it('mantiene el texto firmado de AgentCore y reutiliza el MP3 al repetir la lectura', async () => {
  const text = 'Parcela 01.\nPrioridad alta.';
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ text, speechToken: 'firma' }))
    .mockResolvedValueOnce(new Response('mp3', { headers: { 'Content-Type': 'audio/mpeg' } }));
  vi.stubGlobal('fetch', fetch);
  vi.stubGlobal('Audio', class {
    onended?: () => void;
    async play() { this.onended?.(); }
  });
  vi.stubGlobal('URL', { createObjectURL: () => 'blob:test', revokeObjectURL: vi.fn() });
  const voice = createSurcoVoice('https://example.org/');
  expect(voice.recordingLimit).toBe(15);
  expect(await voice.ask!('¿Qué parcela reviso?', new AbortController().signal)).toBe(text);
  await voice.speak('Parcela 01. Prioridad alta.');
  await voice.speak('Parcela 01. Prioridad alta.');
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch.mock.calls[1][0]).toBe('https://example.org/v1/surco/demo/speech');
  expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ text, speechToken: 'firma' });
});
