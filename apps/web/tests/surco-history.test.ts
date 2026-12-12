import { describe, expect, it } from 'vitest';
import { historyFor, MAX_HISTORY_TEXT, MAX_HISTORY_TURNS } from '../src/features/assistant/surco-api';

describe('hilo de la conversación para Surco', () => {
  it('conserva los últimos turnos, recorta el texto y descarta los vacíos', () => {
    const turns = Array.from({ length: 9 }, (_, i) => ({ role: (i % 2 ? 'assistant' : 'user') as 'user' | 'assistant', text: `turno ${i}` }));
    const history = historyFor([...turns, { role: 'user', text: '   ' }, { role: 'assistant', text: 'x'.repeat(900) }]);
    expect(history).toHaveLength(MAX_HISTORY_TURNS);
    expect(history.at(-1)!.text).toHaveLength(MAX_HISTORY_TEXT);
    expect(history.every(turn => turn.text.trim().length > 0)).toBe(true);
    expect(historyFor([{ role: 'user', text: 'a\n\n  b' }])).toEqual([{ role: 'user', text: 'a b' }]);
  });
});