const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { fixtures } = require('./fixtures.cjs');
const { createApp } = require('../dist/main.cjs');

const fx = fixtures();
const other = fixtures();
const marker = randomUUID();
const scheduledAt = new Date(Date.now() + 3600000).toISOString();
let api, base, teacher, admin, outsider, one, two, team, second, scenario, exercise;
const common = { origin: process.env.FRONTEND_ORIGIN, 'X-Command-X': '1', 'content-type': 'application/json' };

async function call(actor, method, path, body, expected = method === 'POST' ? 201 : 200) {
  const response = await fetch(base + path, {
    method, headers: { ...common, cookie: actor?.cookie ?? '' }, body: JSON.stringify(body),
  });
  if (expected === 0) return response.status;
  assert.equal(response.status, expected, method + ' ' + path + ' returned ' + response.status);
  const data = await response.json();
  assert.ok(!/passwordHash|tokenHash|codeHash|requestKey|@example.invalid/.test(JSON.stringify(data)));
  return data;
}
const get = (a, p, status) => call(a, 'GET', p, undefined, status);
const post = (a, p, body = {}, status) => call(a, 'POST', p, body, status);
const patch = (a, p, body, status) => call(a, 'PATCH', p, body, status);
const del = (a, p, status) => call(a, 'DELETE', p, undefined, status);
async function login(account) {
  const res = await fetch(base + 'auth/login', { method: 'POST', headers: common, body: JSON.stringify(account) });
  assert.equal(res.status, 200);
  return { id: (await res.json()).id, cookie: res.headers.getSetCookie().map(c => c.split(';')[0]).join('; ') };
}

before(async () => {
  fx.provision();
  other.provision();
  api = await createApp();
  await api.listen(0, '127.0.0.1');
  base = await api.getUrl() + '/api/v1/';
  teacher = await login(fx.accounts.INSTRUCTOR);
  outsider = await login(other.accounts.INSTRUCTOR);
  admin = await login(fx.accounts.ADMIN);
  one = await login(fx.accounts.TRAINEE);
  two = await login(other.accounts.TRAINEE);
});
after(async () => { await api?.close(); await fx.close(); await other.close(); });

test('team ownership, delegated instructor, directory, filtering and soft archive', async () => {
  await get(null, 'teams', 401);
  await post(one, 'teams', { name: marker }, 403);
  team = await post(teacher, 'teams', { name: marker });
  await post(teacher, 'teams', { name: marker }, 409);
  const path = 'teams/' + team.id;
  await get(outsider, path, 404);
  await get(one, path, 404);
  await patch(outsider, path, { name: 'Changed' }, 404);
  await patch(teacher, path, { ownerId: outsider.id }, 400);
  await patch(admin, path, { instructorId: one.id }, 400);
  await patch(admin, path, { instructorId: outsider.id });
  await patch(outsider, path, { instructorId: teacher.id }, 403);
  await patch(outsider, path, { name: marker + ' updated' });
  const delegated = await post(outsider, path + '/invitations');
  await patch(teacher, path, { instructorId: teacher.id });
  await post(two, 'teams/join', { code: delegated.code }, 409);
  assert.equal((await get(teacher, 'teams?status=ACTIVE&limit=1&search=' + marker)).total, 1);
  const disposable = await post(admin, 'teams', { name: marker + ' archive' });
  assert.equal((await del(admin, 'teams/' + disposable.id)).status, 'ARCHIVED');
  assert.equal((await get(admin, 'teams?status=ARCHIVED&search=' + marker)).total, 1);
  second = await post(teacher, 'teams', { name: marker + ' second' });
});

test('expired and single-use invitations, concurrent enrollment, removal, rejoin and leave', async () => {
  const path = 'teams/' + team.id;
  await post(teacher, path + '/members', { userId: outsider.id }, 404);
  const expired = await post(teacher, path + '/invitations', { expiresInMinutes: 1 });
  await fx.db.teamInvitation.updateMany({ where: { teamId: team.id }, data: {
    createdAt: new Date(Date.now() - 120000), expiresAt: new Date(Date.now() - 60000),
  } });
  await post(one, 'teams/join', { code: expired.code }, 409);
  const invite = await post(teacher, path + '/invitations');
  const race = () => post(one, 'teams/join', { code: invite.code }, 0);
  assert.deepEqual((await Promise.all([race(), race()])).sort(), [201, 409]);
  await post(two, 'teams/join', { code: invite.code }, 409);
  await post(teacher, path + '/members', { userId: one.id }, 409);
  assert.equal((await get(one, path)).members.length, 1);
  await post(one, path + '/leave');
  await get(one, path, 404);
  await post(teacher, path + '/members', { email: fx.accounts.TRAINEE.email });
  await del(teacher, path + '/members/' + one.id);
  await post(teacher, path + '/members', { userId: one.id });
});

