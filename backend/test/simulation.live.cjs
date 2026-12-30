const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { setTimeout: wait } = require('node:timers/promises');
const { io } = require('socket.io-client');
const { fixtures } = require('./fixtures.cjs');
const { setup, call, origin } = require('./live-setup.cjs');
const { createApp } = require('../dist/main.cjs');
const { SimulationEngine } = require('../dist/communications/simulation.engine.cjs');

const fx = fixtures(), other = fixtures();
let api, base, engine, a, b, admin, first, second, outsider, clock;
const connections = [];
const source = 'Fictional museum bulletin';
const route = f => 'simulations/' + f.exercise.id;
const exercise = f => 'exercises/' + f.exercise.id;
const get = (actor, path, status) => call(base, actor, path, undefined, 'GET', status);
const post = (actor, path, body = {}, status) => call(base, actor, path, body, 'POST', status);
const action = (f, name) => post(f.teacher, exercise(f) + '/' + name);
const update = (data, status) => call(base, a.teacher, route(a), data, 'PATCH', status);
const reports = (actor, f = a) => get(actor, route(f) + '/reports?limit=100');
const input = (f, overrides = {}) => ({
  requestId: randomUUID(), recipientId: f.first.id, title: 'Gallery opening',
  source, content: 'The fictional gallery opens at noon.', ...overrides,
});
const issue = (data = {}, f = a, status) => post(f.teacher, route(f) + '/reports', input(f, data), status);
const stamp = ms => new Date(clock + ms).toISOString();
const count = row => fx.db.communicationEvent.count({ where: { reportId: row.id } });
const saved = row => fx.db.informationReport.findUniqueOrThrow({ where: { id: row.id } });

async function start() {
  api = await createApp();
  engine = api.get(SimulationEngine);
  const sweep = engine.tick.bind(engine);
  engine.tick = () => sweep([a, b].filter(Boolean).map(f => f.exercise.id));
  engine.now = () => new Date(clock);
  engine.sample = () => 0.5;
  await api.listen(0, '127.0.0.1');
  base = await api.getUrl();
}
async function watch(f, actor) {
  const client = io(base, { transports: ['websocket'], reconnection: false, autoConnect: false,
    extraHeaders: { Origin: origin, Cookie: actor.cookie } });
  const messages = [];
  connections.push(client);
  client.onAny((name, data) => messages.push({ name, data }));
  client.connect();
  await received(messages, 'connection:ready');
  const result = await client.timeout(5000).emitWithAck('exercise:join', { exerciseId: f.exercise.id });
  assert.ok(result.ok);
  return messages;
}
async function received(messages, name, id) {
  for (let i = 0; i < 100; i++) {
    const found = messages.find(m => m.name === name && (!id || m.data.reportId === id));
    if (found) return found.data;
    await wait(50);
  }
  assert.fail('Missing ' + name);
}
function disconnect() {
  for (const client of connections.splice(0)) client.disconnect();
}
before(async () => {
  clock = Date.now();
  await start();
  for (const group of [fx, other]) {
    group.provision();
    await post(null, 'auth/register', { ...group.accounts.PUBLIC, displayName: 'Gallery visitor' });
  }
  a = await setup(base, fx.accounts);
  b = await setup(base, other.accounts);
  admin = await post(null, 'auth/login', fx.accounts.ADMIN, 200);
  first = await watch(a, a.first);
  second = await watch(a, a.second);
  outsider = await watch(b, b.first);
});
after(async () => {
  disconnect();
  try {
    for (const f of [a, b].filter(Boolean)) {
      const state = await get(f.teacher, exercise(f));
      if (!['COMPLETED', 'CANCELLED'].includes(state.status)) await action(f, 'cancel');
      await call(base, f.teacher, 'scenarios/' + f.scenario.id, undefined, 'DELETE');
      await call(base, f.teacher, 'teams/' + f.team.id, undefined, 'DELETE');
    }
  } finally {
    await api?.close();
    await Promise.all([fx.close(), other.close()]);
  }
});

