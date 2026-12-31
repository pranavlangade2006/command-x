const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { setTimeout: wait } = require('node:timers/promises');
const { io } = require('socket.io-client');
const { fixtures } = require('./fixtures.cjs');
const { setup, call, origin } = require('./live-setup.cjs');
const { createApp } = require('../dist/main.cjs');

const fx = fixtures(), other = fixtures();
let api, base, a, b, admin, id, path, first, second, teacher, outsider, saved, request, report;
const clients = [];
const get = (actor, route, status) => call(base, actor, route, undefined, 'GET', status);
const post = (actor, route, body = {}, status) => call(base, actor, route, body, 'POST', status);
const data = (extra = {}) => ({
  requestId: randomUUID(), action: 'Request Information', rationale: 'Private gallery note', confidence: 100, ...extra,
});
const step = (name, exerciseId = id) => post(a.teacher, 'exercises/' + exerciseId + '/' + name);
async function start() {
  api = await createApp();
  await api.listen(0, '127.0.0.1');
  base = await api.getUrl();
}
async function received(messages, event, predicate = () => true) {
  for (let i = 0; i < 100; i++) {
    const row = messages.find(m => m.event === event && predicate(m.data));
    if (row) return row.data;
    await wait(50);
  }
  assert.fail('Missing ' + event);
}
async function watch(actor, exerciseId = id) {
  const client = io(base, { autoConnect: false, reconnection: false, transports: ['websocket'],
    extraHeaders: { Origin: origin, Cookie: actor.cookie } });
  clients.push(client);
  const messages = [];
  client.onAny((event, data) => messages.push({ event, data }));
  client.connect();
  await received(messages, 'connection:ready');
  assert.ok((await client.timeout(5000).emitWithAck('exercise:join', { exerciseId })).ok);
  await received(messages, 'timer:sync');
  return messages;
}
async function stop() {
  for (const client of clients.splice(0)) client.disconnect();
  await api.close();
}
before(async () => {
  await start();
  for (const group of [fx, other]) {
    group.provision();
    await post(null, 'auth/register', { ...group.accounts.PUBLIC, displayName: 'Gallery guest' });
  }
  a = await setup(base, fx.accounts);
  b = await setup(base, other.accounts);
  admin = await post(null, 'auth/login', fx.accounts.ADMIN, 200);
  id = a.exercise.id;
  path = 'decisions/' + id;
  first = await watch(a.first);
  second = await watch(a.second);
  teacher = await watch(a.teacher);
  outsider = await watch(b.first, b.exercise.id);
});
after(async () => {
  try {
    for (const f of [a, b].filter(Boolean)) {
      const route = 'exercises/' + f.exercise.id;
      const state = await get(f.teacher, route);
      if (!['COMPLETED', 'CANCELLED'].includes(state.status)) await post(f.teacher, route + '/cancel');
      await call(base, f.teacher, 'scenarios/' + f.scenario.id, undefined, 'DELETE');
      await call(base, f.teacher, 'teams/' + f.team.id, undefined, 'DELETE');
    }
  } finally {
    await stop();
    await Promise.all([fx.close(), other.close()]);
  }
});

test('seven protected Swagger operations, CSRF, owner checks and exercise isolation', async () => {
  const doc = await (await fetch(base + '/api/v1/docs-json')).json();
  const ops = Object.entries(doc.paths).filter(([key]) => key.startsWith('/api/v1/decisions/'))
    .flatMap(([, routes]) => Object.values(routes));
  assert.equal(ops.length, 7);
  assert.ok(ops.every(op => op.security.some(s => 'cx_access' in s)));
  assert.equal((await fetch(base + '/api/v1/' + path, { method: 'POST', headers: { cookie: a.first.cookie } })).status, 403);
  await get(null, path + '/timer', 401);
  await get(b.first, path + '/mine', 404);
  await get(b.first, path + '/timer', 404);
  await post(b.first, path, data(), 404);
  await post(a.teacher, path, data(), 403);
  for (const suffix of ['', '/timeline', '/monitoring', '/teams/' + a.team.id]) {
    await get(a.first, path + suffix, 403);
    await get(b.teacher, path + suffix, 404);
  }
  await get(a.teacher, path + '/teams/' + b.team.id, 404);
  await post(a.first, path, data(), 409);
});

