const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const settings = require('dotenv').config({ quiet: true, processEnv: {} }).parsed || {};
const { requireDevelopment } = require('../dist/config/environment.cjs');
const env = { ...settings, ...process.env };
requireDevelopment(env.DATABASE_URL, env);
const { createApp } = require('../dist/main.cjs');
const { PrismaService } = require('../dist/database/prisma.service.cjs');

let app, db, url;
before(async () => {
  app = await createApp();
  db = app.get(PrismaService);
  await app.listen(0, '127.0.0.1');
  url = await app.getUrl();
});
after(async () => app?.close());

test('database readiness queries real MySQL', async () => {
  const res = await fetch(url + '/api/v1/health/database');
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { status: 'ok', database: 'up' });
});

test('development Swagger describes both probes', async () => {
  assert.equal((await fetch(url + '/api/v1/docs')).status, 200);
  const spec = await (await fetch(url + '/api/v1/docs-json')).json();
  for (const [group, count] of [['teams', 10], ['scenarios', 7], ['exercises', 13]]) {
    const operations = Object.entries(spec.paths).filter(([key]) =>
      key.startsWith('/api/v1/' + group)).flatMap(([, methods]) => Object.entries(methods));
    assert.equal(operations.length, count);
    for (const [method, operation] of operations) {
      assert.ok(operation.security.some(auth => 'cx_access' in auth));
      if (method !== 'get') assert.ok(operation.parameters.some(p => p.name === 'X-Command-X'));
    }
  }
  assert.ok(spec.paths['/api/v1/health'].get);
  assert.ok(spec.paths['/api/v1/health/database'].get);
  assert.equal(spec.components.securitySchemes.cx_access.name, 'cx_access');
  assert.equal(spec.components.securitySchemes.cx_refresh.name, 'cx_refresh');
  for (const path of ['register', 'login', 'refresh', 'logout', 'logout-all']) {
    const operation = spec.paths['/api/v1/auth/' + path].post;
    assert.ok(operation.parameters.some(parameter => parameter.name === 'X-Command-X'));
  }
  assert.ok(spec.paths['/api/v1/auth/me'].get);
  assert.ok(spec.paths['/api/v1/users'].get);
  assert.ok(spec.paths['/api/v1/users/profile'].get);
  assert.ok(spec.paths['/api/v1/users/{id}'].get);
  for (const path of ['profile', 'change-password', '{id}/status', '{id}/role']) {
    assert.ok(spec.paths['/api/v1/users/' + path].patch);
  }
});

test('runtime has no DDL grants and migration constraints are present', async () => {
  const grants = await db.$queryRaw`SHOW GRANTS`;
  assert.doesNotMatch(JSON.stringify(grants), /ALL PRIVILEGES|CREATE|ALTER|DROP|GRANT OPTION/i);
  const checks = await db.$queryRaw`
    SELECT CONSTRAINT_NAME FROM information_schema.TABLE_CONSTRAINTS
    WHERE TABLE_SCHEMA = DATABASE() AND CONSTRAINT_TYPE = 'CHECK'`;
  assert.ok(checks.length >= 3);
});

test('seed links one fictional exercise, participant, decision and report', async () => {
  const exercise = await db.exercise.findUniqueOrThrow({
    where: { id: 'b69e643f-26ae-4be9-ae55-000000000006' },
    include: {
      participants: { include: { user: true, decisions: true, metrics: true } },
      afterActionReport: true, scenario: true, communications: true,
    },
  });
  assert.equal(exercise.scenario.code, 'SC-001');
  assert.equal(exercise.participants.length, 1);
  const [participant] = exercise.participants;
  assert.equal(participant.user.role, 'TRAINEE');
  assert.equal(participant.decisions.length, 1);
  assert.equal(participant.metrics.length, 1);
  assert.equal(exercise.communications.length, 1);
  assert.equal(exercise.afterActionReport.status, 'FINAL');
});
