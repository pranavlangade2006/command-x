const { before, after, test } = require('node:test');
const { randomUUID } = require('node:crypto');
const assert = require('node:assert/strict');
const { setTimeout: wait } = require('node:timers/promises');
const { io } = require('socket.io-client');
const { fixtures } = require('./fixtures.cjs');
const { call, setup, origin } = require('./live-setup.cjs');
process.env.WS_SESSION_CHECK_MS = '750';
process.env.WS_EVENTS_PER_MINUTE = '30';
const { createApp } = require('../dist/main.cjs');
const { Tokens } = require('../dist/auth/tokens.cjs');

const fx = fixtures();
let app, base, f, payload, teacher, first, second;
const sockets = [];
function socket(actor, from = origin) {
  const client = io(base, { autoConnect: false, transports: ['websocket'], forceNew: true, reconnection: false,
    extraHeaders: { Origin: from, Cookie: actor?.cookie ?? '' } });
  sockets.push(client);
  return client;
}

function event(client, name, predicate = () => true) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      client.off(name, handler);
      reject(new Error('Timed out waiting for ' + name));
    }, 8000);
    function handler(data) {
      if (!predicate(data)) return;
      clearTimeout(timer);
      client.off(name, handler);
      resolve(data);
    }
    client.on(name, handler);
  });
}

async function connect(actor) {
  const client = socket(actor);
  const ready = event(client, 'connection:ready');
  client.connect();
  assert.ok((await ready).eventId);
  return client;
}

const command = (client, name, data = payload) => client.timeout(8000).emitWithAck('exercise:' + name, data);
const attendance = (client, count) => event(client, 'presence:updated',
  data => data.scope === 'exercise' && data.id === payload.exerciseId && data.online === count);

before(async () => {
  fx.provision();
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
  await call(base, null, 'auth/register', { ...fx.accounts.PUBLIC, displayName: 'Gallery guest' });
  f = await setup(base, fx.accounts, false);
  payload = { exerciseId: f.exercise.id };
});
after(async () => {
  for (const client of sockets) client.disconnect();
  try { await f?.archive(); } finally { await app?.close(); await fx.close(); }
});

test('missing, invalid and foreign-origin handshakes are rejected', async () => {
  for (const client of [socket(null), socket({ cookie: 'cx_access=invalid' }), socket(f.first, 'https://example.invalid')]) {
    const denied = event(client, 'connect_error');
    client.connect();
    await denied;
    assert.equal(client.connected, false);
    client.close();
  }
});

test('session identity, validation, room isolation, joins and tab deduplication', async () => {
  teacher = await connect(f.teacher);
  first = await connect(f.first);
  second = await connect(f.second);
  const leaked = [];
  second.onAny((name, data) => {
    if (data?.exerciseId === f.exercise.id || data?.id === f.team.id || data?.teamId === f.team.id) leaked.push(name);
  });
  assert.equal((await command(second, 'join')).code, 'FORBIDDEN');
  assert.equal((await command(first, 'join', { ...payload, role: 'ADMIN' })).code, 'INVALID');
  assert.equal((await command(first, 'join', { exerciseId: 'bad' })).code, 'INVALID');
  assert.equal((await command(teacher, 'join')).state.status, 'SCHEDULED');
  const seen = attendance(teacher, 1);
  const state = await command(first, 'join');
  assert.equal(state.ok, true);
  assert.equal(state.state.joinCode, undefined);
  assert.equal((await seen).instructors, 1);
  assert.equal((await command(first, 'join')).state.version, 1);
  const extra = await connect(f.first);
  const count = attendance(extra, 1);
  await command(extra, 'join');
  assert.equal((await count).onlineIds, undefined);
  extra.disconnect();
  await call(base, f.teacher, 'teams/' + f.team.id, { name: f.team.name + ' updated' }, 'PATCH');
  await command(teacher, 'state');
  assert.equal(leaked.length, 0);
  second.offAny();
});

