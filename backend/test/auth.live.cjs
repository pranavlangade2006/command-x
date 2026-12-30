const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { fixtures } = require('./fixtures.cjs');
const fx = fixtures();
const { db, accounts } = fx;
const { createApp } = require('../dist/main.cjs');
const { Tokens, digest } = require('../dist/auth/tokens.cjs');
const { validPassword } = require('../dist/auth/security.cjs');
let app, base, me, admin, instructor, trainee;
const origin = process.env.FRONTEND_ORIGIN;
const headers = { origin, 'X-Command-X': '1', 'content-type': 'application/json' };

before(async () => {
  fx.provision();
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl() + '/api/v1/';
});
after(async () => { await app?.close(); await fx.close(); });

async function request(path, status, cookie = '', body, extra = {}) {
  const method = body === undefined ? 'GET' : path.startsWith('auth/') ? 'POST' : 'PATCH';
  const res = await fetch(base + path, {
    method, headers: { ...headers, cookie, ...extra }, body: JSON.stringify(body),
  });
  assert.equal(res.status, status, method + ' ' + path + ' returned ' + res.status);
  const text = await res.text();
  assert.ok(!/password|tokenHash|cx_access|cx_refresh|argon2|stack/i.test(text));
  const cookies = res.headers.getSetCookie();
  return {
    data: text && JSON.parse(text), cookies,
    cookie: cookies.map(c => c.split(';')[0]).join('; '),
  };
}
const login = async account => (await request('auth/login', 200, '', account)).cookie;

test('registration, CSRF, duplicate email, role injection and Argon2id', async () => {
  const body = { ...accounts.PUBLIC, displayName: 'Test User' };
  await request('auth/register', 403, '', body, { origin: 'https://example.invalid' });
  await request('auth/register', 403, '', body, { 'X-Command-X': '' });
  await request('auth/register', 400, '', { ...body, role: 'ADMIN' });
  me = (await request('auth/register', 201, '', body)).data;
  assert.equal(me.role, 'TRAINEE');
  await request('auth/register', 409, '', { ...body, email: body.email.toUpperCase() });
  const record = await db.user.findUniqueOrThrow({ where: { id: me.id } });
  assert.ok(record.passwordHash.startsWith('$argon2id$'));
  assert.ok(await validPassword(record.passwordHash, body.password));
});

test('generic login failure, cookies, private profiles, roles, filtering and pagination', async () => {
  await request('auth/me', 401);
  await request('users', 401);
  await request('auth/login', 401, '', { ...accounts.PUBLIC, password: randomUUID() });
  const signed = await request('auth/login', 200, '', accounts.PUBLIC);
  assert.equal(signed.cookies.length, 2);
  assert.ok(signed.cookies.every(c => c.includes('HttpOnly') && c.includes('SameSite=Strict')));
  trainee = signed.cookie;
  admin = await login(accounts.ADMIN);
  instructor = await login(accounts.INSTRUCTOR);
  await request('users', 403, instructor);
  await request('users/' + me.id, 403, instructor);
  await request('users/' + me.id + '/role', 403, trainee, { role: 'ADMIN' });
  await request('users/profile', 400, trainee, { displayName: 'Name', role: 'ADMIN' });
  await request('users/profile', 200, trainee, { displayName: 'Renamed' });
  assert.equal((await request('users/profile', 200, trainee)).data.displayName, 'Renamed');
  const list = await request('users?limit=1&page=1&status=ACTIVE&role=TRAINEE&search=' +
    encodeURIComponent(me.email), 200, admin);
  assert.equal(list.data.total, 1);
  assert.equal(list.data.items[0].id, me.id);
  await request('users?limit=101', 400, admin);
  await request('users/' + me.id, 200, admin);
  const adminId = (await request('auth/me', 200, admin)).data.id;
  await request('users/' + adminId + '/role', 403, admin, { role: 'TRAINEE' });
});

test('expired access, hashed refresh rotation and replay revoke that session', async () => {
  const raw = trainee.split('cx_refresh=')[1];
  const row = await db.userSession.findUniqueOrThrow({ where: { tokenHash: digest(raw) } });
  const expired = app.get(Tokens).issue(me.id, row.id, new Date(Date.now() - 2000));
  await request('auth/me', 401, 'cx_access=' + expired.access);
  await request('auth/refresh', 401, 'cx_refresh=' + expired.refresh, {});
  const rotated = await request('auth/refresh', 200, trainee, {});
  assert.ok(rotated.cookie !== trainee);
  await request('auth/me', 200, rotated.cookie);
  await request('auth/refresh', 401, trainee, {});
  await request('auth/me', 401, rotated.cookie);
  await request('auth/refresh', 401, rotated.cookie, {});
  assert.ok(await db.auditLog.count({ where: { actorId: me.id, action: 'REFRESH_REUSE' } }));
});

test('single logout, logout-all and password changes invalidate access and refresh', async () => {
  const first = await login(accounts.PUBLIC);
  const second = await login(accounts.PUBLIC);
  const out = await request('auth/logout', 204, first, {});
  assert.ok(out.cookies.every(c => c.includes('1970')));
  await request('auth/me', 401, first);
  await request('auth/refresh', 401, first, {});
  await request('auth/me', 200, second);
  const third = await login(accounts.PUBLIC);
  await request('auth/logout-all', 204, second, {});
  await request('auth/me', 401, third);
  await request('auth/refresh', 401, second, {});
  const fourth = await login(accounts.PUBLIC);
  const replacement = randomUUID();
  await request('users/change-password', 401, fourth, { currentPassword: randomUUID(), newPassword: replacement });
  await request('users/change-password', 204, fourth, {
    currentPassword: accounts.PUBLIC.password, newPassword: replacement,
  });
  await request('auth/me', 401, fourth);
  await request('auth/refresh', 401, fourth, {});
  await request('auth/login', 401, '', accounts.PUBLIC);
  accounts.PUBLIC.password = replacement;
});

test('role and status changes revoke sessions, disabled login fails and throttling applies', async () => {
  const path = 'users/' + me.id;
  const current = await login(accounts.PUBLIC);
  await request(path + '/role', 200, admin, { role: 'INSTRUCTOR' });
  await request('auth/me', 401, current);
  await request('auth/refresh', 401, current, {});
  const target = (await request('auth/me', 200, instructor)).data;
  await request('users/' + target.id + '/status', 200, admin, { status: 'DISABLED' });
  await request('auth/me', 401, instructor);
  await request('auth/refresh', 401, instructor, {});
  await request('auth/login', 429, '', accounts.PUBLIC);
  // Start a fresh limiter to check the disabled account independently.
  await app.close();
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl() + '/api/v1/';
  await request('auth/login', 401, '', accounts.INSTRUCTOR);
});

test('concurrent rotation allows one exchange and commits replay revocation', async () => {
  const cookie = await login(accounts.TRAINEE);
  const exchange = () => fetch(base + 'auth/refresh', {
    method: 'POST', headers: { ...headers, cookie }, body: '{}',
  });
  const pair = await Promise.all([exchange(), exchange()]);
  assert.deepEqual(pair.map(res => res.status).sort(), [200, 401]);
  const winner = pair.find(res => res.ok).headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
  await request('auth/me', 401, winner);
  await request('auth/refresh', 401, winner, {});
});
