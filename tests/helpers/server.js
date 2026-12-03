import { createApp } from '../../src/app.js';

export async function createTestServer() {
  const server = createApp().listen(0);
  await new Promise((resolve) => server.once('listening', resolve));

  return { server, baseUrl: `http://127.0.0.1:${server.address().port}` };
}

export function closeServer(server) {
  return new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

export async function apiRequest(baseUrl, path, { method = 'GET', body } = {}) {
  const hasBody = body !== undefined;
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: hasBody ? { 'content-type': 'application/json' } : undefined,
    body: hasBody ? JSON.stringify(body) : undefined,
  });

  return { status: response.status, body: await response.json() };
}
