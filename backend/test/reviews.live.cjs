const { before, after, test } = require('node:test');
const { randomUUID } = require('node:crypto');
const { setTimeout: wait } = require('node:timers/promises');
const assert = require('node:assert/strict');
const { fixtures } = require('./fixtures.cjs');
const { setup, call } = require('./live-setup.cjs');
const { readPdf } = require('./read-pdf.cjs');
const { createApp } = require('../dist/main.cjs');

const fx = fixtures(), other = fixtures();
let api, base, f, b, extra, id, path, admin, full, personal, group, empty;
const get = (actor, route, status) => call(base, actor, route, undefined, 'GET', status);
const post = (actor, route, body = {}, status) => call(base, actor, route, body, 'POST', status);
const read = (actor, revision) => get(actor, path + '/reports/' + revision.id);
const generate = (actor, body) => post(actor, path + '/reports', body);
async function download(actor, revision, name) {
  const res = await fetch(base + '/api/v1/' + path + '/reports/' + revision.id + '/pdf', {
    headers: { cookie: actor.cookie },
  });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'application/pdf');
  assert.match(res.headers.get('content-disposition'), /^attachment/);
  assert.match(res.headers.get('cache-control'), /no-store/);
  return readPdf(Buffer.from(await res.arrayBuffer()), name);
}

before(async () => {
  api = await createApp();
  await api.listen(0, '127.0.0.1');
  base = await api.getUrl();
  for (const group of [fx, other]) {
    group.provision();
    await post(null, 'auth/register', { ...group.accounts.PUBLIC, displayName: 'Test visitor' });
  }
  f = await setup(base, fx.accounts);
  b = await setup(base, other.accounts);
  admin = await post(null, 'auth/login', fx.accounts.ADMIN, 200);
  extra = await f.send('teams', { name: 'Review ' + randomUUID() });
  await f.send('teams/' + extra.id + '/members', { userId: b.first.id });
  const exercise = await f.send('exercises', { ...f.body, additionalTeamIds: [extra.id],
    participantIds: [...f.body.participantIds, b.first.id] });
  id = exercise.id;
  path = 'reviews/' + id;
});

after(async () => {
  try {
    if (id) {
      const row = await get(f.teacher, 'exercises/' + id);
      if (!['COMPLETED', 'CANCELLED'].includes(row.status)) await f.send('exercises/' + id + '/cancel', {});
    }
    if (extra) await call(base, f.teacher, 'teams/' + extra.id, undefined, 'DELETE');
    await f?.archive();
    await b?.archive();
  } finally {
    await api?.close();
    await Promise.all([fx.close(), other.close()]);
  }
});

test('eight documented protected operations, CSRF, completed-only generation and access checks', async () => {
  const spec = await (await fetch(base + '/api/v1/docs-json')).json();
  const operations = Object.entries(spec.paths).filter(([route]) => route.startsWith('/api/v1/reviews/'))
    .flatMap(([, methods]) => Object.values(methods));
  assert.equal(operations.length, 8);
  assert.ok(operations.every(op => op.security.some(s => 'cx_access' in s)));
  await get(null, path + '/statistics', 401);
  await get(b.teacher, path + '/statistics', 404);
  await get(b.second, path + '/reflections', 404);
  await post(f.teacher, path + '/reports', {}, 409);
  await post(f.first, path + '/reports', { teamId: f.team.id }, 403);
  await post(f.first, path + '/reports', { participantId: f.second.id }, 403);
  const res = await fetch(base + '/api/v1/' + path + '/reports', { method: 'POST', headers: { cookie: f.first.cookie } });
  assert.equal(res.status, 403);
});

test('empty completed assignment has no fabricated metrics or text', async () => {
  empty = await f.send('exercises', { ...f.body, participantIds: [] });
  for (const action of ['start', 'complete']) await f.send('exercises/' + empty.id + '/' + action, {});
  const url = 'reviews/' + empty.id + '/reports';
  const r = await post(f.teacher, url);
  const { snapshot } = await get(f.teacher, url + '/' + r.id);
  assert.equal(snapshot.stats.participants, 0);
  assert.equal(snapshot.stats.participation, null);
  assert.equal(snapshot.stats.averageMs, null);
  assert.equal(snapshot.reflection.method, 'empty');
});

test('live stats match persisted decisions, delivery copies, simulation log and active duration', async () => {
  await f.send('exercises/' + id + '/start', {});
  await post(f.teacher, path + '/reports', {}, 409);
  await f.send('exercises/' + id + '/pause', {});
  await wait(180);
  await f.send('exercises/' + id + '/resume', {});
  const source = 'Museum';
  await f.send('simulations/' + id, { sources: [source], enabled: true, type: 'INCOMPLETE' });
  await f.send('simulations/' + id + '/reports', { source, recipientId: f.first.id, requestId: randomUUID(),
    title: 'Gallery news', content: 'A morning opening. Hidden ending.' });
  const send = (who, rationale, expectedCount, confidence) => post(who, 'decisions/' + id, {
    action: 'Request Information', requestId: randomUUID(), rationale, expectedCount, confidence,
  });
  await send(f.first, 'Café gallery. I was unsure about the opening. A date was missing.', 0, 0);
  await send(f.first, 'A date was not provided. The venue had two names.', 1, 100);
  await send(b.first, 'Other private rationale. ' + 'Gallery note. '.repeat(180) + 'X'.repeat(1200) + ' EndMarker.', 0, 75);
  await f.send('exercises/' + id + '/complete', {});
  const row = await fx.db.exercise.findUniqueOrThrow({ where: { id } });
  const rows = await fx.db.decision.findMany({ where: { exerciseId: id }, orderBy: { elapsedMs: 'asc' } });
  const { stats } = await get(f.teacher, path + '/statistics');
  assert.equal(stats.activeMs, row.durationSeconds * 1000 - row.remainingMs);
  assert.ok(row.endedAt - row.startedAt - stats.activeMs >= 170);
  assert.equal(stats.participation, 66.7);
  assert.equal(stats.decisions, rows.length);
  assert.equal(stats.medianMs, rows[1].elapsedMs);
  assert.equal(stats.deliveries.DELIVERED, 1);
  assert.equal(stats.simulations, await fx.db.exerciseEvent.count({ where: { exerciseId: id, type: { startsWith: 'SIM_' } } }));
  const history = await get(f.first, 'reviews/participation?limit=1');
  assert.equal(history.items[0].decisions, 2);
  assert.equal(history.items[0].exerciseId, id);
});

