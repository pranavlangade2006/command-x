const { randomUUID } = require('node:crypto');
const assert = require('node:assert/strict');
const origin = 'http://localhost:3000';

async function call(base, actor, path, body, method = 'POST', status) {
  const res = await fetch(base + '/api/v1/' + path, {
    method,
    headers: { origin, 'X-Command-X': '1', cookie: actor?.cookie ?? '', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (status === 0) return res.status;
  assert.equal(res.status, status ?? (method === 'POST' ? 201 : 200), path + ' returned ' + res.status);
  if (res.status === 204) return;
  const data = await res.json();
  if (path === 'auth/login') {
    const cookie = res.headers.getSetCookie().map(s => s.split(';')[0]).join('; ');
    return { id: data.id, cookie };
  }
  return data;
}

async function setup(base, accounts, assignBoth = true) {
  const marker = 'Gallery ' + randomUUID().slice(0, 8);
  const login = input => call(base, null, 'auth/login', input, 'POST', 200);
  const teacher = await login(accounts.INSTRUCTOR);
  const first = await login(accounts.TRAINEE);
  const second = await login(accounts.PUBLIC);
  const send = (path, data) => call(base, teacher, path, data);
  const team = await send('teams', { name: marker });
  await send('teams/' + team.id + '/members', { userId: first.id });
  if (assignBoth) await send('teams/' + team.id + '/members', { userId: second.id });
  const scenario = await send('scenarios', {
    title: marker + ' workshop', description: 'Compare fictional messages.',
    domain: 'Reliability', environment: 'Community gallery', learningObjectives: ['Compare sources'],
    informationSources: ['Event bulletin'], difficulty: 'EASY', durationMinutes: 15, capacity: 4,
  });
  await send('scenarios/' + scenario.id + '/publish', {});
  const body = { scenarioId: scenario.id, teamId: team.id, participantIds: assignBoth ?
    [first.id, second.id] : [first.id], scheduledAt: new Date(Date.now() + 600000).toISOString() };
  const exercise = await send('exercises', body);
  return { teacher, first, second, team, scenario, exercise, body, send,
    async archive() {
      const row = await call(base, teacher, 'exercises/' + exercise.id, undefined, 'GET');
      if (!['COMPLETED', 'CANCELLED'].includes(row.status)) await send('exercises/' + exercise.id + '/cancel', {});
      await call(base, teacher, 'scenarios/' + scenario.id, undefined, 'DELETE');
      await call(base, teacher, 'teams/' + team.id, undefined, 'DELETE');
    },
  };
}
module.exports = { setup, call, origin };
