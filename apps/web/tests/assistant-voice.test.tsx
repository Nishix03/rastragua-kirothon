import { Blob as NodeBlob } from 'node:buffer';
import scenario from '@contracts/scenario.example.json';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { projectInfo } from '../../../services/api/src/surco/project-info';
import AssistantDock from '../src/features/assistant/AssistantDock';
import type { ConsoleSnapshot } from '../src/features/assistant/types';
import type { Parcel } from '../src/lib/types';

const api = 'https://api.rastragua.example';
const question = '¿Qué parcela reviso primero y por qué?';
const answer = 'La parcela 01 tiene prioridad alta.';
const originalMediaDevices = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');

function setup(reported = false) {
  const actions = { selectParcel: vi.fn(), reveal: vi.fn(), setLayer: vi.fn(), scheduleInspection: vi.fn(async () => ({ ok: true as const })) };
  const snapshot: ConsoleSnapshot = {
    mode: 'live', scenarioName: scenario.name, selectedId: 'p01', scheduledIds: [], pending: false,
    parcels: reported ? (scenario.parcels as Parcel[]).map(parcel => ({ ...parcel, reporter: { name: 'Luz Ejemplo', id: 'privado' }, reportedAt: '2026-12-11T21:00:00Z' })) : scenario.parcels as Parcel[],
    layers: { water: true, rain: true, drainage: true },
  };
  render(<AssistantDock snapshot={snapshot} actions={actions} apiBaseUrl={api} />);
  return { user: userEvent.setup(), actions };
}

afterEach(() => {
  if (originalMediaDevices) Object.defineProperty(navigator, 'mediaDevices', originalMediaDevices);
  else Reflect.deleteProperty(navigator, 'mediaDevices');
  vi.unstubAllGlobals();
});

