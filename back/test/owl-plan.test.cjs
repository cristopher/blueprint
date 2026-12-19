const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseCommand, planCommand } = require('../api/dist/ai/assistant-plan');
const request = { message: 'Revisa el stock', section: 'projects', attached: false, scoped: true };

test('planning accepts only bounded instructions, never authority or embedded service requests', async () => {
  assert.deepEqual(parseCommand(request), { ...request, previous: [] });
  for (const extra of [
    { tenantId: 'another' },
    { role: 'TENANT_ADMIN' },
    { tool: 'create_project' },
    { url: '/users' },
    { previous: ['llave de ensayo abc'] },
    { previous: Array(5).fill('x') },
    { message: ' ' },
    { message: 'x'.repeat(2001) },
    { message: 'Crea usuario Ana con clave demo' },
  ]) {
    await assert.rejects(
      planCommand({ ...request, ...extra }, () => assert.fail('model should not run')),
      (error) => error.getStatus() === 400,
    );
  }
});