test('generation is atomic and concurrent duplicate requests reuse one immutable revision', async () => {
  const reports = await Promise.all([1, 2, 3].map(() => generate(f.teacher)));
  full = reports[0];
  assert.ok(reports.every(r => r.id === full.id && r.version === 1 && r.status === 'FINAL'));
  const retry = await post(f.teacher, 'reviews/' + id.toUpperCase() + '/reports');
  assert.equal(retry.id, full.id);
  const report = await read(admin, full);
  assert.equal(report.snapshot.decisions.length, 3);
  assert.equal(report.snapshot.stats.participants, 3);
  assert.ok(report.snapshot.events.some(e => e.type === 'SIM_DELIVERED'));
  assert.doesNotMatch(JSON.stringify(report), /Hidden ending/);
  assert.equal(await fx.db.auditLog.count({ where: { action: 'AAR_GENERATED', entityId: full.id } }), 1);
  assert.equal(await fx.db.performanceMetric.count({ where: { exerciseId: id, name: 'aar.v1.decisions' } }), 3);
});

test('personal and team review data, text and notices exclude unrelated trainees', async () => {
  personal = await generate(f.first);
  group = await generate(f.teacher, { teamId: f.team.id });
  const mine = await read(f.first, personal);
  assert.equal(mine.snapshot.stats.participants, 1);
  assert.equal(mine.snapshot.decisions.length, 2);
  assert.equal(mine.snapshot.reflection.uncertainties[0].text, 'I was unsure about the opening.');
  assert.deepEqual(await get(f.first, path + '/reflections'), mine.snapshot.reflection);
  const teamReport = await read(f.teacher, group);
  assert.equal(teamReport.snapshot.stats.participants, 2);
  assert.equal(teamReport.snapshot.stats.participation, 50);
  assert.doesNotMatch(JSON.stringify([mine, teamReport]), /Other private|EndMarker|Hidden ending/);
  const otherGroup = await get(f.teacher, path + '/groups/' + extra.id);
  assert.equal(otherGroup.stats.decisions, 1);
  assert.deepEqual(otherGroup.stats.deliveries, {});
  assert.equal((await generate(f.teacher, { participantId: f.first.id })).id, personal.id);
});

test('deny peer, exercise, instructor and export access even with a known revision ID', async () => {
  for (const suffix of ['', '/pdf']) {
    for (const revision of [group, full, personal]) {
      const route = path + '/reports/' + revision.id + suffix;
      await get(b.teacher, route, 404);
      await get(f.second, route, 404);
      await get(f.teacher, 'reviews/' + empty.id + '/reports/' + revision.id + suffix, 404);
    }
    await get(f.first, path + '/reports/' + full.id + suffix, 404);
  }
  await get(f.first, path + '/statistics?participantId=' + b.first.id, 403);
  await get(f.first, path + '/groups/' + f.team.id, 403);
  await get(f.teacher, path + '/groups/' + b.team.id, 404);
  assert.equal((await get(f.second, path + '/reports')).total, 0);
});

test('new content versions preserve previous snapshots and paginate histories by scope', async () => {
  const before = await read(f.teacher, group);
  await call(base, f.teacher, 'teams/' + f.team.id, { name: f.team.name + ' updated' }, 'PATCH');
  const next = await generate(f.teacher, { teamId: f.team.id });
  assert.equal(next.version, 2);
  assert.deepEqual(await read(f.teacher, group), before);
  assert.notEqual((await read(f.teacher, next)).snapshot.label, before.snapshot.label);
  const url = path + '/reports?teamId=' + f.team.id + '&limit=1&page=';
  assert.equal((await get(f.teacher, url + '1')).items[0].id, next.id);
  assert.equal((await get(f.teacher, url + '2')).items[0].id, group.id);
  assert.equal((await get(f.first, path + '/reports')).total, 1);
  const page = await get(f.first, 'decisions/' + id + '/mine?limit=1&page=2');
  assert.equal(page.total, 2);
  assert.equal(page.items[0].ordinal, 2);
  assert.equal((await get(f.teacher, 'decisions/' + id + '/teams/' + f.team.id + '?limit=1')).items.length, 1);
  await get(f.first, path + '/reports?limit=101', 400);
});

test('download and parse a paginated Unicode PDF with long unbroken text, then verify the private export', async () => {
  const pages = await download(f.teacher, full, 'aar-long');
  assert.ok(pages.length >= 3);
  const text = pages.join(' ');
  assert.match(text, /Café gallery/);
  assert.match(text, /Other private rationale/);
  assert.match(text, /EndMarker/);
  assert.match(text, /Confidence distribution/);
  assert.match(text, /Gallery news/);
  const mine = (await download(f.first, personal, 'aar-mine')).join(' ');
  assert.match(mine, /Café gallery/);
  assert.doesNotMatch(mine, /Other private|EndMarker|Hidden ending/);
  assert.equal(await fx.db.auditLog.count({ where: { action: 'AAR_PDF_EXPORTED', entityId: personal.id } }), 1);
});