describe('voz de Surco en el escenario de práctica', () => {
  it('transcribe el WAV, deja revisar la pregunta y reproduce la respuesta bajo demanda', async () => {
    const stopTrack = vi.fn();
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: {
      getUserMedia: async () => ({ getTracks: () => [{ stop: stopTrack }] }),
    } });
    class Recorder {
      static isTypeSupported() { return true; }
      state = 'inactive';
      mimeType = 'audio/webm';
      ondataavailable?: (event: { data: NodeBlob }) => void;
      onstop?: () => void;
      start() { this.state = 'recording'; }
      stop() {
        this.state = 'inactive';
        this.ondataavailable?.({ data: new NodeBlob(['recording']) });
        this.onstop?.();
      }
    }
    class Decoder {
      async decodeAudioData() {
        return { length: 4800, numberOfChannels: 1, getChannelData: () => new Float32Array(4800) };
      }
    }
    const play = vi.fn(async () => {});
    const pause = vi.fn();
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('Blob', NodeBlob);
    vi.stubGlobal('MediaRecorder', Recorder);
    vi.stubGlobal('OfflineAudioContext', Decoder);
    vi.stubGlobal('Audio', class { paused = true; play = play; pause = pause; });
    vi.stubGlobal('URL', class extends URL {
      static createObjectURL = () => 'blob:answer';
      static revokeObjectURL = revokeObjectURL;
    });
    const network = vi.fn(async (url: string, options: RequestInit) => {
      const headers = new Headers(options.headers);
      expect(headers.get('X-Surco-Client')).toMatch(/^[0-9a-f-]{36}$/i);
      expect(headers.get('content-type')).toBe('application/json');
      const body = JSON.parse(String(options.body));
      if (url.endsWith('/transcribe')) {
        const wav = Buffer.from(body.audioBase64, 'base64');
        expect(body.mimeType).toBe('audio/wav');
        expect(wav.toString('ascii', 0, 4)).toBe('RIFF');
        expect(wav.readUInt16LE(22)).toBe(1);
        expect(wav.readUInt32LE(24)).toBe(16000);
        expect(wav.readUInt16LE(34)).toBe(16);
        return Response.json({ text: question });
      }
      if (url.endsWith('/chat')) {
        expect(body).toEqual({ message: question, selectedId: 'p01', sessionId: expect.stringMatching(/^[0-9a-f-]{36}$/i) });
        return Response.json({ text: answer, speechToken: 'signed-demo-token' });
      }
      expect(body).toEqual({ text: answer, speechToken: 'signed-demo-token' });
      return new Response('ID3', { headers: { 'Content-Type': 'audio/mpeg' } });
    });
    vi.stubGlobal('fetch', network);
    const { user } = setup();
    await user.click(await screen.findByRole('button', { name: /Abrir Surco, asistente de la consola/ }));
    await user.click(screen.getByRole('button', { name: 'Grabar pregunta por voz' }));
    await user.click(await screen.findByRole('button', { name: 'Detener grabación' }));
    const input = screen.getByRole('textbox', { name: /Escribe a Surco/ });
    await waitFor(() => expect(input).toHaveValue(question));
    expect(stopTrack).toHaveBeenCalledOnce();
    expect(network.mock.calls.map(([url]) => url)).toEqual([`${api}/v1/surco/demo/transcribe`]);
    await user.click(screen.getByRole('button', { name: 'Enviar a Surco' }));
    expect(await screen.findByText(answer)).toBeInTheDocument();
    expect(play).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Escuchar' }));
    await waitFor(() => expect(play).toHaveBeenCalledOnce());
    expect(network.mock.calls.map(([url]) => url)).toEqual(['transcribe', 'chat', 'speech'].map(route => `${api}/v1/surco/demo/${route}`));
    expect(new Set(network.mock.calls.map(([, options]) => new Headers(options.headers).get('X-Surco-Client'))).size).toBe(1);
    await user.click(screen.getByRole('button', { name: 'Cerrar Surco' }));
    expect(pause).toHaveBeenCalledOnce();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:answer');
  });

  it('con reportes pregunta a Surco por la sesión, envía el hilo y la programación sigue exigiendo confirmación', async () => {
    const bodies: Array<Record<string, unknown>> = [];
    const network = vi.fn(async (_url: string, options: RequestInit) => {
      bodies.push(JSON.parse(String(options.body)));
      return Response.json({ text: bodies.length === 1 ? 'La **Parcela 03** tiene agua hace más de 2 días.' : 'Abre zanjas hacia el dren.' });
    });
    vi.stubGlobal('fetch', network);
    const { user, actions } = setup(true);
    await user.click(await screen.findByRole('button', { name: /Abrir Surco, asistente de la consola/ }));
    const input = screen.getByRole('textbox', { name: /Escribe a Surco/ });
    // Pegar en lugar de teclear letra a letra: lo comprobado es el hilo enviado, no el tecleo, y así la prueba
    // no roza el límite por defecto de 5 s cuando corre toda la batería.
    const send = async (text: string) => { await user.click(input); await user.paste(text); await user.keyboard('{Enter}'); };
    await send(question);
    expect(await screen.findByText('La Parcela 03 tiene agua hace más de 2 días.')).toBeInTheDocument();
    expect(screen.getAllByText(/Respuesta con IA/)).toHaveLength(1);
    await send('Dame consejos de manejo para mañana');
    expect(await screen.findByText('Abre zanjas hacia el dren.')).toBeInTheDocument();
    expect(bodies[0]).toEqual({ message: question, selectedId: 'p01', sessionId: expect.stringMatching(/^[0-9a-f-]{36}$/i) });
    expect(bodies[1]).toMatchObject({ sessionId: bodies[0].sessionId, history: [
      { role: 'user', text: question }, { role: 'assistant', text: expect.stringContaining('Parcela 03') },
    ] });
    await send('Programa P01');
    const confirm = await screen.findByRole('button', { name: 'Confirmar y programar' }, { timeout: 5000 });
    expect(actions.scheduleInspection).not.toHaveBeenCalled();
    expect(network).toHaveBeenCalledTimes(3);
    await user.click(confirm);
    await waitFor(() => expect(actions.scheduleInspection).toHaveBeenCalledWith('p01'));
  }, 15_000);
});