test('validate actions, confidence, rationale, UUID, server-owned fields and duration', async () => {
  for (const fields of [{ confidence: 101 }, { confidence: -1 }, { confidence: 0.5 }, { rationale: '  ' },
    { rationale: 'X'.repeat(4001) }, { userId: a.second.id }, { action: 'Invalid' }, { requestId: 'bad' },
    { expectedCount: -1 }, { reports: [] }]) await post(a.first, path, data(fields), 400);
  for (const durationSeconds of [0, 86401, 1.2]) await call(base, a.teacher, 'exercises/' + id,
    { version: 1, durationSeconds }, 'PATCH', 400);
  await call(base, a.teacher, 'exercises/' + id, { version: 1, durationSeconds: 120 }, 'PATCH');
  assert.equal((await get(a.first, path + '/timer')).remainingMs, 120000);
});

test('start, synchronized server samples and no timer traffic to an unrelated room', async () => {
  await step('start');
  const timers = await Promise.all([teacher, first, second].map(m => received(m, 'timer:sync', t => t.status === 'RUNNING')));
  for (const t of timers) {
    assert.equal(t.durationSeconds, 120);
    assert.equal(t.deadlineAt, timers[0].deadlineAt);
    assert.equal(t.remainingMs + t.serverNow, Date.parse(t.deadlineAt));
  }
  assert.ok(outsider.every(m => m.data.exerciseId !== id));
});

test('simultaneous retries commit one audited decision with only delivered recipient copies', async () => {
  const source = 'Exhibit';
  const inbox = 'simulations/' + id;
  await post(a.teacher, inbox, { type: 'INCOMPLETE', sources: [source], enabled: true });
  const send = (recipientId, extra) => post(a.teacher, inbox + '/reports', {
    source, recipientId, requestId: randomUUID(), title: 'Gallery label', content: 'Visible text, private ending.', ...extra,
  });
  report = await send(a.first.id);
  await send(a.second.id);
  await send(a.first.id, { releaseAt: new Date(Date.now() + 600000).toISOString() });
  request = data();
  const rows = await Promise.all([1, 2, 3].map(() => post(a.first, path, request)));
  saved = rows[0];
  assert.ok(rows.every(d => d.id === saved.id));
  assert.equal(saved.userId, a.first.id);
  assert.equal(saved.teamId, a.team.id);
  assert.equal(saved.confidence, 100);
  assert.ok(saved.elapsedMs > 0);
  assert.deepEqual(saved.reports.map(r => r.id), [report.id]);
  assert.doesNotMatch(JSON.stringify(saved), /private ending/);
  assert.ok(saved.reports[0].incomplete);
  assert.equal(await fx.db.auditLog.count({ where: { entityId: saved.id, action: 'DECISION_SUBMITTED' } }), 1);
  await post(a.first, path, { ...request, confidence: 50 }, 409);
  await post(a.first, path, data({ expectedCount: 1 }), 409);
  assert.deepEqual(await get(a.first, path + '/mine'), [saved]);
  assert.deepEqual(await get(a.second, path + '/mine'), []);
});

test('private socket confirmations and manager notices never disclose rationale', async () => {
  await received(first, 'decision:confirmed');
  await received(first, 'decision:updated');
  await received(first, 'decision:rejected');
  await received(teacher, 'decision:submitted');
  await received(teacher, 'monitoring:updated');
  assert.equal(first.filter(m => m.event === 'decision:confirmed').length, 1);
  assert.equal(teacher.filter(m => m.event === 'decision:submitted').length, 1);
  assert.doesNotMatch(JSON.stringify([first, second, teacher, outsider]), /Private gallery note/);
  for (const room of [second, outsider]) assert.ok(!room.some(m => /^(decision|monitoring):/.test(m.event)));
  const summary = await get(a.teacher, path + '/monitoring');
  assert.equal(summary.submitted, 1);
  assert.deepEqual(summary.pending, [a.second.id]);
  assert.ok(!(await get(a.second, 'exercises/' + id + '/history')).some(e => e.type === 'DECISION'));
});

test('concurrent distinct requests from two tabs and authorized team and participant filters', async () => {
  const statuses = await Promise.all(['First draft', 'Second draft'].map(rationale =>
    post(a.second, path, data({ rationale, confidence: 0 }), 0)));
  assert.deepEqual(statuses.sort(), [201, 409]);
  await post(a.first, path, data({ expectedCount: 1, action: 'Change Plan', rationale: 'New gallery note' }));
  const rows = await get(a.teacher, path + '/teams/' + a.team.id);
  assert.equal(rows.length, 3);
  assert.equal(rows[1].confidence, 0);
  assert.deepEqual(await get(admin, path), rows);
  assert.deepEqual(await get(a.teacher, path + '?participantId=' + a.first.id), [saved, rows[2]]);
  assert.deepEqual(await get(a.second, path + '/mine'), [rows[1]]);
  assert.deepEqual((await get(a.teacher, path + '/monitoring')).pending, []);
});