test('Swagger exposes nine cookie-protected operations and all writes require CSRF', async () => {
  const doc = await (await fetch(base + '/api/v1/docs-json')).json();
  const ops = Object.entries(doc.paths).filter(([key]) => key.startsWith('/api/v1/simulations/'))
    .flatMap(([, methods]) => Object.entries(methods));
  assert.equal(ops.length, 9);
  for (const [method, op] of ops) {
    assert.ok(op.security.some(item => 'cx_access' in item));
    if (method !== 'get') assert.ok(op.parameters.some(p => p.name === 'X-Command-X'));
  }
  const denied = await fetch(base + '/api/v1/' + route(a), { method: 'POST', headers: { cookie: a.teacher.cookie } });
  assert.equal(denied.status, 403);
});

test('validation, scheduled exercise, ownership, roles and isolation', async () => {
  const path = route(a);
  await get(null, path, 401);
  await get(b.first, path, 404);
  await get(b.teacher, path, 404);
  await post(b.teacher, path, { type: 'NORMAL', sources: [source] }, 404);
  await post(a.first, path, {}, 403);
  await get(a.first, path + '/history', 403);
  await post(a.first, path + '/reports', input(a), 403);
  await call(base, a.teacher, 'teams/' + a.team.id, { instructorId: b.teacher.id }, 'PATCH');
  await get(b.teacher, exercise(a));
  await get(b.teacher, path + '/reports', 404);
  await get(b.teacher, path + '/history', 404);
  await post(b.teacher, path + '/reports', input(a), 404);
  await issue({}, a, 409);
  const config = { type: 'DELAYED', sources: [source], enabled: true, delayMs: 10000 };
  for (const bad of [{ delayMs: 0 }, { missingProbability: 2 }, { enabled: 'yes' },
    { type: 'UNAVAILABLE' }, { sources: [' '] }, { startsAt: stamp(100), endsAt: stamp(1) },
    { type: 'UNKNOWN' }, { userId: a.first.id }]) {
    await post(a.teacher, path, { ...config, ...bad }, 400);
  }
  assert.equal((await post(admin, path, config)).active, false);
  await post(a.teacher, path, config, 409);
  await update({ type: null }, 400);
  await update({ endsAt: 'invalid' }, 400);
  await update({}, 400);
  assert.equal((await get(a.first, path)).configuration, undefined);
  await Promise.all([action(a, 'start'), action(b, 'start')]);
  await received(first, 'simulation:started');
  await received(second, 'feed:status');
  await issue({ recipientId: b.first.id }, a, 404);
});

test('normal source bypass, recipient-only delivery and concurrent idempotent retries', async () => {
  const data = input(a, { source: 'Fictional lobby sign' });
  const [one, two] = await Promise.all([issue(data), issue(data)]);
  assert.equal(one.id, two.id);
  assert.equal(one.simulationType, 'NORMAL');
  assert.equal(one.deliveryStatus, 'DELIVERED');
  assert.equal(await count(one), 1);
  await issue({ ...data, title: 'Different request' }, a, 409);
  await received(first, 'report:available', one.id);
  assert.equal((await received(first, 'report:delivered', one.id)).report.content, data.content);
  assert.deepEqual(await reports(a.second), []);
  assert.equal(second.some(m => m.data.reportId === one.id), false);
});

test('concurrent exercises and delayed report privacy until the exact due time', async () => {
  const [late, immediate] = await Promise.all([issue(), issue({}, b)]);
  assert.equal(late.deliveryStatus, 'PENDING');
  assert.equal(late.scheduledAt, stamp(10000));
  assert.equal(immediate.deliveryStatus, 'DELIVERED');
  await received(outsider, 'report:delivered', immediate.id);
  clock += 9999;
  await engine.tick();
  assert.ok(!(await reports(a.first)).some(r => r.id === late.id));
  assert.ok(!first.some(m => m.data.reportId === late.id));
  assert.equal(await count(late), 0);
  clock++;
  await Promise.all([engine.tick(), engine.tick()]);
  await received(first, 'report:delivered', late.id);
  assert.equal(await count(late), 1);
  assert.equal(first.filter(m => m.name === 'report:delivered' && m.data.reportId === late.id).length, 1);
  assert.ok(!outsider.some(m => m.data.exerciseId === a.exercise.id));
  assert.ok(!first.some(m => m.data.exerciseId === b.exercise.id));
  assert.ok(!(await get(a.first, exercise(a) + '/history')).some(e => e.type.startsWith('SIM_')));
});