it.each(['¿Cómo se calcula la prioridad?', '¿Quién te creó?'])('resuelve %s localmente y solo pide la firma al pulsar Escuchar', async message => {
  const text = projectInfo(message, Date.now())!;
  const network = vi.fn()
    .mockResolvedValueOnce(Response.json({ text, projectInfo: true, speechToken: 'firma' }))
    .mockResolvedValueOnce(new Response(null, { status: 503 }));
  vi.stubGlobal('fetch', network);
  const { user } = setup(true);
  await user.click(await screen.findByRole('button', { name: /Abrir Surco/ }));
  await user.type(screen.getByRole('textbox', { name: /Escribe a Surco/ }), message + '{Enter}');
  const listen = await screen.findByRole('button', { name: 'Escuchar' });
  expect(screen.getByText(text)).toBeInTheDocument();
  expect(network).not.toHaveBeenCalled();
  await user.click(listen);
  await waitFor(() => expect(network).toHaveBeenCalledTimes(2));
  expect(network.mock.calls[0][0]).toBe(api + '/v1/surco/demo/chat');
  expect(JSON.parse(network.mock.calls[0][1].body)).toMatchObject({ message });
  expect(network.mock.calls[1][0]).toBe(api + '/v1/surco/demo/speech');
  expect(JSON.parse(network.mock.calls[1][1].body)).toEqual({ text, speechToken: 'firma' });
});

it('impide leer una respuesta distinta aunque esté firmada', async () => {
  const network = vi.fn().mockResolvedValue(Response.json({ text: 'Otra hora', projectInfo: true, speechToken: 'firma' }));
  vi.stubGlobal('fetch', network);
  const { user } = setup(true);
  await user.click(await screen.findByRole('button', { name: /Abrir Surco/ }));
  await user.type(screen.getByRole('textbox', { name: /Escribe a Surco/ }), '¿Qué hora es?{Enter}');
  await user.click(await screen.findByRole('button', { name: 'Escuchar' }));
  expect(await screen.findByText(/No se pudo verificar la lectura/)).toBeInTheDocument();
  expect(network).toHaveBeenCalledTimes(1);
});

it.each(['¿Qué significa drenaje?', '¿Cuántas inspecciones llevo?', '¿Por qué esta parcela?', '¿Los datos son simulados?'])('consulta Bedrock y ofrece ElevenLabs para %s', async message => {
  const network = vi.fn().mockResolvedValue(Response.json({ text: answer, speechToken: 'firma' }));
  vi.stubGlobal('fetch', network);
  const { user } = setup(true);
  await user.click(await screen.findByRole('button', { name: /Abrir Surco/ }));
  await user.type(screen.getByRole('textbox', { name: /Escribe a Surco/ }), message + '{Enter}');
  expect(await screen.findByRole('button', { name: 'Escuchar' })).toBeEnabled();
  expect(network.mock.calls[0][0]).toBe(api + '/v1/surco/demo/chat');
  expect(JSON.parse(network.mock.calls[0][1].body)).toMatchObject({ message, selectedId: 'p01' });
});

it('consulta nombres solo en la sesión y los excluye del historial que recibe el modelo', async () => {
  const network = vi.fn().mockResolvedValueOnce(Response.json({ text: answer }));
  vi.stubGlobal('fetch', network);
  const { user } = setup(true);
  await user.click(await screen.findByRole('button', { name: /Abrir Surco/ }));
  const input = screen.getByRole('textbox', { name: /Escribe a Surco/ });
  await user.type(input, '¿Quién reportó en P01?{Enter}');
  expect(await screen.findByText(/Luz Ejemplo reportó/)).toBeInTheDocument();
  expect(network).not.toHaveBeenCalled();
  await user.type(input, question + '{Enter}');
  await waitFor(() => expect(network).toHaveBeenCalledTimes(1));
  expect(network.mock.calls[0][1].body).not.toMatch(/Luz Ejemplo|privado|Quién reportó/);
}, 15000);
