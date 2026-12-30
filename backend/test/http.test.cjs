const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = randomUUID() + randomUUID();
process.env.DATABASE_URL = 'mysql://fixture:' + randomUUID() + '@127.0.0.1:1/command_x_db';
process.env.RATE_LIMIT = '2';
process.env.FRONTEND_ORIGIN = 'http://localhost:3000';
const { createApp } = require('../dist/main.cjs');
const { PrismaService } = require('../dist/database/prisma.service.cjs');

let app, url;
before(async () => {
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  url = await app.getUrl();
});
after(async () => app?.close());

test('liveness has the API prefix, request ID, CORS and Helmet headers', async () => {
  const res = await fetch(url + '/api/v1/health', { headers: { Origin: 'http://localhost:3000' } });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { status: 'ok' });
  assert.match(res.headers.get('x-request-id'), /^[a-f0-9-]{36}$/);
  assert.equal(res.headers.get('access-control-allow-origin'), 'http://localhost:3000');
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal((await fetch(url + '/health')).status, 404);
});

test('database errors return sanitized 503 and recover independently', async () => {
  const db = app.get(PrismaService);
  // The test URL targets an unavailable port, independently of any local .env.
  const res = await fetch(url + '/api/v1/health/database');
  assert.equal(res.status, 503);
  assert.deepEqual(await res.json(), {
    statusCode: 503, error: 'Service Unavailable', requestId: res.headers.get('x-request-id'),
  });
  db.ping = async () => {};
  assert.deepEqual(await (await fetch(url + '/api/v1/health/database')).json(),
    { status: 'ok', database: 'up' });
});

test('documentation is disabled outside development', async () => {
  assert.equal((await fetch(url + '/api/v1/docs-json')).status, 404);
});

test('a foreign origin receives no matching grant and excess requests are throttled', async () => {
  const res = await fetch(url + '/api/v1/health', { headers: { Origin: 'https://example.invalid' } });
  assert.notEqual(res.headers.get('access-control-allow-origin'), 'https://example.invalid');
  assert.equal(res.status, 200);
  assert.equal((await fetch(url + '/api/v1/health')).status, 429);
});
