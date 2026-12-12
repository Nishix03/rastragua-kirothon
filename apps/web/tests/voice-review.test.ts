import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useLiveVoice } from '../src/features/assistant/live-voice';
import type { SurcoApi } from '../src/features/assistant/surco-api';
import { captureAudio } from '../src/features/assistant/surco-voice';

vi.mock('../src/features/assistant/surco-voice', () => ({
  captureAudio: vi.fn(),
  encodeWav: async () => 'wav',
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('devuelve el control al chat después de leer una propuesta sin reabrir el micrófono', async () => {
  const capture = vi.mocked(captureAudio);
  capture.mockResolvedValueOnce(new Blob(['audio'])).mockResolvedValue(new Blob());
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL() { return 'blob:test'; }
    static revokeObjectURL() {}
  });
  vi.stubGlobal('Audio', class {
    onended?: () => void;
    async play() { this.onended?.(); }
    pause() {}
  });
  const api = {
    transcribe: vi.fn().mockResolvedValue('Programa P03'),
    speech: vi.fn().mockResolvedValue(new Blob(['mp3'])),
    chat: vi.fn(),
  } satisfies SurcoApi;
  const voice = { text: 'Revisa P03', speechToken: 'firma' };
  const { result } = renderHook(() => useLiveVoice(api, async () => ({ voice, review: true })));
  await act(() => result.current.start());
  expect(capture).toHaveBeenCalledTimes(1);
  expect(api.speech).toHaveBeenCalledWith(voice, expect.any(AbortSignal));
  expect(result.current.phase).toBe('');
  expect(result.current.notice).toContain('propuesta');
});