test('release time is validated and preserved across restoration, duplicate requests and competing sweeps', async () => {
  await issue({ releaseAt: stamp(-1000) }, a, 400);
  await issue({ releaseAt: 'invalid' }, a, 400);
  const instructor = await watch(a, a.teacher);
  const request = input(a, { releaseAt: stamp(30000) });
  const row = await issue(request);
  assert.equal(row.deliveryStatus, 'PENDING');
  assert.equal(row.scheduledAt, request.releaseAt);
  await received(instructor, 'simulation:updated');
  assert.ok(instructor.some(m => m.data.refresh === 'reports'));
  await issue({ ...request, releaseAt: stamp(50000) }, a, 409);
  await post(a.teacher, route(a) + '/restore');
  clock += 29999;
  await engine.tick();
  assert.equal(await count(row), 0);
  assert.ok(!(await reports(a.first)).some(r => r.id === row.id));
  assert.ok(!first.some(m => m.data.reportId === row.id || m.data.refresh));
  clock++;
  await Promise.all([engine.tick(), engine.tick()]);
  await received(first, 'report:delivered', row.id);
  assert.equal((await issue(request)).id, row.id);
  assert.equal(await count(row), 1);
  assert.ok(!instructor.some(m => m.name.startsWith('report:')));
  await post(a.teacher, route(a) + '/enable');
});

test('probabilistic loss is decided once and retained for authorized review', async () => {
  await update({ type: 'MISSING', missingProbability: 0.6 });
  const lost = await issue();
  assert.equal(lost.deliveryStatus, 'MISSING');
  await update({ missingProbability: 0.4 });
  assert.equal((await issue()).deliveryStatus, 'DELIVERED');
  assert.equal((await issue({ requestId: lost.requestId })).deliveryStatus, 'MISSING');
  assert.equal(await count(lost), 0);
  assert.ok((await reports(admin)).some(r => r.id === lost.id));
  assert.ok(!(await reports(a.first)).some(r => r.id === lost.id));
});

test('contradictory and incomplete copies preserve their original text privately', async () => {
  await update({ type: 'CONTRADICTORY' });
  await issue({}, a, 400);
  const alternative = 'The fictional gallery remains closed all day.';
  const conflicting = await issue({ alternative });
  const copy = (await received(first, 'report:delivered', conflicting.id)).report;
  assert.ok(copy.content.includes(alternative) && copy.content.includes(conflicting.content));
  await update({ type: 'INCOMPLETE' });
  const partial = await issue({ content: 'A visitor arrived. Hidden ending.' });
  const visible = (await reports(a.first)).find(r => r.id === partial.id);
  assert.equal(visible.incomplete, true);
  assert.match(visible.content, /information missing/);
  assert.ok(!JSON.stringify(visible).includes('Hidden ending'));
  assert.equal((await received(first, 'report:delivered', partial.id)).report.content, visible.content);
  assert.equal((await saved(partial)).content, partial.content);
});

