import { describe, expect, it } from 'vitest';
import { VoiceGate } from '../src/features/assistant/voice-gate';

describe('conversación por voz', () => {
  const speech = new Float32Array(64).fill(0.1);
  const quiet = new Float32Array(64);
  it('ignora silencio y ruidos aislados', () => {
    const gate = new VoiceGate();
    gate.sample(speech, 10);
    expect(gate.sample(quiet, 1500)).toBe(false);
    expect(gate.heard).toBe(false);
  });
  it('espera una pausa sostenida antes de enviar', () => {
    const gate = new VoiceGate();
    for (const t of [0,40,80,120]) expect(gate.sample(speech, t)).toBe(false);
    expect(gate.heard).toBe(true);
    expect(gate.sample(quiet, 760)).toBe(false);
    expect(gate.sample(quiet, 1100)).toBe(true);
  });
});