test('authorized membership, permanent joins and leaves, temporary presence and recovery', async () => {
  const updated = event(second, 'team:updated', e => e.teamId === f.team.id);
  await f.send('teams/' + f.team.id + '/members', { userId: f.second.id });
  await updated;
  assert.equal((await command(second, 'join')).code, 'FORBIDDEN');
  const joined = event(first, 'participant:joined');
  await call(base, f.second, 'exercises/join', { code: f.exercise.joinCode });
  assert.equal((await joined).participantCount, 2);
  const both = attendance(teacher, 2);
  await command(second, 'join');
  assert.equal((await both).onlineIds.length, 2);
  const left = attendance(teacher, 1);
  assert.ok((await command(second, 'leave')).ok);
  await left;
  assert.equal((await command(second, 'state')).code, 'FORBIDDEN');
  assert.equal((await command(first, 'state')).state.participantCount, 2);
  await command(second, 'join');
  const offline = attendance(teacher, 1);
  second.io.engine.close();
  await offline;
  second = await connect(f.second);
  assert.equal((await command(second, 'join')).state.version, 2);
  const withdrawn = event(first, 'participant:left');
  await call(base, f.second, 'exercises/' + f.exercise.id + '/leave', {});
  assert.equal((await withdrawn).participantCount, 1);
  assert.equal((await command(second, 'state')).code, 'FORBIDDEN');
});

test('committed state only, concurrent starts, versioned lifecycle and cancellation', async () => {
  const path = 'exercises/' + f.exercise.id;
  const received = [];
  first.on('exercise:started', state => received.push(state));
  const leaked = [];
  second.onAny((name, value) => { if (value?.exerciseId === f.exercise.id) leaked.push(name); });
  const changed = event(first, 'participant:status');
  await call(base, f.teacher, path, { version: 3, participantIds: [f.first.id] }, 'PATCH');
  assert.equal((await changed).version, 4);
  const started = event(first, 'exercise:started');
  const start = () => call(base, f.teacher, path + '/start', { version: 4 }, 'POST', 0);
  assert.deepEqual((await Promise.all([start(), start()])).sort(), [201, 409]);
  const state = await started;
  assert.equal(state.version, 5);
  assert.equal(state.status, 'RUNNING');
  const stored = await fx.db.exerciseEvent.findUniqueOrThrow({ where: { id: state.eventId } });
  assert.equal(stored.sequence, state.version);
  assert.equal(stored.occurredAt.toISOString(), state.timestamp);
  for (const [action, name] of [['pause','paused'], ['resume','resumed'], ['complete','completed']]) {
    const changed = event(first, 'exercise:' + name);
    const res = await f.send(path + '/' + action, {});
    assert.equal((await changed).version, res.version);
  }
  assert.equal(received.length, 1);
  assert.equal(leaked.length, 0);
  const refresh = event(first, 'workspace:refresh');
  const other = await f.send('exercises', f.body);
  await refresh;
  await command(first, 'join', { exerciseId: other.id });
  const cancelled = event(first, 'exercise:cancelled');
  await f.send('exercises/' + other.id + '/cancel', {});
  assert.equal((await cancelled).status, 'CANCELLED');
});

test('expired access, session revocation and rejected reconnects', async () => {
  const tokens = app.get(Tokens);
  const value = f.first.cookie.split(';')[0].split('=')[1];
  const claims = tokens.read('access', value);
  const pair = tokens.issue(claims.userId, claims.sessionId, new Date(Date.now() + 3300));
  const short = await connect({ cookie: 'cx_access=' + pair.access });
  await event(short, 'session:expired');
  assert.equal(short.connected, false);
  const expired = event(first, 'session:expired');
  await call(base, f.first, 'auth/logout', {}, 'POST', 204);
  await expired;
  await wait(100);
  assert.equal(first.connected, false);
  const denied = event(first, 'connect_error');
  first.connect();
  await denied;
});

test('event rate limiting disconnects a noisy client', async () => {
  const limited = event(second, 'connection:error', e => e.code === 'LIMIT');
  for (let i = 0; i < 35; i++) second.emit('exercise:join', { exerciseId: randomUUID(), invalid: true });
  await limited;
  await wait(100);
  assert.equal(second.connected, false);
});