test('window boundaries, unavailable feed, automatic and explicit restoration', async () => {
  await update({ type: 'UNAVAILABLE', startsAt: stamp(1000), endsAt: stamp(2000) });
  assert.equal((await issue()).simulationType, 'NORMAL');
  clock += 1000;
  await engine.tick();
  assert.equal((await get(a.first, route(a))).status, 'UNAVAILABLE');
  const hidden = await issue();
  assert.equal(await count(hidden), 0);
  clock += 1000;
  await engine.tick();
  await received(first, 'report:delivered', hidden.id);
  await update({ startsAt: null, endsAt: stamp(60000) });
  const pending = await issue();
  await post(a.teacher, route(a) + '/restore');
  await engine.tick();
  await received(first, 'report:delivered', pending.id);
  assert.equal((await issue()).simulationType, 'NORMAL');
  await received(first, 'feed:restored');
  await received(first, 'simulation:updated');
  await received(first, 'simulation:ended');
  await post(a.teacher, route(a) + '/enable');
  await post(a.teacher, route(a) + '/disable');
  assert.equal((await get(a.first, route(a))).status, 'NORMAL');
});

test('disabled rules deliver normally and a revoked watcher receives no report data', async () => {
  const login = await post(null, 'auth/login', fx.accounts.TRAINEE, 200);
  const retired = await watch(a, login);
  await post(login, 'auth/logout', {}, 204);
  await received(retired, 'session:expired');
  const row = await issue();
  assert.equal(row.simulationType, 'NORMAL');
  await received(first, 'report:delivered', row.id);
  assert.ok(!retired.some(m => m.name.startsWith('report:')));
});

test('pause freezes remaining delay and rejects new reports until resume', async () => {
  await update({ type: 'DELAYED', enabled: true, endsAt: null, delayMs: 10000 });
  const row = await issue();
  clock += 4000;
  await action(a, 'pause');
  await issue({}, a, 409);
  clock += 20000;
  await engine.tick();
  assert.equal(await count(row), 0);
  await action(a, 'resume');
  assert.equal((await saved(row)).scheduledAt.toISOString(), stamp(6000));
  clock += 6000;
  await engine.tick();
  await received(first, 'report:delivered', row.id);
});

test('withdrawal cancels queued copies even after rejoining', async () => {
  const row = await issue({ recipientId: a.second.id });
  await post(a.second, exercise(a) + '/leave');
  await post(a.second, 'exercises/join', { code: a.exercise.joinCode });
  clock += 11000;
  await engine.tick();
  assert.equal((await saved(row)).deliveryStatus, 'CANCELLED');
  assert.equal(await count(row), 0);
  assert.ok(!second.some(m => m.name.startsWith('report:')));
});

test('a fresh Nest application recovers queued work using only persisted state', async () => {
  const row = await issue();
  disconnect();
  await api.close();
  clock += 11000;
  await start();
  for (let n = 0; n < 50 && !(await count(row)); n++) await wait(100);
  assert.equal(await count(row), 1);
  await engine.tick();
  assert.equal(await count(row), 1);
  assert.ok((await reports(a.first)).some(r => r.id === row.id));
  const timeline = await get(a.teacher, route(a) + '/history?limit=100');
  assert.equal(timeline.filter(e => e.type === 'SIM_DELIVERED' && e.payload.reportId === row.id).length, 1);
});

test('a scheduled report with no simulation rule is cancelled on termination', async () => {
  const row = await issue({ releaseAt: stamp(60000) }, b);
  assert.equal(row.deliveryStatus, 'PENDING');
  await action(b, 'cancel');
  assert.equal((await saved(row)).deliveryStatus, 'CANCELLED');
  assert.equal(await count(row), 0);
  b.exercise = await post(b.teacher, 'exercises', b.body);
  await action(b, 'start');
});

test('completion and cancellation stop pending deliveries and reject writes', async () => {
  await post(b.teacher, route(b), { type: 'DELAYED', delayMs: 10000, enabled: true, sources: [source] });
  const rows = await Promise.all([issue(), issue({}, b)]);
  await Promise.all([action(a, 'complete'), action(b, 'cancel')]);
  clock += 11000;
  await engine.tick();
  for (const row of rows) {
    assert.equal((await saved(row)).deliveryStatus, 'CANCELLED');
    assert.equal(await count(row), 0);
  }
  await issue({}, a, 409);
  await post(b.teacher, route(b) + '/enable', {}, 409);
});
