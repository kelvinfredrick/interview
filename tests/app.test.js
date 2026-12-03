import test from 'node:test';
import assert from 'node:assert/strict';
import { closeServer, createTestServer } from './helpers/server.js';

test('unknown routes return 404', async (t) => {
  const { server, baseUrl } = await createTestServer();
  t.after(() => closeServer(server));

  const response = await fetch(`${baseUrl}/api/unknown`);

  assert.equal(response.status, 404);
  assert.match((await response.json()).error, /not found/i);
});

test('malformed JSON returns 400', async (t) => {
  const { server, baseUrl } = await createTestServer();
  t.after(() => closeServer(server));

  const response = await fetch(`${baseUrl}/api/tickets`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{not valid json',
  });

  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /json/i);
});