test('pause and resume conserve active time, reject paused submissions, retain immutable history', async () => {
  await step('pause');
  const paused = await received(first, 'timer:paused');
  await post(a.first, path, data({ expectedCount: 2 }), 409);
  await wait(300);
  assert.equal((await get(a.second, path + '/timer')).remainingMs, paused.remainingMs);
  await step('resume');
  const resumed = await received(second, 'timer:resumed');
  assert.ok(resumed.remainingMs <= paused.remainingMs && resumed.remainingMs > paused.remainingMs - 1000);
  await step('complete');
  await post(a.first, path, data({ expectedCount: 2 }), 409);
  assert.deepEqual(await post(a.first, path, request), saved);
  assert.equal((await get(a.first, path + '/mine')).length, 2);
  const otherId = b.exercise.id;
  await post(b.teacher, 'exercises/' + otherId + '/start');
  await post(b.teacher, 'exercises/' + otherId + '/cancel');
  await post(b.first, 'decisions/' + otherId, data(), 409);
});

test('structured chronological timeline links lifecycle, delivery copies, simulation and decisions', async () => {
  const events = await get(a.teacher, path + '/timeline');
  assert.ok(events.every((e, i) => !i || e.occurredAt >= events[i - 1].occurredAt));
  const order = ['RUNNING', 'SIM_CREATE', 'SIM_DELIVERED', 'DECISION', 'PAUSED', 'RESUMED', 'COMPLETED'];
  assert.deepEqual([...new Set(events.map(e => e.type).filter(t => order.includes(t)))], order);
  assert.deepEqual(events.find(e => e.type === 'DECISION').decision, saved);
  assert.deepEqual(events.find(e => e.type === 'SIM_DELIVERED').report, saved.reports[0]);
  assert.equal(events.filter(e => e.type === 'DECISION').length, 3);
});

test('expiry notifies the watched room once, stops pending reports and prevents late writes', async () => {
  const timed = await post(a.teacher, 'exercises', { ...a.body, durationSeconds: 2 });
  const messages = await watch(a.first, timed.id);
  await step('start', timed.id);
  const pending = await post(a.teacher, 'simulations/' + timed.id + '/reports', {
    title: 'Later', source: 'Gallery', content: 'Future copy', requestId: randomUUID(),
    recipientId: a.first.id, releaseAt: new Date(Date.now() + 60000).toISOString(),
  });
  const expired = await received(messages, 'timer:expired');
  assert.equal(expired.elapsedMs, 2000);
  assert.equal(expired.remainingMs, 0);
  assert.equal(expired.status, 'COMPLETED');
  await post(a.first, 'decisions/' + timed.id, data(), 409);
  assert.equal(messages.filter(m => m.event === 'timer:expired').length, 1);
  assert.ok(!second.some(m => m.data.exerciseId === timed.id));
  assert.equal((await fx.db.informationReport.findUniqueOrThrow({ where: { id: pending.id } })).deliveryStatus, 'CANCELLED');
});

test('fresh backend recovers a paused then overdue exercise and completes it exactly once at the deadline', async () => {
  const timed = await post(a.teacher, 'exercises', { ...a.body, durationSeconds: 3 });
  const route = 'decisions/' + timed.id;
  await step('start', timed.id);
  await step('pause', timed.id);
  const paused = await get(a.first, route + '/timer');
  await stop();
  await start();
  assert.equal((await get(a.first, route + '/timer')).remainingMs, paused.remainingMs);
  await step('resume', timed.id);
  const clock = await get(a.second, route + '/timer');
  await stop();
  await wait(clock.remainingMs + 50);
  await start();
  await post(a.first, route, data(), 409);
  for (let i = 0; i < 50; i++) {
    if ((await get(a.first, route + '/timer')).status === 'COMPLETED') break;
    await wait(100);
  }
  const row = await get(a.teacher, 'exercises/' + timed.id);
  assert.equal(row.status, 'COMPLETED');
  assert.equal(row.endedAt, clock.deadlineAt);
  assert.equal((await get(a.first, route + '/timer')).remainingMs, 0);
  assert.deepEqual(await get(a.first, route + '/mine'), []);
  const completed = (await get(a.teacher, route + '/timeline')).filter(e => e.type === 'COMPLETED');
  assert.equal(completed.length, 1);
  assert.ok(completed[0].payload.expired);
  assert.equal(await fx.db.auditLog.count({ where: { entityId: timed.id, action: 'TIMER_EXPIRED' } }), 1);
});
