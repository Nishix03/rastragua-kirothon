import test from 'node:test';
import assert from 'node:assert/strict';
import { createSurcoServer } from '../src/server.mjs';

test('solo una llamada estructurada de Nova propone acciones', async t => {
  let blocks = [];
  const bedrock = { async send(command) {
    assert.deepEqual(command.input.toolConfig.tools.map(x => x.toolSpec.name), ['schedule', 'show', 'layers']);
    return { stopReason: blocks[0]?.toolUse ? 'tool_use' : 'end_turn', output: { message: { content: blocks } } };
  } };
  const app = createSurcoServer({ bedrock, modelId: 'mock' });
  await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
  t.after(() => app.close());
  async function ask(...content) {
    blocks = content;
    const response = await fetch('http://127.0.0.1:' + app.address().port + '/invocations', {
      method: 'POST', body: JSON.stringify({ message: 'Ayúdame', context: {} }),
    });
    assert.equal(response.status, 200);
    return response.json();
  }
  const call = (name, input) => ({ toolUse: { name, input } });
  const show = call('show', { parcelId: 'p01' });
  assert.deepEqual((await ask(show)).suggestedActions, [{ type: 'SHOW_PARCEL', parcelId: 'p01' }]);
  assert.deepEqual((await ask(call('layers', { changes: [{ layer: 'water', visible: true }] }))).suggestedActions,
    [{ type: 'SET_LAYER', layer: 'water', visible: true }]);
  assert.deepEqual((await ask(call('schedule', { parcelIds: ['p03', 'p01'] }))).suggestedActions,
    ['p03', 'p01'].map(parcelId => ({ type: 'SCHEDULE_INSPECTION', parcelId, requiresConfirmation: true })));
  assert.deepEqual((await ask(show, show)).suggestedActions, []);
  assert.deepEqual((await ask(call('delete', {}))).suggestedActions, []);
  assert.equal((await ask({ text: JSON.stringify(show) })).suggestedActions, undefined);
});
