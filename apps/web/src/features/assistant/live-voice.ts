import { useCallback, useEffect, useRef, useState } from 'react';
import type { SurcoAnswer, SurcoApi } from './surco-api';
import { captureAudio, encodeWav } from './surco-voice';

function play(blob: Blob, signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    const close = (error?: unknown) => {
      signal.removeEventListener('abort', cancel);
      audio.onended = audio.onerror = null;
      audio.pause();
      URL.revokeObjectURL(url);
      if (error) reject(error); else resolve();
    };
    const cancel = () => close(signal.reason);
    signal.addEventListener('abort', cancel, { once: true });
    audio.onended = () => close();
    audio.onerror = () => close(new Error('Audio'));
    audio.play().catch(close);
  });
}

type Ask = (text: string, signal: AbortSignal) => Promise<Required<SurcoAnswer> | { localText: string } | undefined>;
export function useLiveVoice(api: SurcoApi | null, ask: Ask) {
  const orb = useRef<HTMLDivElement>(null);
  const [caption,setCaption] = useState('');
  const active = useRef<AbortController | null>(null);
  const send = useRef(ask);
  send.current = ask;
  const [phase, setPhase] = useState('');
  const [notice, setNotice] = useState('');
  const stop = useCallback(() => {
    active.current?.abort();
    active.current = null;
    setPhase('');
    setNotice('');
  }, []);
  useEffect(() => {
    const hide = () => { if (document.hidden) stop(); };
    document.addEventListener('visibilitychange', hide);
    return () => {
      document.removeEventListener('visibilitychange', hide);
      active.current?.abort();
      active.current = null;
    };
  }, [stop, api]);

  async function start() {
    if (!api || active.current) return;
    const controller = new AbortController();
    active.current = controller;
    const { signal } = controller;
    setNotice('');
    try {
      while (!signal.aborted) {
        setCaption('');
        setPhase('Abriendo el micrófono…');
        const recording = await captureAudio(signal, () => setPhase('Te escucho · Haz una pausa para enviar'), true, level => {
          orb.current?.style.setProperty('--volume',level.toFixed(2));
        });
        orb.current?.style.removeProperty('--volume');
        signal.throwIfAborted();
        if (!recording.size) {
          setNotice('Conversación pausada por silencio.');
          break;
        }
        setPhase('Transcribiendo…');
        const text = await api.transcribe(await encodeWav(recording), signal);
        signal.throwIfAborted();
        setCaption(text);
        setPhase('Consultando a Surco…');
        const answer = await send.current(text, signal);
        signal.throwIfAborted();
        if (!answer) {
          setNotice('Revisa la respuesta en la consola.');
          break;
        }
        if ('localText' in answer) {
          setCaption(answer.localText);
          setPhase('Surco está hablando…');
          try {
            const { speakWithSynthesis } = await import('./voice-audio');
            await speakWithSynthesis(answer.localText, { signal });
          } catch {
            if (!signal.aborted) setNotice('Puedes leer el pronóstico en el chat.');
            break;
          }
          continue;
        }
        setCaption(answer.text);
        setPhase('Preparando la voz…');
        const audio = await api.speech(answer, signal);
        signal.throwIfAborted();
        setPhase('Surco está hablando…');
        await play(audio, signal);
      }
    } catch (error) {
      if (!signal.aborted) setNotice(error instanceof DOMException && error.name === 'NotAllowedError'
        ? 'Permite el micrófono y la reproducción de audio en este sitio.'
        : 'Se interrumpió la conversación. Vuelve a iniciar o usa el chat.');
    } finally {
      if (active.current === controller) {
        active.current = null;
        setPhase('');
      }
    }
  }
  return { start, stop, phase, notice, orb, caption };
}