test('scenario drafts, publishing, library duplication, editing and ownership', async () => {
  const data = { title: marker, description: 'Fictional museum', learningObjectives: ['Compare reports'],
    environment: 'Community hall', informationSources: ['Noticeboard'], capacity: 1,
    difficulty: 'EASY', domain: 'Communication', durationMinutes: 10 };
  await post(one, 'scenarios', data, 403);
  await post(teacher, 'scenarios', { ...data, capacity: 0 }, 400);
  scenario = await post(teacher, 'scenarios', data);
  const path = 'scenarios/' + scenario.id;
  await get(outsider, path, 404);
  await post(teacher, 'exercises', { teamId: team.id, scenarioId: scenario.id }, 404);
  await post(teacher, path + '/publish');
  await patch(outsider, path, { title: 'Other' }, 404);
  const copy = await post(outsider, path + '/duplicate');
  assert.equal(copy.status, 'DRAFT');
  assert.equal(copy.authorId, outsider.id);
  assert.equal((await del(admin, 'scenarios/' + copy.id)).status, 'ARCHIVED');
  assert.equal((await get(teacher, 'scenarios?difficulty=EASY&status=PUBLISHED&search=' + marker)).total, 1);
});

test('multi-team exercises, request retries, frozen snapshots and stale configuration', async () => {
  const data = { teamId: team.id, scenarioId: scenario.id, additionalTeamIds: [second.id], requestId: randomUUID() };
  await post(outsider, 'exercises', data, 403);
  await post(teacher, 'exercises', { ...data, participantIds: [two.id] }, 403);
  exercise = await post(teacher, 'exercises', data);
  assert.equal(exercise.status, 'DRAFT');
  assert.equal((await post(teacher, 'exercises', data)).id, exercise.id);
  const path = 'exercises/' + exercise.id;
  await get(outsider, path + '/history', 404);
  await get(two, path + '/participants', 404);
  await post(teacher, path + '/start', {}, 409);
  await post(two, 'exercises/join', { code: exercise.joinCode }, 409);
  await patch(teacher, path, { scheduledAt, version: 1, participantIds: [one.id] });
  await patch(teacher, path, { version: 1, participantIds: [] }, 409);
  await post(two, 'exercises/join', { code: exercise.joinCode }, 403);
  await post(one, path + '/leave');
  await get(one, path, 404);
  await post(teacher, 'teams/' + second.id + '/members', { userId: two.id });
  await patch(teacher, path, { version: 3, participantIds: [one.id, two.id] }, 409);
  await patch(teacher, 'scenarios/' + scenario.id, { title: marker + ' edited', capacity: 9 });
  assert.equal((await get(admin, path)).scenario.title, marker);
  assert.equal((await get(teacher, 'exercises?search=' + marker)).total, 1);
});

test('one slot and two requests, isolated roster and history, concurrent starts and terminal states', async () => {
  const path = 'exercises/' + exercise.id;
  const join = a => post(a, 'exercises/join', { code: exercise.joinCode }, 0);
  const results = await Promise.all([join(one), join(two)]);
  const winner = results[0] === 201 ? one : two;
  assert.deepEqual(results.sort(), [201, 409]);
  assert.equal(await join(winner), 201);
  assert.equal((await get(winner, path)).joinCode, undefined);
  assert.equal((await get(admin, path + '/participants')).length, 1);
  await post(winner, path + '/start', {}, 403);
  await post(outsider, path + '/start', {}, 404);
  await del(teacher, 'teams/' + team.id, 409);
  const start = () => post(teacher, path + '/start', {}, 0);
  assert.deepEqual((await Promise.all([start(), start()])).sort(), [201, 409]);
  await post(teacher, path + '/pause');
  await post(teacher, path + '/pause', {}, 409);
  await post(teacher, path + '/resume');
  const final = await post(teacher, path + '/complete');
  assert.equal(final.status, 'COMPLETED');
  assert.ok(new Date(final.endedAt) >= new Date(final.startedAt));
  await post(teacher, path + '/cancel', {}, 409);
  await post(winner, path + '/leave', {}, 409);
  await patch(admin, path, { version: final.version, participantIds: [] }, 409);
  const history = await get(winner, path + '/history');
  assert.equal(history.length, final.version);
  assert.ok(history.every((e, i) => e.sequence === i + 1 && !e.payload));
  assert.equal((await get(winner, path + '/participants'))[0].status, 'FINISHED');
  assert.ok(await fx.db.auditLog.count({ where: { entityId: exercise.id, action: 'EXERCISE_COMPLETED' } }));
});

test('two exercises cannot start on the same team, cancellation remains historical', async () => {
  await post(teacher, 'scenarios/' + scenario.id + '/publish');
  const draft = await post(teacher, 'exercises', {
    teamId: team.id, scenarioId: scenario.id, participantIds: [one.id],
  });
  await post(one, 'teams/' + team.id + '/leave');
  assert.equal((await get(teacher, 'exercises/' + draft.id)).participantCount, 0);
  await post(teacher, 'exercises/' + draft.id + '/cancel');
  const create = () => post(teacher, 'exercises', { teamId: team.id, scenarioId: scenario.id, scheduledAt });
  const a = await create();
  const b = await create();
  const start = e => post(teacher, 'exercises/' + e.id + '/start', {}, 0);
  assert.deepEqual((await Promise.all([start(a), start(b)])).sort(), [201, 409]);
  for (const e of [a, b]) {
    const result = await post(admin, 'exercises/' + e.id + '/cancel');
    assert.ok(result.cancelledAt);
    await post(admin, 'exercises/' + e.id + '/start', {}, 409);
  }
  await del(teacher, 'scenarios/' + scenario.id);
  await del(teacher, 'teams/' + team.id);
  await del(teacher, 'teams/' + second.id);
  assert.equal((await get(admin, 'exercises/' + exercise.id)).status, 'COMPLETED');
});
